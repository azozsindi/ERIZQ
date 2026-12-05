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
import { UserProfile } from '../types/erizq';
import { generateRecordId } from '../utils/finance';

export type MissingAlertTargetDay = 'yesterday' | 'today';

export interface FeatureSettings {
  vatEnabled: boolean;
  vatRatePercent: number;
  vatInclusive: boolean;
  vatIncludeExpensesEstimate: boolean;
  vatTaxNumber: string;
  dailyMissingAlertEnabled: boolean;
  dailyMissingAlertHour: number; // 0..23 in Asia/Riyadh (default 7 => 07:00 AM)
  dailyMissingAlertTarget: MissingAlertTargetDay;
  reportAnalystEnabled: boolean;
}

export const DEFAULT_FEATURE_SETTINGS: FeatureSettings = {
  vatEnabled: true,
  vatRatePercent: 15,
  vatInclusive: true,
  vatIncludeExpensesEstimate: false,
  vatTaxNumber: '',
  dailyMissingAlertEnabled: true,
  dailyMissingAlertHour: 7,
  dailyMissingAlertTarget: 'yesterday',
  reportAnalystEnabled: true,
};

const STORAGE_KEY = 'erizq_feature_settings_v1';
const SETTINGS_EVENT = 'erizq:feature-settings-changed';
const FEATURE_SETTINGS_REPORT_ID = 'feature_settings_global';

function normalizeFeatureSettings(raw?: Partial<FeatureSettings> | Record<string, unknown> | null): FeatureSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_FEATURE_SETTINGS };
  const obj = raw as Record<string, unknown>;

  const rateRaw = typeof obj.vatRatePercent === 'number' ? obj.vatRatePercent : Number(obj.vatRatePercent);
  const vatRatePercent = Number.isFinite(rateRaw) && rateRaw >= 0 && rateRaw <= 50 ? rateRaw : 15;

  const hourRaw =
    typeof obj.dailyMissingAlertHour === 'number'
      ? obj.dailyMissingAlertHour
      : Number(obj.dailyMissingAlertHour);
  const dailyMissingAlertHour =
    Number.isFinite(hourRaw) && hourRaw >= 0 && hourRaw <= 23 ? Math.floor(hourRaw) : 7;

  const targetRaw = obj.dailyMissingAlertTarget;
  const dailyMissingAlertTarget: MissingAlertTargetDay =
    targetRaw === 'today' || targetRaw === 'yesterday' ? targetRaw : 'yesterday';

  const vatTaxNumber =
    typeof obj.vatTaxNumber === 'string'
      ? obj.vatTaxNumber.replace(/[^\d]/g, '').slice(0, 15)
      : '';

  return {
    vatEnabled: typeof obj.vatEnabled === 'boolean' ? obj.vatEnabled : DEFAULT_FEATURE_SETTINGS.vatEnabled,
    vatRatePercent,
    vatInclusive:
      typeof obj.vatInclusive === 'boolean' ? obj.vatInclusive : DEFAULT_FEATURE_SETTINGS.vatInclusive,
    vatIncludeExpensesEstimate:
      typeof obj.vatIncludeExpensesEstimate === 'boolean'
        ? obj.vatIncludeExpensesEstimate
        : DEFAULT_FEATURE_SETTINGS.vatIncludeExpensesEstimate,
    vatTaxNumber,
    dailyMissingAlertEnabled:
      typeof obj.dailyMissingAlertEnabled === 'boolean'
        ? obj.dailyMissingAlertEnabled
        : DEFAULT_FEATURE_SETTINGS.dailyMissingAlertEnabled,
    dailyMissingAlertHour,
    dailyMissingAlertTarget,
    reportAnalystEnabled:
      typeof obj.reportAnalystEnabled === 'boolean'
        ? obj.reportAnalystEnabled
        : DEFAULT_FEATURE_SETTINGS.reportAnalystEnabled,
  };
}

export function readLocalFeatureSettings(): FeatureSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_FEATURE_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_FEATURE_SETTINGS };
    return normalizeFeatureSettings(JSON.parse(raw) as Partial<FeatureSettings>);
  } catch {
    return { ...DEFAULT_FEATURE_SETTINGS };
  }
}

function writeLocalFeatureSettings(settings: FeatureSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    window.dispatchEvent(new CustomEvent<FeatureSettings>(SETTINGS_EVENT, { detail: settings }));
  } catch {
    // ignore storage errors
  }
}

export function subscribeFeatureSettings(listener: (next: FeatureSettings) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<FeatureSettings>;
    if (custom.detail) {
      listener(normalizeFeatureSettings(custom.detail));
    } else {
      listener(readLocalFeatureSettings());
    }
  };
  const storageHandler = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      listener(readLocalFeatureSettings());
    }
  };
  window.addEventListener(SETTINGS_EVENT, handler);
  window.addEventListener('storage', storageHandler);
  return () => {
    window.removeEventListener(SETTINGS_EVENT, handler);
    window.removeEventListener('storage', storageHandler);
  };
}

/**
 * Loads optional admin feature preferences (VAT 15% module & 7:00 AM missing report alert)
 * from Firestore admin auditLogs (`settings_updated`), with instant localStorage fallback.
 * Strictly honors live Firestore security rules without adding unsupported keys to systemSettings/global.
 */
export async function fetchFeatureSettings(profile?: UserProfile | null): Promise<FeatureSettings> {
  const local = readLocalFeatureSettings();
  if (!profile || profile.role !== 'admin') {
    return local;
  }

  try {
    let snap;
    try {
      const q = query(
        collection(db, 'auditLogs'),
        where('reportId', '==', FEATURE_SETTINGS_REPORT_ID),
        orderBy('timestamp', 'desc'),
        limit(20),
      );
      snap = await getDocs(q);
    } catch {
      const q = query(
        collection(db, 'auditLogs'),
        where('reportId', '==', FEATURE_SETTINGS_REPORT_ID),
        limit(50),
      );
      snap = await getDocs(q);
    }

    const docs = snap.docs
      .map((d) => d.data())
      .filter((d) => (d.newValues as Record<string, unknown> | undefined)?.kind === 'feature_settings')
      .sort((a, b) => {
        const ta = a.timestamp?.toMillis?.() ?? 0;
        const tb = b.timestamp?.toMillis?.() ?? 0;
        return tb - ta; // newest first
      });

    if (docs.length === 0) {
      return local;
    }

    const latest = normalizeFeatureSettings(docs[0].newValues as Record<string, unknown>);
    writeLocalFeatureSettings(latest);
    return latest;
  } catch {
    return local;
  }
}

export async function saveFeatureSettings(
  next: FeatureSettings,
  previous: FeatureSettings,
  actor: UserProfile,
): Promise<FeatureSettings> {
  const normalized = normalizeFeatureSettings(next);
  writeLocalFeatureSettings(normalized);

  if (actor.role !== 'admin') {
    return normalized;
  }

  const auditId = generateRecordId('aud');
  const safeActorName =
    (actor.fullName || actor.username || 'مدير النظام').trim().slice(0, 120).length >= 2
      ? (actor.fullName || actor.username || 'مدير النظام').trim().slice(0, 120)
      : 'مدير النظام';

  const vatLabel = normalized.vatEnabled ? 'مفعّل' : 'موقوف';
  const alertLabel = normalized.dailyMissingAlertEnabled
    ? `مفعّل (${String(normalized.dailyMissingAlertHour).padStart(2, '0')}:00 ص)`
    : 'موقوف';
  const analystLabel = normalized.reportAnalystEnabled ? 'مفعّل' : 'موقوف';

  await setDoc(doc(db, 'auditLogs', auditId), {
    auditId,
    action: 'settings_updated',
    actorId: actor.uid,
    actorName: safeActorName,
    branchId: 'all',
    branchName: 'جميع الفروع',
    reportId: FEATURE_SETTINGS_REPORT_ID,
    previousValues: {
      kind: 'feature_settings',
      ...previous,
    },
    newValues: {
      kind: 'feature_settings',
      ...normalized,
    },
    reason: `تحديث إعدادات المزايا الاختيارية — ضريبة القيمة المضافة: ${vatLabel} | تنبيه الفروع المتأخرة: ${alertLabel} | موظف تحليل التقارير: ${analystLabel}`,
    timestamp: serverTimestamp(),
  });

  return normalized;
}
