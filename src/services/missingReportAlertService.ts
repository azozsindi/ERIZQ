import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { AppLanguage, getCurrentLanguage } from '../contexts/LanguageContext';
import { Branch, UserProfile } from '../types/erizq';
import {
  formatArabicDate,
  getIsoWeekday,
  getRiyadhTodayIso,
  RIYADH_TIMEZONE,
  sanitizeId,
  shiftIsoDate,
} from '../utils/finance';
import { fetchBranchesForUser } from './branchService';
import { FeatureSettings } from './featureSettingsService';
import { db } from './firebase';
import { fetchReportsForUser } from './reportService';

const LAST_RUN_KEY_PREFIX = 'erizq_missing_alert_checked_v1_';

export interface MissingAlertRunResult {
  ran: boolean;
  skippedReason?: 'not_admin' | 'disabled' | 'before_scheduled_hour' | 'already_checked_today';
  checkedDate: string;
  scheduledHour: number;
  missingBranches: Branch[];
  createdCount: number;
  alreadyAlertedCount: number;
}

export function getRiyadhClockNow(): { isoDate: string; hour: number; minute: number } {
  const now = new Date();
  const isoDate = getRiyadhTodayIso();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: RIYADH_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const hourPart = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minutePart = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');

  return {
    isoDate,
    hour: Number.isFinite(hourPart) ? hourPart % 24 : 0,
    minute: Number.isFinite(minutePart) ? minutePart : 0,
  };
}

export function formatAlertHourArabic(
  hour: number,
  lang: AppLanguage = getCurrentLanguage(),
): string {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (lang === 'en') {
    if (h === 0) return '12:00 AM';
    if (h < 12) return `${String(h).padStart(2, '0')}:00 AM`;
    if (h === 12) return '12:00 PM';
    return `${String(h - 12).padStart(2, '0')}:00 PM`;
  }
  if (h === 0) return '12:00 منتصف الليل';
  if (h < 12) return `${String(h).padStart(2, '0')}:00 صباحاً`;
  if (h === 12) return '12:00 ظهراً';
  return `${String(h - 12).padStart(2, '0')}:00 مساءً`;
}

function buildDeterministicAlertId(checkDate: string, branchId: string): string {
  const compactDate = checkDate.replace(/-/g, '');
  const safeBranch = sanitizeId(branchId).slice(0, 80) || 'branch';
  return `miss_${compactDate}_${safeBranch}`.slice(0, 128);
}

function getLocalRunKey(todayIso: string, target: string): string {
  return `${LAST_RUN_KEY_PREFIX}${todayIso}_${target}`;
}

function hasCheckedLocallyToday(todayIso: string, target: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(getLocalRunKey(todayIso, target)) === 'done';
  } catch {
    return false;
  }
}

function markCheckedLocallyToday(todayIso: string, target: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getLocalRunKey(todayIso, target), 'done');
  } catch {
    // ignore storage quota errors
  }
}

let inFlightCheck = false;

/**
 * Checks active operating branches for missing daily sales reports and writes
 * admin-only (`recipientId: 'admins'`, `type: 'missing'`) Firestore notifications.
 *
 * - Strictly runs ONLY for Admins (`profile.role === 'admin'`).
 * - Automatic schedule triggers every day at/after `settings.dailyMissingAlertHour` (default 07:00 AM Riyadh time).
 * - Uses deterministic document IDs (`miss_YYYYMMDD_<branchId>`) so each missing branch is alerted
 *   once per day across refreshes and devices with zero duplicates.
 * - Real-time `onSnapshot` in `AppLayout` automatically plays the urgent chime + shows toast + device alert.
 */
export async function checkAndNotifyMissingBranchReports(
  profile: UserProfile,
  settings: FeatureSettings,
  options?: { force?: boolean; overrideDate?: string },
): Promise<MissingAlertRunResult> {
  const clock = getRiyadhClockNow();
  const targetDate =
    options?.overrideDate ||
    (settings.dailyMissingAlertTarget === 'today' ? clock.isoDate : shiftIsoDate(clock.isoDate, -1));

  if (profile.role !== 'admin') {
    return {
      ran: false,
      skippedReason: 'not_admin',
      checkedDate: targetDate,
      scheduledHour: settings.dailyMissingAlertHour,
      missingBranches: [],
      createdCount: 0,
      alreadyAlertedCount: 0,
    };
  }

  const force = Boolean(options?.force);

  if (!force && !settings.dailyMissingAlertEnabled) {
    return {
      ran: false,
      skippedReason: 'disabled',
      checkedDate: targetDate,
      scheduledHour: settings.dailyMissingAlertHour,
      missingBranches: [],
      createdCount: 0,
      alreadyAlertedCount: 0,
    };
  }

  if (!force && clock.hour < settings.dailyMissingAlertHour) {
    return {
      ran: false,
      skippedReason: 'before_scheduled_hour',
      checkedDate: targetDate,
      scheduledHour: settings.dailyMissingAlertHour,
      missingBranches: [],
      createdCount: 0,
      alreadyAlertedCount: 0,
    };
  }

  if (!force && hasCheckedLocallyToday(clock.isoDate, settings.dailyMissingAlertTarget)) {
    return {
      ran: false,
      skippedReason: 'already_checked_today',
      checkedDate: targetDate,
      scheduledHour: settings.dailyMissingAlertHour,
      missingBranches: [],
      createdCount: 0,
      alreadyAlertedCount: 0,
    };
  }

  if (inFlightCheck) {
    return {
      ran: false,
      skippedReason: 'already_checked_today',
      checkedDate: targetDate,
      scheduledHour: settings.dailyMissingAlertHour,
      missingBranches: [],
      createdCount: 0,
      alreadyAlertedCount: 0,
    };
  }

  inFlightCheck = true;
  try {
    const [branches, reportsForDate] = await Promise.all([
      fetchBranchesForUser(profile),
      fetchReportsForUser(profile, { maxResults: 300 }),
    ]);

    const weekday = getIsoWeekday(targetDate);
    const submittedBranchIds = new Set(
      reportsForDate.filter((r) => r.reportDate === targetDate).map((r) => r.branchId),
    );

    const missingBranches = branches.filter((b) => {
      if (b.status !== 'active') return false;
      const operatingDays =
        Array.isArray(b.operatingDays) && b.operatingDays.length > 0
          ? b.operatingDays
          : [0, 1, 2, 3, 4, 5, 6];
      if (!operatingDays.includes(weekday)) return false;
      return !submittedBranchIds.has(b.branchId);
    });

    let createdCount = 0;
    let alreadyAlertedCount = 0;
    const lang = getCurrentLanguage();
    const formattedDate = formatArabicDate(targetDate, lang);
    const hourLabel = formatAlertHourArabic(settings.dailyMissingAlertHour, lang);

    for (const branch of missingBranches) {
      const notificationId = buildDeterministicAlertId(targetDate, branch.branchId);
      const ref = doc(db, 'notifications', notificationId);

      // Avoid duplicates across devices/reloads
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        alreadyAlertedCount += 1;
        continue;
      }

      const title = (
        lang === 'en'
          ? `Missing Branch Report: ${branch.branchName}`
          : `تأخر تقرير الفرع: ${branch.branchName}`
      ).slice(0, 150);
      const message = (
        lang === 'en'
          ? `Branch "${branch.branchName}" has not submitted its daily sales report for ${formattedDate} as of the ${hourLabel} check.`
          : `لم يقم فرع «${branch.branchName}» بإضافة تقرير المبيعات اليومي لتاريخ ${formattedDate} حتى تنبيه الساعة ${hourLabel}.`
      ).slice(0, 500);

      await setDoc(ref, {
        notificationId,
        recipientId: 'admins',
        title,
        message,
        type: 'missing',
        read: false,
        link: '/dashboard',
        createdAt: serverTimestamp(),
      });
      createdCount += 1;
    }

    if (!options?.overrideDate) {
      markCheckedLocallyToday(clock.isoDate, settings.dailyMissingAlertTarget);
    }

    return {
      ran: true,
      checkedDate: targetDate,
      scheduledHour: settings.dailyMissingAlertHour,
      missingBranches,
      createdCount,
      alreadyAlertedCount,
    };
  } finally {
    inFlightCheck = false;
  }
}
