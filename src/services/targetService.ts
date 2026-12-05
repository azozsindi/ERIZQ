import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import { Branch, UserProfile } from '../types/erizq';
import { generateRecordId, getRiyadhTodayIso } from '../utils/finance';

const STORAGE_PREFIX = 'erizq_monthly_targets_v1_';

export interface MonthProgressInfo {
  monthKey: string;
  totalDays: number;
  elapsedDays: number;
  remainingDays: number;
  expectedPacePct: number;
  isCurrentMonth: boolean;
  isPastMonth: boolean;
  isFutureMonth: boolean;
}

export function getPreviousMonthKey(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return monthKey;
  if (m <= 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, '0')}`;
}

export function getDaysInMonth(monthKey: string): number {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return 30;
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function getMonthProgressInfo(monthKey: string): MonthProgressInfo {
  const todayIso = getRiyadhTodayIso();
  const currentMonthKey = todayIso.slice(0, 7);
  const totalDays = getDaysInMonth(monthKey);

  if (monthKey < currentMonthKey) {
    return {
      monthKey,
      totalDays,
      elapsedDays: totalDays,
      remainingDays: 0,
      expectedPacePct: 100,
      isCurrentMonth: false,
      isPastMonth: true,
      isFutureMonth: false,
    };
  }

  if (monthKey > currentMonthKey) {
    return {
      monthKey,
      totalDays,
      elapsedDays: 0,
      remainingDays: totalDays,
      expectedPacePct: 0,
      isCurrentMonth: false,
      isPastMonth: false,
      isFutureMonth: true,
    };
  }

  const dayOfMonth = Math.min(totalDays, Math.max(1, Number(todayIso.slice(8, 10))));
  const remainingDays = Math.max(0, totalDays - dayOfMonth);
  const expectedPacePct = (dayOfMonth / totalDays) * 100;

  return {
    monthKey,
    totalDays,
    elapsedDays: dayOfMonth,
    remainingDays,
    expectedPacePct,
    isCurrentMonth: true,
    isPastMonth: false,
    isFutureMonth: false,
  };
}

function readLocalTargets(monthKey: string): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${monthKey}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    Object.entries(parsed).forEach(([k, v]) => {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        out[k] = Math.round(v);
      }
    });
    return out;
  } catch {
    return {};
  }
}

function writeLocalTargets(monthKey: string, map: Record<string, number>): void {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${monthKey}`, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function buildTargetReportKey(monthKey: string): string {
  return `target_${monthKey}`;
}

/**
 * Loads monthly sales targets (branchId -> targetHalalas) for a given YYYY-MM month.
 * Persisted cleanly in Firestore via append-only admin `auditLogs` entries (`settings_updated`),
 * ensuring full cross-device cloud sync while strictly honoring live Firestore security rules.
 */
export async function fetchMonthlyTargets(
  profile: UserProfile,
  monthKey: string,
): Promise<Record<string, number>> {
  const local = readLocalTargets(monthKey);
  if (profile.role !== 'admin') {
    return local;
  }

  try {
    const reportKey = buildTargetReportKey(monthKey);
    let snap;
    try {
      const q = query(
        collection(db, 'auditLogs'),
        where('reportId', '==', reportKey),
        orderBy('timestamp', 'desc'),
        limit(200),
      );
      snap = await getDocs(q);
    } catch {
      // Fallback if composite index on (reportId, timestamp) is not present
      const q = query(
        collection(db, 'auditLogs'),
        where('reportId', '==', reportKey),
        limit(200),
      );
      snap = await getDocs(q);
    }

    const docs = snap.docs
      .map((d) => d.data())
      .sort((a, b) => {
        const ta = a.timestamp?.toMillis?.() ?? 0;
        const tb = b.timestamp?.toMillis?.() ?? 0;
        return ta - tb; // oldest to newest so latest wins
      });

    if (docs.length === 0) {
      return local;
    }

    const merged: Record<string, number> = { ...local };
    for (const data of docs) {
      const newVals = data.newValues as Record<string, unknown> | undefined;
      if (!newVals || newVals.kind !== 'monthly_sales_target') continue;

      if (typeof newVals.branchId === 'string' && typeof newVals.targetHalalas === 'number') {
        const val = Math.max(0, Math.round(newVals.targetHalalas));
        if (val > 0) {
          merged[newVals.branchId] = val;
        } else {
          delete merged[newVals.branchId];
        }
      } else if (newVals.targetsByBranch && typeof newVals.targetsByBranch === 'object') {
        const batch = newVals.targetsByBranch as Record<string, unknown>;
        Object.entries(batch).forEach(([bId, rawVal]) => {
          if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
            const val = Math.max(0, Math.round(rawVal));
            if (val > 0) {
              merged[bId] = val;
            } else {
              delete merged[bId];
            }
          }
        });
      }
    }

    writeLocalTargets(monthKey, merged);
    return merged;
  } catch {
    return local;
  }
}

/**
 * Saves all updated monthly targets for a given month in a single Firestore audit document,
 * keeping write units minimal (1 write per save action) and syncing immediately across devices.
 */
export async function saveMonthlyTargetsBatch(
  actor: UserProfile,
  monthKey: string,
  branches: Branch[],
  previousTargets: Record<string, number>,
  nextTargets: Record<string, number>,
): Promise<Record<string, number>> {
  const cleanedNext: Record<string, number> = {};
  Object.entries(nextTargets).forEach(([branchId, val]) => {
    const rounded = Math.max(0, Math.round(val || 0));
    if (rounded > 0) {
      cleanedNext[branchId] = rounded;
    }
  });

  // Always update local cache immediately
  writeLocalTargets(monthKey, cleanedNext);

  if (actor.role !== 'admin') {
    return cleanedNext;
  }

  // Build full map (including cleared branches set to 0 so deletions sync across devices)
  const syncMap: Record<string, number> = {};
  const allBranchIds = new Set<string>([
    ...branches.map((b) => b.branchId),
    ...Object.keys(previousTargets),
    ...Object.keys(cleanedNext),
  ]);
  allBranchIds.forEach((id) => {
    syncMap[id] = cleanedNext[id] ?? 0;
  });

  const auditId = generateRecordId('aud');
  const safeActorName =
    (actor.fullName || actor.username || 'مدير النظام').trim().slice(0, 120).length >= 2
      ? (actor.fullName || actor.username || 'مدير النظام').trim().slice(0, 120)
      : 'مدير النظام';

  const totalNextRiyals = Object.values(cleanedNext).reduce((s, v) => s + v, 0) / 100;
  const activeCount = Object.keys(cleanedNext).length;

  await setDoc(doc(db, 'auditLogs', auditId), {
    auditId,
    action: 'settings_updated',
    actorId: actor.uid,
    actorName: safeActorName,
    branchId: 'all',
    branchName: 'جميع الفروع',
    reportId: buildTargetReportKey(monthKey),
    previousValues: {
      kind: 'monthly_sales_target',
      month: monthKey,
      targetsByBranch: previousTargets,
    },
    newValues: {
      kind: 'monthly_sales_target',
      month: monthKey,
      targetsByBranch: syncMap,
    },
    reason: `تحديث أهداف المبيعات الشهرية (${monthKey}) — ${activeCount} فرع بإجمالي ${totalNextRiyals.toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س`,
    timestamp: serverTimestamp(),
  });

  return cleanedNext;
}
