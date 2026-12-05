import { Timestamp } from 'firebase/firestore';
import { AppLanguage, getCurrentLanguage } from '../contexts/LanguageContext';
import { AuditAction, CalculatedFinancials, DailyReport, ReportStatus, UserRole } from '../types/erizq';

export const RIYADH_TIMEZONE = 'Asia/Riyadh';

export function getRiyadhTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: RIYADH_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function getRiyadhMonthIso(): string {
  return getRiyadhTodayIso().slice(0, 7);
}

export function getRiyadhYear(): number {
  return Number(getRiyadhTodayIso().slice(0, 4));
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getIsoWeekday(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
}

export function formatArabicDate(isoDate: string, lang: AppLanguage = getCurrentLanguage()): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '—';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ar-SA', {
    timeZone: RIYADH_TIMEZONE,
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(dt);
}

export function formatRiyadhDateTime(
  ts?: Timestamp | Date | string | null,
  lang: AppLanguage = getCurrentLanguage(),
): string {
  if (!ts) return '—';
  let dateObj: Date;
  if (ts instanceof Timestamp) {
    dateObj = ts.toDate();
  } else if (ts instanceof Date) {
    dateObj = ts;
  } else {
    dateObj = new Date(ts);
  }
  if (Number.isNaN(dateObj.getTime())) return '—';
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'ar-SA', {
    timeZone: RIYADH_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dateObj);
}

export function formatRiyadhTimeOnly(
  ts?: Timestamp | Date | string | null,
  lang: AppLanguage = getCurrentLanguage(),
): string {
  if (!ts) return '—';
  let dateObj: Date;
  if (ts instanceof Timestamp) {
    dateObj = ts.toDate();
  } else if (ts instanceof Date) {
    dateObj = ts;
  } else {
    dateObj = new Date(ts);
  }
  if (Number.isNaN(dateObj.getTime())) return '—';
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ar-SA', {
    timeZone: RIYADH_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
  }).format(dateObj);
}

export function parseMoneyToHalalas(raw: string | number): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return 0;
    return Math.round(raw * 100);
  }
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

export function calculateFinancialsFromHalalas(
  cashHalalas: number,
  cardHalalas: number,
  expensesHalalas: number,
  depositHalalas: number,
): CalculatedFinancials {
  const c = Math.max(0, Math.round(cashHalalas));
  const cd = Math.max(0, Math.round(cardHalalas));
  const ex = Math.max(0, Math.round(expensesHalalas));
  const dep = Math.max(0, Math.round(depositHalalas));

  const totalSalesHalalas = c + cd;
  const netSalesHalalas = totalSalesHalalas - ex;
  const depositDifferenceHalalas = c - dep;

  return {
    cashHalalas: c,
    cardHalalas: cd,
    expensesHalalas: ex,
    depositHalalas: dep,
    totalSalesHalalas,
    netSalesHalalas,
    depositDifferenceHalalas,
    cash: c / 100,
    card: cd / 100,
    expenses: ex / 100,
    deposit: dep / 100,
    totalSales: totalSalesHalalas / 100,
    netSales: netSalesHalalas / 100,
    depositDifference: depositDifferenceHalalas / 100,
  };
}

export interface CashLedgerEntry {
  previousCashBalanceHalalas: number;
  requiredDepositHalalas: number;
  carriedOverBalanceHalalas: number;
  previousReportDate: string | null;
}

/**
 * Cash deposit & carry-over accounting formula (integer halalas):
 *   requiredDeposit = previousCashBalance + dailyCash - dailyExpenses
 *   carriedOverBalance = requiredDeposit - actualDeposit
 * If no deposit (or a partial deposit) is made today, carriedOverBalance
 * rolls forward into the next day's previousCashBalance for the same branch.
 */
export function computeCashDepositBreakdown(
  previousCashBalanceHalalas: number,
  cashHalalas: number,
  expensesHalalas: number,
  depositHalalas: number,
): {
  previousCashBalanceHalalas: number;
  requiredDepositHalalas: number;
  carriedOverBalanceHalalas: number;
} {
  const prev = Math.round(previousCashBalanceHalalas || 0);
  const cash = Math.max(0, Math.round(cashHalalas || 0));
  const exp = Math.max(0, Math.round(expensesHalalas || 0));
  const dep = Math.max(0, Math.round(depositHalalas || 0));

  const requiredDepositHalalas = prev + cash - exp;
  const carriedOverBalanceHalalas = requiredDepositHalalas - dep;

  return {
    previousCashBalanceHalalas: prev,
    requiredDepositHalalas,
    carriedOverBalanceHalalas,
  };
}

/**
 * Computes the chronological per-branch cash carry-over ledger for all provided reports.
 * Always pass the full unfiltered reports array when available so carry-over balances
 * remain exact even when viewing a filtered date window.
 */
export function computeBranchCashLedger(reports: DailyReport[]): Map<string, CashLedgerEntry> {
  const byBranch = new Map<string, DailyReport[]>();
  for (const r of reports) {
    const list = byBranch.get(r.branchId);
    if (list) {
      list.push(r);
    } else {
      byBranch.set(r.branchId, [r]);
    }
  }

  const ledger = new Map<string, CashLedgerEntry>();
  byBranch.forEach((branchReports) => {
    const sorted = [...branchReports].sort((a, b) => a.reportDate.localeCompare(b.reportDate));
    let runningCarry = 0;
    let prevDate: string | null = null;

    for (const r of sorted) {
      const breakdown = computeCashDepositBreakdown(
        runningCarry,
        r.cashHalalas,
        r.expensesHalalas,
        r.depositHalalas,
      );
      ledger.set(r.reportId, {
        ...breakdown,
        previousReportDate: prevDate,
      });
      runningCarry = breakdown.carriedOverBalanceHalalas;
      prevDate = r.reportDate;
    }
  });

  return ledger;
}

/**
 * Computes the cash balance carried over from all reports of a branch strictly before targetDate.
 */
export function getCarryoverBeforeDate(
  branchReports: DailyReport[],
  targetDate: string,
): { previousCashBalanceHalalas: number; previousReportDate: string | null } {
  const prior = branchReports
    .filter((r) => r.reportDate < targetDate)
    .sort((a, b) => a.reportDate.localeCompare(b.reportDate));

  let runningCarry = 0;
  let lastDate: string | null = null;

  for (const r of prior) {
    const breakdown = computeCashDepositBreakdown(
      runningCarry,
      r.cashHalalas,
      r.expensesHalalas,
      r.depositHalalas,
    );
    runningCarry = breakdown.carriedOverBalanceHalalas;
    lastDate = r.reportDate;
  }

  return {
    previousCashBalanceHalalas: runningCarry,
    previousReportDate: lastDate,
  };
}

/**
 * Returns the latest carried-over cash balance per branch across all provided reports.
 */
export function getLatestBranchCarryoverMap(
  reports: DailyReport[],
): Map<string, CashLedgerEntry & { reportDate: string; branchName: string }> {
  const ledger = computeBranchCashLedger(reports);
  const latestByBranch = new Map<string, DailyReport>();

  for (const r of reports) {
    const current = latestByBranch.get(r.branchId);
    if (!current || r.reportDate > current.reportDate) {
      latestByBranch.set(r.branchId, r);
    }
  }

  const result = new Map<string, CashLedgerEntry & { reportDate: string; branchName: string }>();
  latestByBranch.forEach((rep, branchId) => {
    const entry = ledger.get(rep.reportId);
    if (entry) {
      result.set(branchId, {
        ...entry,
        reportDate: rep.reportDate,
        branchName: rep.branchName,
      });
    }
  });

  return result;
}

export function getCurrencyUnit(lang: AppLanguage = getCurrentLanguage()): string {
  return lang === 'en' ? 'SAR' : 'ر.س';
}

export function formatSAR(
  amountInRiyals: number,
  showCurrency = true,
  lang: AppLanguage = getCurrentLanguage(),
): string {
  const safe = Number.isFinite(amountInRiyals) ? amountInRiyals : 0;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
  return showCurrency ? `${formatted} ${getCurrencyUnit(lang)}` : formatted;
}

export function formatSARFromHalalas(
  halalas: number,
  showCurrency = true,
  lang: AppLanguage = getCurrentLanguage(),
): string {
  return formatSAR((halalas || 0) / 100, showCurrency, lang);
}

export function toEmailKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

export function sanitizeId(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
}

export function generateRecordId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'المدير',
  branch: 'الفرع',
  employee: 'الفرع',
};

export const ROLE_LABELS_EN: Record<UserRole, string> = {
  admin: 'Admin',
  branch: 'Branch',
  employee: 'Branch',
};

export function getRoleLabel(role: UserRole, lang: AppLanguage = getCurrentLanguage()): string {
  return lang === 'en' ? ROLE_LABELS_EN[role] : ROLE_LABELS[role];
}

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  submitted: 'تم الإرسال',
  approved: 'معتمد',
  pending_approval: 'بانتظار الاعتماد',
  needs_amendment: 'يحتاج إلى تعديل',
};

export const REPORT_STATUS_LABELS_EN: Record<ReportStatus, string> = {
  submitted: 'Submitted',
  approved: 'Approved',
  pending_approval: 'Pending Approval',
  needs_amendment: 'Needs Amendment',
};

export function getReportStatusLabel(
  status: ReportStatus,
  lang: AppLanguage = getCurrentLanguage(),
): string {
  return lang === 'en' ? REPORT_STATUS_LABELS_EN[status] : REPORT_STATUS_LABELS[status];
}

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  report_created: 'إنشاء تقرير يومي',
  report_amended: 'تعديل تقرير يومي',
  report_deleted: 'حذف تقرير يومي',
  amendment_requested: 'طلب تعديل تقرير',
  amendment_approved: 'اعتماد تعديل تقرير',
  amendment_rejected: 'رفض طلب تعديل',
  branch_created: 'إضافة فرع جديد',
  branch_updated: 'تحديث بيانات فرع',
  branch_deleted: 'حذف فرع',
  branch_status_changed: 'تغيير حالة فرع',
  employee_created: 'إنشاء حساب فرع',
  employee_updated: 'تحديث بيانات دخول فرع',
  employee_deleted: 'حذف حساب دخول فرع',
  employee_status_changed: 'تغيير حالة حساب فرع',
  role_changed: 'تغيير صلاحيات حساب',
  settings_updated: 'تحديث إعدادات النظام',
};

export const AUDIT_ACTION_LABELS_EN: Record<AuditAction, string> = {
  report_created: 'Daily Report Created',
  report_amended: 'Daily Report Amended',
  report_deleted: 'Daily Report Deleted',
  amendment_requested: 'Amendment Requested',
  amendment_approved: 'Amendment Approved',
  amendment_rejected: 'Amendment Rejected',
  branch_created: 'Branch Created',
  branch_updated: 'Branch Updated',
  branch_deleted: 'Branch Deleted',
  branch_status_changed: 'Branch Status Changed',
  employee_created: 'Branch Account Created',
  employee_updated: 'Branch Login Updated',
  employee_deleted: 'Branch Login Deleted',
  employee_status_changed: 'Branch Account Status Changed',
  role_changed: 'Account Role Changed',
  settings_updated: 'System Settings Updated',
};

export function getAuditActionLabel(
  action: AuditAction,
  lang: AppLanguage = getCurrentLanguage(),
): string {
  return lang === 'en'
    ? AUDIT_ACTION_LABELS_EN[action] || action
    : AUDIT_ACTION_LABELS[action] || action;
}

export const ARABIC_WEEKDAYS: { day: number; label: string; short: string }[] = [
  { day: 0, label: 'الأحد', short: 'أحد' },
  { day: 1, label: 'الاثنين', short: 'اثنين' },
  { day: 2, label: 'الثلاثاء', short: 'ثلاثاء' },
  { day: 3, label: 'الأربعاء', short: 'أربعاء' },
  { day: 4, label: 'الخميس', short: 'خميس' },
  { day: 5, label: 'الجمعة', short: 'جمعة' },
  { day: 6, label: 'السبت', short: 'سبت' },
];

export const ENGLISH_WEEKDAYS: { day: number; label: string; short: string }[] = [
  { day: 0, label: 'Sunday', short: 'Sun' },
  { day: 1, label: 'Monday', short: 'Mon' },
  { day: 2, label: 'Tuesday', short: 'Tue' },
  { day: 3, label: 'Wednesday', short: 'Wed' },
  { day: 4, label: 'Thursday', short: 'Thu' },
  { day: 5, label: 'Friday', short: 'Fri' },
  { day: 6, label: 'Saturday', short: 'Sat' },
];

export function getWeekdays(lang: AppLanguage = getCurrentLanguage()) {
  return lang === 'en' ? ENGLISH_WEEKDAYS : ARABIC_WEEKDAYS;
}

export const ARABIC_MONTHS: { value: string; label: string }[] = [
  { value: '01', label: 'يناير' },
  { value: '02', label: 'فبراير' },
  { value: '03', label: 'مارس' },
  { value: '04', label: 'أبريل' },
  { value: '05', label: 'مايو' },
  { value: '06', label: 'يونيو' },
  { value: '07', label: 'يوليو' },
  { value: '08', label: 'أغسطس' },
  { value: '09', label: 'سبتمبر' },
  { value: '10', label: 'أكتوبر' },
  { value: '11', label: 'نوفمبر' },
  { value: '12', label: 'ديسمبر' },
];

export const ENGLISH_MONTHS: { value: string; label: string }[] = [
  { value: '01', label: 'January' },
  { value: '02', label: 'February' },
  { value: '03', label: 'March' },
  { value: '04', label: 'April' },
  { value: '05', label: 'May' },
  { value: '06', label: 'June' },
  { value: '07', label: 'July' },
  { value: '08', label: 'August' },
  { value: '09', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
];

export function getMonths(lang: AppLanguage = getCurrentLanguage()) {
  return lang === 'en' ? ENGLISH_MONTHS : ARABIC_MONTHS;
}
