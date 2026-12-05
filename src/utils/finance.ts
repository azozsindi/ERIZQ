import { Timestamp } from 'firebase/firestore';
import { AuditAction, CalculatedFinancials, ReportStatus, UserRole } from '../types/erizq';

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

export function formatArabicDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '—';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('ar-SA', {
    timeZone: RIYADH_TIMEZONE,
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(dt);
}

export function formatRiyadhDateTime(ts?: Timestamp | Date | string | null): string {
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
  return new Intl.DateTimeFormat('ar-SA', {
    timeZone: RIYADH_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dateObj);
}

export function formatRiyadhTimeOnly(ts?: Timestamp | Date | string | null): string {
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
  return new Intl.DateTimeFormat('ar-SA', {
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

export function formatSAR(amountInRiyals: number, showCurrency = true): string {
  const safe = Number.isFinite(amountInRiyals) ? amountInRiyals : 0;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
  return showCurrency ? `${formatted} ر.س` : formatted;
}

export function formatSARFromHalalas(halalas: number, showCurrency = true): string {
  return formatSAR((halalas || 0) / 100, showCurrency);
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
  branch: 'موظف الفرع',
  employee: 'الموظف',
};

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  submitted: 'تم الإرسال',
  approved: 'معتمد',
  pending_approval: 'بانتظار الاعتماد',
  needs_amendment: 'يحتاج إلى تعديل',
};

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
  employee_created: 'إضافة حساب موظف',
  employee_updated: 'تحديث بيانات موظف',
  employee_deleted: 'حذف حساب مستخدم',
  employee_status_changed: 'تغيير حالة حساب موظف',
  role_changed: 'تغيير صلاحيات مستخدم',
  settings_updated: 'تحديث إعدادات النظام',
};

export const ARABIC_WEEKDAYS: { day: number; label: string; short: string }[] = [
  { day: 0, label: 'الأحد', short: 'أحد' },
  { day: 1, label: 'الاثنين', short: 'اثنين' },
  { day: 2, label: 'الثلاثاء', short: 'ثلاثاء' },
  { day: 3, label: 'الأربعاء', short: 'أربعاء' },
  { day: 4, label: 'الخميس', short: 'خميس' },
  { day: 5, label: 'الجمعة', short: 'جمعة' },
  { day: 6, label: 'السبت', short: 'سبت' },
];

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
