import { toCanvas } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { AppLanguage, getCurrentLanguage } from '../contexts/LanguageContext';
import { DailyReport } from '../types/erizq';
import {
  CashLedgerEntry,
  computeBranchCashLedger,
  formatRiyadhDateTime,
  formatSAR,
  getReportStatusLabel,
  getRiyadhTodayIso,
} from '../utils/finance';
import { apiPostBlob } from './apiClient';

function tx(lang: AppLanguage, ar: string, en: string): string {
  return lang === 'en' ? en : ar;
}

const EXPORT_PHRASE_PAIRS: Array<[string, string]> = [
  ['ملخص لوحة التحكم — تقارير المبيعات اليومية', 'Dashboard Summary — Daily Sales Reports'],
  ['سجل التقارير اليومية — ERIZQ', 'Daily Reports Log — ERIZQ'],
  ['تقرير المبيعات اليومية - ERIZQ', 'Daily Sales Report - ERIZQ'],
  ['التقرير المالي الشهري — ', 'Monthly Financial Report — '],
  ['تقرير مبيعات ', 'Sales Report: '],
  ['كافة الفترات', 'All Periods'],
  ['جميع الفترات', 'All Periods'],
  ['جميع الفروع', 'All Branches'],
  ['فرع محدد', 'Selected Branch'],
  ['ربع سنوي', 'Quarterly'],
  ['شهري', 'Monthly'],
  ['الربع الأول', 'Q1'],
  ['الربع الثاني', 'Q2'],
  ['الربع الثالث', 'Q3'],
  ['الربع الرابع', 'Q4'],
  ['يناير', 'January'],
  ['فبراير', 'February'],
  ['مارس', 'March'],
  ['أبريل', 'April'],
  ['مايو', 'May'],
  ['يونيو', 'June'],
  ['يوليو', 'July'],
  ['أغسطس', 'August'],
  ['سبتمبر', 'September'],
  ['أكتوبر', 'October'],
  ['نوفمبر', 'November'],
  ['ديسمبر', 'December'],
  ['البداية', 'Start'],
  ['اليوم', 'Today'],
  [' إلى ', ' to '],
];

function localizeExportText(text: string, targetLang: AppLanguage): string {
  if (!text) return text;
  let result = text;
  for (const [ar, en] of EXPORT_PHRASE_PAIRS) {
    const from = targetLang === 'en' ? ar : en;
    const to = targetLang === 'en' ? en : ar;
    if (result.includes(from)) {
      result = result.split(from).join(to);
    }
  }
  return result;
}

function renderPrintLangSwitcherHtml(lang: AppLanguage): string {
  const activeStyle =
    'cursor:pointer;background:#C6B697;color:#111111;border:none;border-radius:7px;padding:5px 11px;font-family:inherit;font-size:11px;font-weight:700;';
  const inactiveStyle =
    'cursor:pointer;background:transparent;color:#EAE6DF;border:none;border-radius:7px;padding:5px 11px;font-family:inherit;font-size:11px;font-weight:600;opacity:0.85;';
  return `
    <div style="display:inline-flex;align-items:center;gap:2px;background:rgba(255,255,255,0.08);border:1px solid rgba(198,182,151,0.35);border-radius:9px;padding:2px;" title="${tx(lang, 'تغيير لغة الطباعة', 'Switch Print Language')}">
      <button id="erizq-print-lang-ar" type="button" style="${lang === 'ar' ? activeStyle : inactiveStyle}">العربية</button>
      <button id="erizq-print-lang-en" type="button" style="${lang === 'en' ? activeStyle : inactiveStyle}">English</button>
    </div>
  `;
}

/**
 * Displays a compact ERIZQ-branded modal asking the user to pick Arabic (RTL) or English (LTR)
 * before printing or exporting any report.
 */
export function chooseExportLanguage(actionLabel: {
  ar: string;
  en: string;
}): Promise<AppLanguage | null> {
  return new Promise((resolve) => {
    const existing = document.getElementById('erizq-lang-picker-overlay');
    if (existing) existing.remove();

    const uiLang = getCurrentLanguage();
    const isUiEn = uiLang === 'en';
    const fontFamily = isUiEn
      ? "'Plus Jakarta Sans','IBM Plex Sans Arabic',Arial,sans-serif"
      : "'IBM Plex Sans Arabic',Arial,sans-serif";

    const overlay = document.createElement('div');
    overlay.id = 'erizq-lang-picker-overlay';
    overlay.dir = isUiEn ? 'ltr' : 'rtl';
    overlay.style.cssText = `position:fixed;inset:0;z-index:10000;background:rgba(17,17,17,0.62);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;font-family:${fontFamily};`;

    const badgeStyle =
      'font-size:10px;font-weight:700;color:#8F7748;background:#FAF7F0;border:1px solid #DFD8CA;border-radius:6px;padding:2px 7px;';

    overlay.innerHTML = `
      <div role="dialog" aria-modal="true" style="width:100%;max-width:420px;background:#FFFFFF;border-radius:18px;border:1px solid #E6E3DC;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.32);">
        <div style="background:#111111;color:#EAE6DF;padding:18px 20px;border-bottom:3px solid #C6B697;">
          <div style="font-size:11px;font-weight:700;color:#C6B697;letter-spacing:0.03em;">EMAD RIZQ · ${escapeHtml(isUiEn ? actionLabel.en : actionLabel.ar)}</div>
          <div style="font-size:16px;font-weight:700;margin-top:4px;color:#EAE6DF;">
            ${isUiEn ? 'Choose Document Language' : 'اختر لغة التقرير'}
          </div>
          <div style="font-size:11.5px;color:#BDB7AC;margin-top:3px;">
            ${isUiEn ? 'Select the language for this printout or exported file.' : 'حدد اللغة المطلوبة للطباعة أو التصدير (عربي أو إنجليزي).'}
          </div>
        </div>

        <div style="padding:18px 20px;display:flex;flex-direction:column;gap:10px;">
          <button id="erizq-pick-ar" type="button" style="cursor:pointer;width:100%;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;border-radius:12px;border:1.5px solid ${uiLang === 'ar' ? '#C6B697' : '#E6E3DC'};background:${uiLang === 'ar' ? '#FAF8F3' : '#FFFFFF'};text-align:${isUiEn ? 'left' : 'right'};font-family:inherit;transition:background 0.15s,border-color 0.15s;">
            <div>
              <div style="font-size:14px;font-weight:700;color:#111111;">العربية (Arabic)</div>
              <div style="font-size:11px;color:#6E6A63;margin-top:2px;">${isUiEn ? 'Arabic headers & RTL layout' : 'تقرير باللغة العربية · تنسيق من اليمين لليسار (RTL)'}</div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
              ${uiLang === 'ar' ? `<span style="${badgeStyle}">${isUiEn ? 'Current' : 'الحالية'}</span>` : ''}
              <span style="font-family:'IBM Plex Mono',monospace;font-size:11px;font-weight:700;color:#111111;background:#EFECE6;border-radius:7px;padding:4px 8px;">AR</span>
            </div>
          </button>

          <button id="erizq-pick-en" type="button" style="cursor:pointer;width:100%;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;border-radius:12px;border:1.5px solid ${uiLang === 'en' ? '#C6B697' : '#E6E3DC'};background:${uiLang === 'en' ? '#FAF8F3' : '#FFFFFF'};text-align:${isUiEn ? 'left' : 'right'};font-family:inherit;transition:background 0.15s,border-color 0.15s;">
            <div>
              <div style="font-size:14px;font-weight:700;color:#111111;">English (الإنجليزية)</div>
              <div style="font-size:11px;color:#6E6A63;margin-top:2px;">${isUiEn ? 'English headers & LTR layout' : 'تقرير باللغة الإنجليزية · تنسيق من اليسار لليمين (LTR)'}</div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
              ${uiLang === 'en' ? `<span style="${badgeStyle}">${isUiEn ? 'Current' : 'الحالية'}</span>` : ''}
              <span style="font-family:'IBM Plex Mono',monospace;font-size:11px;font-weight:700;color:#111111;background:#EFECE6;border-radius:7px;padding:4px 8px;">EN</span>
            </div>
          </button>
        </div>

        <div style="padding:12px 20px 16px;border-top:1px solid #F0EDE6;display:flex;justify-content:flex-end;">
          <button id="erizq-pick-cancel" type="button" style="cursor:pointer;background:transparent;color:#6E6A63;border:1px solid #E6E3DC;border-radius:9px;padding:7px 16px;font-family:inherit;font-size:12px;font-weight:600;">
            ${isUiEn ? 'Cancel' : 'إغلاق'}
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    let settled = false;
    const finish = (choice: AppLanguage | null) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('keydown', onKeyDown);
      overlay.remove();
      resolve(choice);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish(null);
    };
    window.addEventListener('keydown', onKeyDown);

    const arBtn = overlay.querySelector<HTMLButtonElement>('#erizq-pick-ar');
    const enBtn = overlay.querySelector<HTMLButtonElement>('#erizq-pick-en');
    const cancelBtn = overlay.querySelector<HTMLButtonElement>('#erizq-pick-cancel');

    const attachHover = (btn: HTMLButtonElement | null, isDefault: boolean) => {
      if (!btn) return;
      btn.addEventListener('mouseenter', () => {
        btn.style.borderColor = '#8F7748';
        btn.style.background = '#FAF7F0';
      });
      btn.addEventListener('mouseleave', () => {
        btn.style.borderColor = isDefault ? '#C6B697' : '#E6E3DC';
        btn.style.background = isDefault ? '#FAF8F3' : '#FFFFFF';
      });
    };
    attachHover(arBtn, uiLang === 'ar');
    attachHover(enBtn, uiLang === 'en');

    arBtn?.addEventListener('click', () => finish('ar'));
    enBtn?.addEventListener('click', () => finish('en'));
    cancelBtn?.addEventListener('click', () => finish(null));
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) finish(null);
    });
  });
}

const FALLBACK_CDN_LOGO =
  'https://cdn.salla.sa/cdn-cgi/image/fit=scale-down,width=400,height=400,onerror=redirect,format=auto/ydDWPq/22qSW3WyUW9SjxPMYxPERDQSpJg5LephWwcf4Lmp.png';

export interface ExportContext {
  title: string;
  dateRangeLabel: string;
  branchLabel: string;
  reports: DailyReport[];
  allReports?: DailyReport[];
}

function getLedgerForExport(ctx: ExportContext): Map<string, CashLedgerEntry> {
  const source = ctx.allReports && ctx.allReports.length > 0 ? ctx.allReports : ctx.reports;
  return computeBranchCashLedger(source);
}

function resolveRowLedger(r: DailyReport, ledger: Map<string, CashLedgerEntry>) {
  const entry = ledger.get(r.reportId);
  const previousCashBalanceHalalas = entry?.previousCashBalanceHalalas ?? 0;
  const requiredDepositHalalas =
    entry?.requiredDepositHalalas ?? previousCashBalanceHalalas + r.cashHalalas - r.expensesHalalas;
  const carriedOverBalanceHalalas =
    entry?.carriedOverBalanceHalalas ?? requiredDepositHalalas - r.depositHalalas;
  return {
    previousCashBalanceHalalas,
    requiredDepositHalalas,
    carriedOverBalanceHalalas,
  };
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function csvCell(value: string | number): string {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildCsvBlob(ctx: ExportContext, lang: AppLanguage = getCurrentLanguage()): Blob {
  const ledger = getLedgerForExport(ctx);
  const headers =
    lang === 'en'
      ? [
          'Date',
          'Branch',
          'Cash (SAR)',
          'Card (SAR)',
          'Total Sales',
          'Expenses',
          'Net Sales',
          'Previous Day Cash (Carryover)',
          'Required Deposit',
          'Actual Deposit',
          'Carried Over to Next Day',
          'Status',
          'Notes',
        ]
      : [
          'التاريخ',
          'الفرع',
          'الكاش (ر.س)',
          'الشبكة (ر.س)',
          'إجمالي المبيعات',
          'المصروفات',
          'صافي المبيعات',
          'كاش اليوم السابق (مرحّل)',
          'المطلوب للإيداع',
          'الإيداع',
          'المرحّل لليوم التالي',
          'الحالة',
          'ملاحظات',
        ];
  const rows = ctx.reports.map((r) => {
    const l = resolveRowLedger(r, ledger);
    return [
      r.reportDate,
      r.branchName,
      r.cash.toFixed(2),
      r.card.toFixed(2),
      r.totalSales.toFixed(2),
      r.expenses.toFixed(2),
      r.netSales.toFixed(2),
      (l.previousCashBalanceHalalas / 100).toFixed(2),
      (l.requiredDepositHalalas / 100).toFixed(2),
      r.deposit.toFixed(2),
      (l.carriedOverBalanceHalalas / 100).toFixed(2),
      getReportStatusLabel(r.status, lang),
      r.notes || '',
    ];
  });
  const content =
    '\uFEFF' + [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  return new Blob([content], { type: 'text/csv;charset=utf-8;' });
}

function buildExportPayloadRows(ctx: ExportContext) {
  const ledger = getLedgerForExport(ctx);
  return ctx.reports.map((r) => {
    const l = resolveRowLedger(r, ledger);
    return {
      reportId: r.reportId,
      reportDate: r.reportDate,
      branchName: r.branchName,
      employeeName: r.employeeName,
      cash: r.cash,
      card: r.card,
      expenses: r.expenses,
      deposit: r.deposit,
      totalSales: r.totalSales,
      netSales: r.netSales,
      previousCashBalance: l.previousCashBalanceHalalas / 100,
      requiredDeposit: l.requiredDepositHalalas / 100,
      carriedOverBalance: l.carriedOverBalanceHalalas / 100,
      depositDifference: r.depositDifference,
      status: r.status,
      notes: r.notes,
    };
  });
}

export async function exportReportsToExcel(
  ctx: ExportContext,
  forcedLang?: AppLanguage,
): Promise<boolean> {
  const lang =
    forcedLang ??
    (await chooseExportLanguage({
      ar: 'تصدير ملف Excel (.xlsx)',
      en: 'Export Excel (.xlsx)',
    }));
  if (!lang) return false;

  const localizedCtx: ExportContext = {
    ...ctx,
    title: localizeExportText(ctx.title, lang),
    dateRangeLabel: localizeExportText(ctx.dateRangeLabel, lang),
    branchLabel: localizeExportText(ctx.branchLabel, lang),
  };

  const suffix = lang.toUpperCase();
  try {
    const blob = await apiPostBlob('/api/exports/excel', {
      title: localizedCtx.title,
      dateRangeLabel: localizedCtx.dateRangeLabel,
      branchLabel: localizedCtx.branchLabel,
      reports: buildExportPayloadRows(localizedCtx),
      lang,
    });
    triggerDownload(blob, `ERIZQ-Sales-${getRiyadhTodayIso()}-${suffix}.xlsx`);
  } catch {
    triggerDownload(buildCsvBlob(localizedCtx, lang), `ERIZQ-Sales-${getRiyadhTodayIso()}-${suffix}.csv`);
  }
  return true;
}

export async function exportReportsToCsv(
  ctx: ExportContext,
  forcedLang?: AppLanguage,
): Promise<boolean> {
  const lang =
    forcedLang ??
    (await chooseExportLanguage({
      ar: 'تصدير ملف CSV',
      en: 'Export CSV',
    }));
  if (!lang) return false;

  const suffix = lang.toUpperCase();
  try {
    const blob = await apiPostBlob('/api/exports/csv', {
      reports: buildExportPayloadRows(ctx),
      lang,
    });
    triggerDownload(blob, `ERIZQ-Sales-${getRiyadhTodayIso()}-${suffix}.csv`);
  } catch {
    triggerDownload(buildCsvBlob(ctx, lang), `ERIZQ-Sales-${getRiyadhTodayIso()}-${suffix}.csv`);
  }
  return true;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function removeExistingPrintOverlay() {
  const existing = document.getElementById('erizq-print-overlay');
  if (existing) existing.remove();
  document.body.classList.remove('erizq-printing');
}

let cachedLogoDataUrl: string | null = null;

async function getInlineLogoDataUrl(): Promise<string> {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;
  const primaryUrl = `${window.location.origin}/logo.png`;
  try {
    const res = await fetch(primaryUrl, { cache: 'force-cache' });
    if (res.ok) {
      const blob = await res.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || primaryUrl));
        reader.onerror = () => reject(new Error('Failed to read logo blob'));
        reader.readAsDataURL(blob);
      });
      if (dataUrl.startsWith('data:image/')) {
        cachedLogoDataUrl = dataUrl;
        return dataUrl;
      }
    }
  } catch {
    // Fall back to direct URL if fetch fails
  }
  return primaryUrl;
}

function loadHtmlImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function renderFallbackReportCanvas(
  ctx: ExportContext,
  ledger: Map<string, CashLedgerEntry>,
  totals: {
    cash: number;
    card: number;
    total: number;
    expenses: number;
    net: number;
    deposit: number;
    latestCarried: number;
  },
  issuedAt: string,
  logoSrc: string,
  lang: AppLanguage = getCurrentLanguage(),
): Promise<HTMLCanvasElement> {
  const isEn = lang === 'en';
  const b = (ar: string, en: string) => tx(lang, ar, en);
  const fontFamily = isEn
    ? '"Plus Jakarta Sans", "IBM Plex Sans Arabic", Arial, sans-serif'
    : '"IBM Plex Sans Arabic", Arial, sans-serif';
  const width = 2080;
  const padding = 56;
  const rowHeight = 46;
  const headerBlockHeight = 200;
  const kpiHeight = 120;
  const tableHeaderHeight = 52;
  const footerHeight = 90;
  const rowsCount = Math.max(1, ctx.reports.length);
  const height =
    padding * 2 +
    headerBlockHeight +
    28 +
    kpiHeight +
    28 +
    tableHeaderHeight +
    rowsCount * rowHeight +
    rowHeight +
    footerHeight;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d');
  if (!c) return canvas;

  c.fillStyle = '#FFFFFF';
  c.fillRect(0, 0, width, height);

  // Branded Obsidian Header
  let y = padding;
  c.fillStyle = '#111111';
  c.fillRect(padding, y, width - padding * 2, headerBlockHeight);
  c.fillStyle = '#C6B697';
  c.fillRect(padding, y + headerBlockHeight - 8, width - padding * 2, 8);

  const logoImg = await loadHtmlImage(logoSrc);
  const rightEdge = width - padding - 36;
  const leftEdge = padding + 36;
  if (logoImg) {
    const maxLogoH = 112;
    const ratio = logoImg.naturalWidth > 0 ? logoImg.naturalWidth / logoImg.naturalHeight : 1;
    const drawW = Math.min(240, Math.round(maxLogoH * ratio));
    const drawH = Math.round(drawW / ratio);
    const lx = isEn ? leftEdge : rightEdge - drawW;
    c.drawImage(logoImg, lx, y + (headerBlockHeight - 8 - drawH) / 2, drawW, drawH);
  }

  c.direction = isEn ? 'ltr' : 'rtl';
  c.textAlign = isEn ? 'left' : 'right';
  const brandX = isEn
    ? leftEdge + (logoImg ? 260 : 0)
    : rightEdge - (logoImg ? 260 : 0);
  c.fillStyle = '#EAE6DF';
  c.font = `700 38px ${fontFamily}`;
  c.fillText('EMAD RIZQ · عماد رزق', brandX, y + 84);
  c.fillStyle = '#C6B697';
  c.font = `600 24px ${fontFamily}`;
  c.fillText(ctx.title, brandX, y + 132);

  c.textAlign = isEn ? 'right' : 'left';
  c.fillStyle = '#EAE6DF';
  c.font = `500 22px ${fontFamily}`;
  const metaX = isEn ? rightEdge : leftEdge;
  c.fillText(`${b('الفترة:', 'Period:')} ${ctx.dateRangeLabel}`, metaX, y + 66);
  c.fillText(`${b('الفرع:', 'Branch:')} ${ctx.branchLabel}`, metaX, y + 106);
  c.fillText(`${b('الإصدار:', 'Issued:')} ${issuedAt}`, metaX, y + 146);

  // KPI cards
  y += headerBlockHeight + 28;
  const kpis = [
    { label: b('إجمالي المبيعات', 'Total Sales'), value: formatSAR(totals.total / 100, true, lang), color: '#111111' },
    { label: b('إجمالي الكاش', 'Total Cash'), value: formatSAR(totals.cash / 100, true, lang), color: '#161513' },
    { label: b('إجمالي الشبكة', 'Total Card'), value: formatSAR(totals.card / 100, true, lang), color: '#161513' },
    { label: b('إجمالي المصروفات', 'Total Expenses'), value: formatSAR(totals.expenses / 100, true, lang), color: '#B45309' },
    { label: b('إجمالي الإيداعات', 'Total Deposits'), value: formatSAR(totals.deposit / 100, true, lang), color: '#161513' },
    { label: b('صافي المبيعات', 'Net Sales'), value: formatSAR(totals.net / 100, true, lang), color: '#15803D' },
  ];
  const cardGap = 16;
  const cardW = (width - padding * 2 - cardGap * 5) / 6;
  kpis.forEach((k, idx) => {
    const cx = isEn
      ? padding + idx * (cardW + cardGap)
      : width - padding - cardW - idx * (cardW + cardGap);
    c.fillStyle = '#F6F5F2';
    c.fillRect(cx, y, cardW, kpiHeight);
    c.strokeStyle = '#E6E3DC';
    c.lineWidth = 2;
    c.strokeRect(cx, y, cardW, kpiHeight);
    c.textAlign = isEn ? 'left' : 'right';
    c.fillStyle = '#6E6A63';
    c.font = `500 20px ${fontFamily}`;
    c.fillText(k.label, isEn ? cx + 18 : cx + cardW - 18, y + 42);
    c.textAlign = 'left';
    c.fillStyle = k.color;
    c.font = '700 24px "IBM Plex Mono", monospace';
    c.fillText(k.value, cx + 18, y + 88);
  });

  // Table Header (12 columns summing to 1968px)
  y += kpiHeight + 28;
  const textAlign = isEn ? ('left' as const) : ('right' as const);
  const numAlign = isEn ? ('right' as const) : ('left' as const);
  const cols = [
    { label: b('التاريخ', 'Date'), w: 188, align: textAlign },
    { label: b('الفرع', 'Branch'), w: 242, align: textAlign },
    { label: b('الكاش', 'Cash'), w: 142, align: numAlign },
    { label: b('الشبكة', 'Card'), w: 142, align: numAlign },
    { label: b('الإجمالي', 'Total'), w: 152, align: numAlign },
    { label: b('المصروف', 'Expenses'), w: 138, align: numAlign },
    { label: b('الصافي', 'Net'), w: 152, align: numAlign },
    { label: b('السابق', 'Prev'), w: 142, align: numAlign },
    { label: b('المطلوب', 'Required'), w: 152, align: numAlign },
    { label: b('الإيداع', 'Deposit'), w: 142, align: numAlign },
    { label: b('المرحّل', 'Carry'), w: 152, align: numAlign },
    { label: b('الحالة', 'Status'), w: 224, align: textAlign },
  ];

  c.fillStyle = '#262421';
  c.fillRect(padding, y, width - padding * 2, tableHeaderHeight);
  let colX = isEn ? padding : width - padding;
  cols.forEach((col) => {
    const startX = isEn ? colX : colX - col.w;
    if (isEn) colX += col.w;
    else colX -= col.w;
    c.fillStyle = '#FFFFFF';
    c.font = `600 19px ${fontFamily}`;
    c.textAlign = col.align;
    const txPos = col.align === 'right' ? startX + col.w - 10 : startX + 10;
    c.fillText(col.label, txPos, y + 34);
  });
  y += tableHeaderHeight;

  // Table Rows
  ctx.reports.forEach((r, idx) => {
    if (idx % 2 === 1) {
      c.fillStyle = '#FAF9F6';
      c.fillRect(padding, y, width - padding * 2, rowHeight);
    }
    const l = resolveRowLedger(r, ledger);
    const vals = [
      r.reportDate,
      r.branchName,
      formatSAR(r.cash, false, lang),
      formatSAR(r.card, false, lang),
      formatSAR(r.totalSales, false, lang),
      formatSAR(r.expenses, false, lang),
      formatSAR(r.netSales, false, lang),
      formatSAR(l.previousCashBalanceHalalas / 100, false, lang),
      formatSAR(l.requiredDepositHalalas / 100, false, lang),
      formatSAR(r.deposit, false, lang),
      formatSAR(l.carriedOverBalanceHalalas / 100, false, lang),
      getReportStatusLabel(r.status, lang),
    ];
    let rx = isEn ? padding : width - padding;
    cols.forEach((col, ci) => {
      const startX = isEn ? rx : rx - col.w;
      if (isEn) rx += col.w;
      else rx -= col.w;
      c.textAlign = col.align;
      c.fillStyle =
        ci === 6
          ? '#15803D'
          : ci === 5
            ? '#B45309'
            : ci === 10
              ? l.carriedOverBalanceHalalas > 0
                ? '#8F7748'
                : l.carriedOverBalanceHalalas < 0
                  ? '#B91C1C'
                  : '#15803D'
              : '#161513';
      c.font =
        ci >= 2 && ci <= 10
          ? `${ci === 4 || ci === 6 || ci === 8 || ci === 10 ? '700' : '500'} 18px "IBM Plex Mono", monospace`
          : `500 18px ${fontFamily}`;
      const txPos = col.align === 'right' ? startX + col.w - 10 : startX + 10;
      c.fillText(vals[ci].slice(0, 22), txPos, y + 31);
    });
    c.strokeStyle = '#E6E3DC';
    c.beginPath();
    c.moveTo(padding, y + rowHeight);
    c.lineTo(width - padding, y + rowHeight);
    c.stroke();
    y += rowHeight;
  });

  // Totals Footer Row
  c.fillStyle = '#EFECE6';
  c.fillRect(padding, y, width - padding * 2, rowHeight);
  const footVals = [
    `${b('الإجمالي', 'Total')} (${ctx.reports.length})`,
    '',
    formatSAR(totals.cash / 100, false, lang),
    formatSAR(totals.card / 100, false, lang),
    formatSAR(totals.total / 100, false, lang),
    formatSAR(totals.expenses / 100, false, lang),
    formatSAR(totals.net / 100, false, lang),
    '—',
    '—',
    formatSAR(totals.deposit / 100, false, lang),
    formatSAR(totals.latestCarried / 100, false, lang),
    'SAR',
  ];
  let fx = isEn ? padding : width - padding;
  cols.forEach((col, ci) => {
    const startX = isEn ? fx : fx - col.w;
    if (isEn) fx += col.w;
    else fx -= col.w;
    if (!footVals[ci]) return;
    c.textAlign = col.align;
    c.fillStyle =
      ci === 6
        ? '#15803D'
        : ci === 10
          ? totals.latestCarried > 0
            ? '#8F7748'
            : totals.latestCarried < 0
              ? '#B91C1C'
              : '#15803D'
          : '#111111';
    c.font =
      ci >= 2 && ci <= 10
        ? '700 18px "IBM Plex Mono", monospace'
        : `700 19px ${fontFamily}`;
    const txPos = col.align === 'right' ? startX + col.w - 10 : startX + 10;
    c.fillText(footVals[ci], txPos, y + 31);
  });

  // Bottom Brand Line
  y += rowHeight + 40;
  c.fillStyle = '#6E6A63';
  c.font = `500 19px ${fontFamily}`;
  c.textAlign = isEn ? 'left' : 'right';
  c.fillText(
    b(
      'EMAD RIZQ (عماد رزق) — نظام إدارة تقارير المبيعات اليومية',
      'EMAD RIZQ — Daily Sales Report Management System',
    ),
    isEn ? padding : width - padding,
    y,
  );
  c.textAlign = isEn ? 'right' : 'left';
  c.fillText(
    b('العملة: الريال السعودي (SAR)', 'Currency: Saudi Riyal (SAR)'),
    isEn ? width - padding : padding,
    y,
  );

  return canvas;
}

function saveCanvasAsPdf(canvas: HTMLCanvasElement, filename: string): void {
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const marginMm = 10;
  const contentWidthMm = 297 - marginMm * 2; // 277mm
  const contentHeightMm = 210 - marginMm * 2; // 190mm
  const pxPerMm = canvas.width / contentWidthMm;
  const maxSlicePx = Math.max(1, Math.floor(contentHeightMm * pxPerMm));

  let offsetY = 0;
  let pageIdx = 0;

  while (offsetY < canvas.height) {
    const sliceHeightPx = Math.min(maxSlicePx, canvas.height - offsetY);
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = sliceHeightPx;
    const sCtx = sliceCanvas.getContext('2d');
    if (sCtx) {
      sCtx.fillStyle = '#ffffff';
      sCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      sCtx.drawImage(
        canvas,
        0,
        offsetY,
        canvas.width,
        sliceHeightPx,
        0,
        0,
        canvas.width,
        sliceHeightPx,
      );
    }

    const sliceImg = sliceCanvas.toDataURL('image/png');
    const sliceHeightMm = sliceHeightPx / pxPerMm;

    if (pageIdx > 0) {
      pdf.addPage();
    }
    pdf.addImage(sliceImg, 'PNG', marginMm, marginMm, contentWidthMm, sliceHeightMm, undefined, 'FAST');

    offsetY += sliceHeightPx;
    pageIdx += 1;
  }

  const pdfBlob = pdf.output('blob');
  triggerDownload(pdfBlob, filename);
}

/**
 * Renders an in-document branded print preview sheet with the official EMAD RIZQ logo
 * and generates a crisp multi-page A4 landscape PDF file on click (works reliably inside
 * sandboxed iframes where window.print() is blocked, as well as on desktop & mobile browsers).
 */
export function printReportsAsPdf(ctx: ExportContext, forcedLang?: AppLanguage): void {
  if (!forcedLang) {
    void chooseExportLanguage({
      ar: 'طباعة / حفظ التقرير (PDF)',
      en: 'Print / Save Report (PDF)',
    }).then((chosen) => {
      if (chosen) printReportsAsPdf(ctx, chosen);
    });
    return;
  }

  removeExistingPrintOverlay();

  const lang = forcedLang;
  const isEn = lang === 'en';
  const dir = isEn ? 'ltr' : 'rtl';
  const b = (ar: string, en: string) => tx(lang, ar, en);
  const sheetFont = isEn
    ? "'Plus Jakarta Sans','IBM Plex Sans Arabic',Arial,sans-serif"
    : "'IBM Plex Sans Arabic',Arial,sans-serif";
  const textAlign = isEn ? 'left' : 'right';
  const numAlign = isEn ? 'right' : 'left';

  const localizedCtx: ExportContext = {
    ...ctx,
    title: localizeExportText(ctx.title, lang),
    dateRangeLabel: localizeExportText(ctx.dateRangeLabel, lang),
    branchLabel: localizeExportText(ctx.branchLabel, lang),
  };

  const ledger = getLedgerForExport(localizedCtx);

  const latestByBranch = new Map<string, DailyReport>();
  for (const r of ctx.reports) {
    const cur = latestByBranch.get(r.branchId);
    if (!cur || r.reportDate > cur.reportDate) latestByBranch.set(r.branchId, r);
  }
  let latestCarried = 0;
  latestByBranch.forEach((rep) => {
    latestCarried += resolveRowLedger(rep, ledger).carriedOverBalanceHalalas;
  });

  const totals = ctx.reports.reduce(
    (acc, r) => ({
      cash: acc.cash + r.cashHalalas,
      card: acc.card + r.cardHalalas,
      total: acc.total + r.totalSalesHalalas,
      expenses: acc.expenses + r.expensesHalalas,
      net: acc.net + r.netSalesHalalas,
      deposit: acc.deposit + r.depositHalalas,
      latestCarried,
    }),
    { cash: 0, card: 0, total: 0, expenses: 0, net: 0, deposit: 0, latestCarried },
  );

  const logoPrimarySrc = `${window.location.origin}/logo.png`;
  const issuedAt = formatRiyadhDateTime(new Date(), lang);

  const rowsHtml = ctx.reports
    .map((r) => {
      const l = resolveRowLedger(r, ledger);
      const carriedColor =
        l.carriedOverBalanceHalalas > 0
          ? '#8F7748'
          : l.carriedOverBalanceHalalas < 0
            ? '#B91C1C'
            : '#15803D';
      return `
      <tr style="border-bottom:1px solid #E6E3DC;">
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${textAlign};color:#161513;">${escapeHtml(r.reportDate)}</td>
        <td style="padding:7px 5px;font-weight:600;color:#161513;text-align:${textAlign};">${escapeHtml(r.branchName)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(r.cash, false, lang)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(r.card, false, lang)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};font-weight:700;color:#111111;">${formatSAR(r.totalSales, false, lang)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#B45309;">${formatSAR(r.expenses, false, lang)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};font-weight:700;color:#15803D;">${formatSAR(r.netSales, false, lang)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#6E6A63;">${formatSAR(l.previousCashBalanceHalalas / 100, false, lang)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};font-weight:700;color:#111111;">${formatSAR(l.requiredDepositHalalas / 100, false, lang)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(r.deposit, false, lang)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};font-weight:700;color:${carriedColor};">${formatSAR(l.carriedOverBalanceHalalas / 100, false, lang)}</td>
        <td style="padding:7px 5px;color:#161513;text-align:${textAlign};">${escapeHtml(getReportStatusLabel(r.status, lang))}</td>
      </tr>
    `;
    })
    .join('');

  const overlay = document.createElement('div');
  overlay.id = 'erizq-print-overlay';
  overlay.dir = dir;
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:9999;background:rgba(17,17,17,0.65);backdrop-filter:blur(3px);overflow-y:auto;padding:16px;';

  overlay.innerHTML = `
    <div class="no-print" style="max-width:1040px;margin:0 auto 12px auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;background:#111111;color:#EAE6DF;padding:12px 18px;border-radius:14px;border:1px solid rgba(198,182,151,0.3);">
      <div>
        <div style="font-size:13px;font-weight:700;">${b('معاينة الطباعة · EMAD RIZQ', 'Print Preview · EMAD RIZQ')}</div>
        <div id="erizq-print-status" style="font-size:11px;color:#C6B697;margin-top:2px;">${b('جاهز للتحميل كملف PDF أو الطباعة المباشرة مع الشعار', 'Ready to download as PDF or print directly with logo')}</div>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
        ${renderPrintLangSwitcherHtml(lang)}
        <button id="erizq-print-now-btn" type="button" style="cursor:pointer;background:#C6B697;color:#111111;border:none;border-radius:10px;padding:8px 18px;font-family:inherit;font-size:12px;font-weight:700;">
          ${b('طباعة / حفظ PDF', 'Save as PDF')}
        </button>
        <button id="erizq-native-print-btn" type="button" style="cursor:pointer;background:rgba(255,255,255,0.08);color:#EAE6DF;border:1px solid rgba(198,182,151,0.35);border-radius:10px;padding:8px 14px;font-family:inherit;font-size:12px;font-weight:600;">
          ${b('طباعة مباشرة', 'Direct Print')}
        </button>
        <button id="erizq-print-close-btn" type="button" style="cursor:pointer;background:transparent;color:#EAE6DF;border:1px solid rgba(255,255,255,0.22);border-radius:10px;padding:8px 14px;font-family:inherit;font-size:12px;font-weight:600;">
          ${b('إغلاق', 'Close')}
        </button>
      </div>
    </div>

    <div id="erizq-print-sheet" style="max-width:1040px;margin:0 auto;background:#ffffff;color:#161513;border-radius:16px;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,0.25);font-family:${sheetFont};font-size:11px;">
      <!-- Branded Official Header with EMAD RIZQ Logo -->
      <div style="background:#111111;color:#EAE6DF;padding:18px 22px;border-radius:12px;border-bottom:4px solid #C6B697;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;margin-bottom:18px;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
        <div style="display:flex;align-items:center;gap:14px;">
          <div style="background:#111111;border:1px solid rgba(198,182,151,0.35);border-radius:10px;padding:6px 10px;display:flex;align-items:center;justify-content:center;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
            <img
              id="erizq-print-logo"
              src="${logoPrimarySrc}"
              alt="EMAD RIZQ"
              referrerpolicy="no-referrer"
              style="height:54px;width:auto;display:block;object-fit:contain;"
            />
          </div>
          <div>
            <div style="font-size:19px;font-weight:700;letter-spacing:0.03em;color:#EAE6DF;">EMAD RIZQ · عماد رزق</div>
            <div style="font-size:12px;color:#C6B697;margin-top:3px;font-weight:600;">${escapeHtml(localizedCtx.title)}</div>
          </div>
        </div>
        <div style="text-align:${numAlign};font-size:11px;color:#EAE6DF;line-height:1.8;">
          <div><strong>${b('الفترة:', 'Period:')}</strong> ${escapeHtml(localizedCtx.dateRangeLabel)}</div>
          <div><strong>${b('الفرع:', 'Branch:')}</strong> ${escapeHtml(localizedCtx.branchLabel)}</div>
          <div><strong>${b('تاريخ الإصدار:', 'Issued:')}</strong> ${escapeHtml(issuedAt)}</div>
        </div>
      </div>

      <!-- Financial KPI Summary -->
      <div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin-bottom:18px;">
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${b('إجمالي المبيعات', 'Total Sales')}</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#111111;">${formatSAR(totals.total / 100, true, lang)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${b('إجمالي الكاش', 'Total Cash')}</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#161513;">${formatSAR(totals.cash / 100, true, lang)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${b('إجمالي الشبكة', 'Total Card')}</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#161513;">${formatSAR(totals.card / 100, true, lang)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${b('إجمالي المصروفات', 'Total Expenses')}</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#B45309;">${formatSAR(totals.expenses / 100, true, lang)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${b('إجمالي الإيداعات', 'Total Deposits')}</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#161513;">${formatSAR(totals.deposit / 100, true, lang)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${b('صافي المبيعات', 'Net Sales')}</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#15803D;">${formatSAR(totals.net / 100, true, lang)}</div>
        </div>
      </div>

      <!-- Reports Table -->
      <div style="overflow-x:auto;">
        <table style="width:100%;border-collapse:collapse;font-size:10px;">
          <thead>
            <tr style="background:#262421;color:#ffffff;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <th style="padding:8px 5px;text-align:${textAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('التاريخ', 'Date')}</th>
              <th style="padding:8px 5px;text-align:${textAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('الفرع', 'Branch')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('الكاش', 'Cash')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('الشبكة', 'Card')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('الإجمالي', 'Total')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('المصروف', 'Expenses')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('الصافي', 'Net')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('السابق', 'Prev')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('المطلوب', 'Required')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('الإيداع', 'Deposit')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('المرحّل', 'Carry')}</th>
              <th style="padding:8px 5px;text-align:${textAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('الحالة', 'Status')}</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || `<tr><td colspan="12" style="text-align:center;padding:24px;color:#6E6A63;">${b('لا توجد تقارير ضمن النطاق المحدد', 'No reports within the selected scope')}</td></tr>`}
          </tbody>
          <tfoot>
            <tr style="background:#EFECE6;font-weight:700;color:#111111;border-top:2px solid #111111;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <td colspan="2" style="padding:9px 5px;text-align:${textAlign};">${b(`الإجمالي (${ctx.reports.length} تقرير)`, `Total (${ctx.reports.length} ${ctx.reports.length === 1 ? 'report' : 'reports'})`)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(totals.cash / 100, false, lang)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(totals.card / 100, false, lang)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(totals.total / 100, false, lang)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(totals.expenses / 100, false, lang)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#15803D;">${formatSAR(totals.net / 100, false, lang)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#6E6A63;">—</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#6E6A63;">—</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(totals.deposit / 100, false, lang)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:${totals.latestCarried > 0 ? '#8F7748' : totals.latestCarried < 0 ? '#B91C1C' : '#15803D'};">${formatSAR(totals.latestCarried / 100, false, lang)}</td>
              <td style="padding:9px 5px;text-align:${textAlign};">SAR</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <!-- Footer -->
      <div style="margin-top:18px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;font-size:10px;color:#6E6A63;border-top:1px solid #E6E3DC;padding-top:10px;">
        <div>${b('EMAD RIZQ (عماد رزق) — نظام إدارة تقارير المبيعات اليومية', 'EMAD RIZQ — Daily Sales Report Management System')}</div>
        <div>${b('العملة: الريال السعودي (SAR)', 'Currency: Saudi Riyal (SAR)')}</div>
      </div>
    </div>
  `;

  document.body.classList.add('erizq-printing');
  document.body.appendChild(overlay);

  const logoImg = overlay.querySelector<HTMLImageElement>('#erizq-print-logo');
  if (logoImg) {
    logoImg.onerror = () => {
      if (logoImg.src !== FALLBACK_CDN_LOGO) {
        logoImg.src = FALLBACK_CDN_LOGO;
      }
    };
  }

  // Pre-inline the logo as data URL so PDF capture always includes the crisp logo
  void getInlineLogoDataUrl().then((dataUrl) => {
    if (logoImg && dataUrl.startsWith('data:image/')) {
      logoImg.src = dataUrl;
    }
  });

  const closeOverlay = () => {
    window.removeEventListener('keydown', onKeyDown);
    removeExistingPrintOverlay();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeOverlay();
  };
  window.addEventListener('keydown', onKeyDown);

  const printNowBtn = overlay.querySelector<HTMLButtonElement>('#erizq-print-now-btn');
  const nativePrintBtn = overlay.querySelector<HTMLButtonElement>('#erizq-native-print-btn');
  const closeBtn = overlay.querySelector<HTMLButtonElement>('#erizq-print-close-btn');
  const statusEl = overlay.querySelector<HTMLDivElement>('#erizq-print-status');
  const sheetEl = overlay.querySelector<HTMLDivElement>('#erizq-print-sheet');

  let generating = false;

  const generateAndDownloadPdf = async (statusSuffix?: string) => {
    if (generating || !sheetEl) return;
    generating = true;
    const originalLabel = printNowBtn?.textContent || b('طباعة / حفظ PDF', 'Save as PDF');
    if (printNowBtn) {
      printNowBtn.disabled = true;
      printNowBtn.style.opacity = '0.7';
      printNowBtn.textContent = b('جاري تجهيز PDF...', 'Generating PDF...');
    }
    if (statusEl) {
      statusEl.textContent = b(
        'جاري تجهيز ملف PDF عالي الدقة مع شعار عماد رزق...',
        'Preparing high-resolution PDF with EMAD RIZQ branding...',
      );
    }

    let offscreenHost: HTMLDivElement | null = null;
    try {
      const logoDataUrl = await getInlineLogoDataUrl();
      if (logoImg && logoDataUrl.startsWith('data:image/')) {
        logoImg.src = logoDataUrl;
      }

      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }

      // Clone sheet at fixed landscape desktop width (1040px) so mobile exports never clip table columns
      offscreenHost = document.createElement('div');
      offscreenHost.dir = dir;
      offscreenHost.style.cssText =
        'position:fixed;left:0;top:0;width:1040px;opacity:0;background:#ffffff;z-index:-1;pointer-events:none;overflow:visible;';
      const clonedSheet = sheetEl.cloneNode(true) as HTMLDivElement;
      clonedSheet.style.maxWidth = '1040px';
      clonedSheet.style.width = '1040px';
      clonedSheet.style.margin = '0';
      clonedSheet.style.boxShadow = 'none';
      clonedSheet.style.borderRadius = '0';
      const clonedLogo = clonedSheet.querySelector<HTMLImageElement>('#erizq-print-logo');
      if (clonedLogo && logoDataUrl.startsWith('data:image/')) {
        clonedLogo.src = logoDataUrl;
      }
      offscreenHost.appendChild(clonedSheet);
      document.body.appendChild(offscreenHost);

      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

      let renderedCanvas: HTMLCanvasElement;
      try {
        renderedCanvas = await toCanvas(clonedSheet, {
          pixelRatio: 2,
          backgroundColor: '#ffffff',
          cacheBust: false,
          skipFonts: true,
        });
      } catch {
        renderedCanvas = await renderFallbackReportCanvas(
          localizedCtx,
          ledger,
          totals,
          issuedAt,
          logoDataUrl,
          lang,
        );
      }

      const filename = `ERIZQ-Report-${getRiyadhTodayIso()}-${lang.toUpperCase()}.pdf`;
      saveCanvasAsPdf(renderedCanvas, filename);

      if (statusEl) {
        statusEl.textContent =
          statusSuffix ||
          b(
            'تم تحميل ملف PDF بنجاح — يمكنك فتحه وطباعته مباشرة.',
            'PDF downloaded successfully — ready to open and print.',
          );
      }
    } catch {
      try {
        const logoDataUrl = await getInlineLogoDataUrl();
        const fallbackCanvas = await renderFallbackReportCanvas(
          localizedCtx,
          ledger,
          totals,
          issuedAt,
          logoDataUrl,
          lang,
        );
        saveCanvasAsPdf(fallbackCanvas, `ERIZQ-Report-${getRiyadhTodayIso()}-${lang.toUpperCase()}.pdf`);
        if (statusEl) {
          statusEl.textContent = b(
            'تم تحميل ملف PDF بنجاح — يمكنك فتحه وطباعته مباشرة.',
            'PDF downloaded successfully — ready to open and print.',
          );
        }
      } catch {
        if (statusEl) {
          statusEl.textContent = b(
            'تعذر إنشاء ملف PDF، جرب زر «طباعة مباشرة».',
            'Unable to generate PDF; try "Direct Print".',
          );
        }
      }
    } finally {
      if (offscreenHost) offscreenHost.remove();
      generating = false;
      if (printNowBtn) {
        printNowBtn.disabled = false;
        printNowBtn.style.opacity = '1';
        printNowBtn.textContent = originalLabel;
      }
    }
  };

  const tryNativePrintOrDownload = () => {
    let beforePrintFired = false;
    const onBeforePrint = () => {
      beforePrintFired = true;
    };
    window.addEventListener('beforeprint', onBeforePrint, { once: true });

    const start = performance.now();
    try {
      window.focus();
      window.print();
    } catch {
      // Blocked by sandbox
    }
    const elapsed = performance.now() - start;

    setTimeout(() => {
      window.removeEventListener('beforeprint', onBeforePrint);
      // Sandboxed preview iframes silently ignore window.print() in < 25ms without firing beforeprint
      if (!beforePrintFired && elapsed < 25) {
        void generateAndDownloadPdf(
          b(
            'المتصفح قيّد نافذة الطباعة داخل المعاينة — تم تحميل ملف PDF الجاهز للطباعة تلقائياً.',
            'Browser print dialog is restricted in preview — print-ready PDF downloaded automatically.',
          ),
        );
      }
    }, 150);
  };

  const langArBtn = overlay.querySelector<HTMLButtonElement>('#erizq-print-lang-ar');
  const langEnBtn = overlay.querySelector<HTMLButtonElement>('#erizq-print-lang-en');
  langArBtn?.addEventListener('click', () => {
    if (lang !== 'ar') {
      window.removeEventListener('keydown', onKeyDown);
      printReportsAsPdf(ctx, 'ar');
    }
  });
  langEnBtn?.addEventListener('click', () => {
    if (lang !== 'en') {
      window.removeEventListener('keydown', onKeyDown);
      printReportsAsPdf(ctx, 'en');
    }
  });

  printNowBtn?.addEventListener('click', () => {
    void generateAndDownloadPdf();
  });
  nativePrintBtn?.addEventListener('click', tryNativePrintOrDownload);
  closeBtn?.addEventListener('click', closeOverlay);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeOverlay();
  });
}

export interface MonthlyClosingBranchRow {
  branchId: string;
  branchName: string;
  reportCount: number;
  openingCarryoverHalalas: number;
  cashHalalas: number;
  cardHalalas: number;
  totalSalesHalalas: number;
  targetHalalas: number;
  expensesHalalas: number;
  netSalesHalalas: number;
  depositHalalas: number;
  closingCarryoverHalalas: number;
  prevMonthSalesHalalas: number;
}

export interface MonthlyClosingContext {
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. ديسمبر 2026
  prevMonthLabel: string; // e.g. نوفمبر 2026
  branchScopeLabel: string;
  rows: MonthlyClosingBranchRow[];
  totals: {
    reportCount: number;
    openingCarryoverHalalas: number;
    cashHalalas: number;
    cardHalalas: number;
    totalSalesHalalas: number;
    targetHalalas: number;
    expensesHalalas: number;
    netSalesHalalas: number;
    depositHalalas: number;
    closingCarryoverHalalas: number;
  };
  prevTotals: {
    cashHalalas: number;
    cardHalalas: number;
    totalSalesHalalas: number;
    expensesHalalas: number;
    depositHalalas: number;
  };
}

function formatGrowthBadgeText(
  current: number,
  previous: number,
  lang: AppLanguage = getCurrentLanguage(),
): { text: string; color: string } {
  if (previous <= 0) {
    return current > 0
      ? { text: tx(lang, 'جديد', 'New'), color: '#8F7748' }
      : { text: '—', color: '#6E6A63' };
  }
  const pct = ((current - previous) / previous) * 100;
  const sign = pct >= 0 ? '+' : '';
  return {
    text: `${sign}${pct.toFixed(1)}%`,
    color: pct >= 0 ? '#15803D' : '#B91C1C',
  };
}

/**
 * Generates an official, accountant-ready Monthly Financial Closing Report PDF
 * (تقرير الإغلاق المالي الشهري) with opening/closing cash carryovers, branch targets,
 * MoM comparison, and executive sign-off blocks.
 */
export function printMonthlyClosingPdf(
  ctx: MonthlyClosingContext,
  forcedLang?: AppLanguage,
): void {
  if (!forcedLang) {
    void chooseExportLanguage({
      ar: 'تقرير الإغلاق الشهري (PDF)',
      en: 'Monthly Closing Report (PDF)',
    }).then((chosen) => {
      if (chosen) printMonthlyClosingPdf(ctx, chosen);
    });
    return;
  }

  removeExistingPrintOverlay();

  const lang = forcedLang;
  const isEn = lang === 'en';
  const dir = isEn ? 'ltr' : 'rtl';
  const b = (ar: string, en: string) => tx(lang, ar, en);
  const sheetFont = isEn
    ? "'Plus Jakarta Sans','IBM Plex Sans Arabic',Arial,sans-serif"
    : "'IBM Plex Sans Arabic',Arial,sans-serif";
  const textAlign = isEn ? 'left' : 'right';
  const numAlign = isEn ? 'right' : 'left';

  const localizedMonthLabel = localizeExportText(ctx.monthLabel, lang);
  const localizedPrevMonthLabel = localizeExportText(ctx.prevMonthLabel, lang);
  const localizedBranchScope = localizeExportText(ctx.branchScopeLabel, lang);

  const logoPrimarySrc = `${window.location.origin}/logo.png`;
  const issuedAt = formatRiyadhDateTime(new Date(), lang);
  const refCode = `CLOSE-${ctx.monthKey}`;
  const overallAchievement =
    ctx.totals.targetHalalas > 0
      ? ((ctx.totals.totalSalesHalalas / ctx.totals.targetHalalas) * 100).toFixed(1)
      : null;
  const salesGrowth = formatGrowthBadgeText(
    ctx.totals.totalSalesHalalas,
    ctx.prevTotals.totalSalesHalalas,
    lang,
  );

  const branchRowsHtml = ctx.rows
    .map((row) => {
      const achPct =
        row.targetHalalas > 0 ? ((row.totalSalesHalalas / row.targetHalalas) * 100).toFixed(1) : null;
      const achColor =
        achPct === null
          ? '#6E6A63'
          : Number(achPct) >= 100
            ? '#15803D'
            : Number(achPct) >= 75
              ? '#8F7748'
              : '#B91C1C';
      const closingColor =
        row.closingCarryoverHalalas > 0
          ? '#8F7748'
          : row.closingCarryoverHalalas < 0
            ? '#B91C1C'
            : '#15803D';

      return `
      <tr style="border-bottom:1px solid #E6E3DC;">
        <td style="padding:8px 6px;font-weight:700;color:#161513;text-align:${textAlign};">${escapeHtml(row.branchName)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;text-align:center;color:#6E6A63;">${row.reportCount}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#6E6A63;">${formatSAR(row.openingCarryoverHalalas / 100, false, lang)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(row.cashHalalas / 100, false, lang)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(row.cardHalalas / 100, false, lang)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};font-weight:700;color:#111111;">${formatSAR(row.totalSalesHalalas / 100, false, lang)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#6E6A63;">${row.targetHalalas > 0 ? formatSAR(row.targetHalalas / 100, false, lang) : '—'}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};font-weight:700;color:${achColor};">${achPct !== null ? `${achPct}%` : '—'}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#B45309;">${formatSAR(row.expensesHalalas / 100, false, lang)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(row.depositHalalas / 100, false, lang)}</td>
        <td style="padding:8px 6px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};font-weight:700;color:${closingColor};">${formatSAR(row.closingCarryoverHalalas / 100, false, lang)}</td>
      </tr>
    `;
    })
    .join('');

  const momItems = [
    { label: b('إجمالي المبيعات', 'Total Sales'), curr: ctx.totals.totalSalesHalalas, prev: ctx.prevTotals.totalSalesHalalas },
    { label: b('مبيعات الكاش', 'Cash Sales'), curr: ctx.totals.cashHalalas, prev: ctx.prevTotals.cashHalalas },
    { label: b('مبيعات الشبكة', 'Card Sales'), curr: ctx.totals.cardHalalas, prev: ctx.prevTotals.cardHalalas },
    { label: b('المصروفات التشغيلية', 'Operating Expenses'), curr: ctx.totals.expensesHalalas, prev: ctx.prevTotals.expensesHalalas },
    { label: b('الإيداعات البنكية', 'Bank Deposits'), curr: ctx.totals.depositHalalas, prev: ctx.prevTotals.depositHalalas },
  ];

  const momRowsHtml = momItems
    .map((item) => {
      const diff = item.curr - item.prev;
      const growth = formatGrowthBadgeText(item.curr, item.prev, lang);
      return `
      <tr style="border-bottom:1px solid #E6E3DC;">
        <td style="padding:7px 8px;font-weight:600;color:#161513;text-align:${textAlign};">${item.label}</td>
        <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};font-weight:700;color:#111111;">${formatSAR(item.curr / 100, true, lang)}</td>
        <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#6E6A63;">${formatSAR(item.prev / 100, true, lang)}</td>
        <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:${diff >= 0 ? '#15803D' : '#B91C1C'};">${diff >= 0 ? '+' : ''}${formatSAR(diff / 100, true, lang)}</td>
        <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};font-weight:700;color:${growth.color};">${growth.text}</td>
      </tr>
    `;
    })
    .join('');

  const overlay = document.createElement('div');
  overlay.id = 'erizq-print-overlay';
  overlay.dir = dir;
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:9999;background:rgba(17,17,17,0.68);backdrop-filter:blur(3px);overflow-y:auto;padding:16px;';

  overlay.innerHTML = `
    <div class="no-print" style="max-width:1040px;margin:0 auto 12px auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;background:#111111;color:#EAE6DF;padding:12px 18px;border-radius:14px;border:1px solid rgba(198,182,151,0.3);">
      <div>
        <div style="font-size:13px;font-weight:700;">${b('تقرير الإغلاق المالي الشهري (للمحاسب)', 'Monthly Financial Closing Report (Accountant)')} · ${escapeHtml(localizedMonthLabel)}</div>
        <div id="erizq-print-status" style="font-size:11px;color:#C6B697;margin-top:2px;">${b('جاهز للتحميل كملف PDF رسمي أو الطباعة المباشرة', 'Ready to download as official PDF or print directly')}</div>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
        ${renderPrintLangSwitcherHtml(lang)}
        <button id="erizq-print-now-btn" type="button" style="cursor:pointer;background:#C6B697;color:#111111;border:none;border-radius:10px;padding:8px 18px;font-family:inherit;font-size:12px;font-weight:700;">
          ${b('حفظ كملف PDF', 'Save as PDF')}
        </button>
        <button id="erizq-native-print-btn" type="button" style="cursor:pointer;background:rgba(255,255,255,0.08);color:#EAE6DF;border:1px solid rgba(198,182,151,0.35);border-radius:10px;padding:8px 14px;font-family:inherit;font-size:12px;font-weight:600;">
          ${b('طباعة مباشرة', 'Direct Print')}
        </button>
        <button id="erizq-print-close-btn" type="button" style="cursor:pointer;background:transparent;color:#EAE6DF;border:1px solid rgba(255,255,255,0.22);border-radius:10px;padding:8px 14px;font-family:inherit;font-size:12px;font-weight:600;">
          ${b('إغلاق', 'Close')}
        </button>
      </div>
    </div>

    <div id="erizq-print-sheet" style="max-width:1040px;margin:0 auto;background:#ffffff;color:#161513;border-radius:16px;padding:26px;box-shadow:0 20px 50px rgba(0,0,0,0.25);font-family:${sheetFont};font-size:11px;">
      <!-- Official Closing Header -->
      <div style="background:#111111;color:#EAE6DF;padding:20px 24px;border-radius:12px;border-bottom:4px solid #C6B697;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;margin-bottom:20px;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
        <div style="display:flex;align-items:center;gap:14px;">
          <div style="background:#111111;border:1px solid rgba(198,182,151,0.35);border-radius:10px;padding:6px 10px;display:flex;align-items:center;justify-content:center;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
            <img
              id="erizq-print-logo"
              src="${logoPrimarySrc}"
              alt="EMAD RIZQ"
              referrerpolicy="no-referrer"
              style="height:54px;width:auto;display:block;object-fit:contain;"
            />
          </div>
          <div>
            <div style="font-size:19px;font-weight:700;letter-spacing:0.03em;color:#EAE6DF;">EMAD RIZQ · عماد رزق</div>
            <div style="font-size:13px;color:#C6B697;margin-top:3px;font-weight:700;">${b('تقرير الإغلاق المالي الشهري', 'Monthly Financial Closing Report')} — ${escapeHtml(localizedMonthLabel)}</div>
          </div>
        </div>
        <div style="text-align:${numAlign};font-size:11px;color:#EAE6DF;line-height:1.85;">
          <div><strong>${b('رقم المرجع:', 'Reference:')}</strong> <span style="font-family:'IBM Plex Mono',monospace;">${escapeHtml(refCode)}</span></div>
          <div><strong>${b('النطاق:', 'Scope:')}</strong> ${escapeHtml(localizedBranchScope)}</div>
          <div><strong>${b('تاريخ الإصدار:', 'Issued:')}</strong> ${escapeHtml(issuedAt)}</div>
        </div>
      </div>

      <!-- Executive Summary Strip -->
      <div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin-bottom:20px;">
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${b('إجمالي المبيعات', 'Total Sales')}</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#111111;">${formatSAR(ctx.totals.totalSalesHalalas / 100, true, lang)}</div>
          <div style="font-size:9.5px;color:${salesGrowth.color};margin-top:3px;font-weight:600;">${salesGrowth.text} ${b('عن', 'vs')} ${escapeHtml(localizedPrevMonthLabel)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${b('إجمالي الكاش', 'Total Cash')}</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#161513;">${formatSAR(ctx.totals.cashHalalas / 100, true, lang)}</div>
          <div style="font-size:9.5px;color:#6E6A63;margin-top:3px;">${ctx.totals.totalSalesHalalas > 0 ? Math.round((ctx.totals.cashHalalas / ctx.totals.totalSalesHalalas) * 100) : 0}% ${b('من المبيعات', 'of sales')}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${b('إجمالي الشبكة', 'Total Card')}</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#161513;">${formatSAR(ctx.totals.cardHalalas / 100, true, lang)}</div>
          <div style="font-size:9.5px;color:#6E6A63;margin-top:3px;">${ctx.totals.totalSalesHalalas > 0 ? Math.round((ctx.totals.cardHalalas / ctx.totals.totalSalesHalalas) * 100) : 0}% ${b('من المبيعات', 'of sales')}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${b('إجمالي المصروفات', 'Total Expenses')}</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#B45309;">${formatSAR(ctx.totals.expensesHalalas / 100, true, lang)}</div>
          <div style="font-size:9.5px;color:#6E6A63;margin-top:3px;">${b('الصافي:', 'Net:')} ${formatSAR(ctx.totals.netSalesHalalas / 100, false, lang)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${b('إجمالي الإيداعات', 'Total Deposits')}</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#161513;">${formatSAR(ctx.totals.depositHalalas / 100, true, lang)}</div>
          <div style="font-size:9.5px;color:#6E6A63;margin-top:3px;">${overallAchievement !== null ? `${b('إنجاز الهدف:', 'Target:')} ${overallAchievement}%` : `${ctx.totals.reportCount} ${b('تقرير', 'reports')}`}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#FAF7F0;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${b('المرحّل للشهر التالي', 'Closing Carryover')}</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:${ctx.totals.closingCarryoverHalalas > 0 ? '#8F7748' : ctx.totals.closingCarryoverHalalas < 0 ? '#B91C1C' : '#15803D'};">${formatSAR(ctx.totals.closingCarryoverHalalas / 100, true, lang)}</div>
          <div style="font-size:9.5px;color:#6E6A63;margin-top:3px;">${ctx.totals.closingCarryoverHalalas === 0 ? b('كامل الرصيد مودع', 'Fully deposited') : b('رصيد ختامي مرحّل', 'Closing balance carried')}</div>
        </div>
      </div>

      <!-- Branch Closing Table -->
      <div style="margin-bottom:20px;">
        <div style="font-size:12px;font-weight:700;color:#111111;margin-bottom:8px;">${b('أولاً: ملخص الإغلاق المالي وحركة الصندوق حسب الفرع', '1. Financial Closing & Cash Register Summary by Branch')}</div>
        <table style="width:100%;border-collapse:collapse;font-size:10px;">
          <thead>
            <tr style="background:#262421;color:#ffffff;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <th style="padding:8px 6px;text-align:${textAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('الفرع', 'Branch')}</th>
              <th style="padding:8px 5px;text-align:center;border-bottom:2px solid #C6B697;font-weight:600;">${b('الأيام', 'Days')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('افتتاحي', 'Opening')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('الكاش', 'Cash')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('الشبكة', 'Card')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('المبيعات', 'Sales')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('الهدف', 'Target')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('الإنجاز', 'Ach.')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('المصروف', 'Expenses')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('الإيداع', 'Deposit')}</th>
              <th style="padding:8px 6px;text-align:${numAlign};border-bottom:2px solid #C6B697;font-weight:600;">${b('مرحّل للتالي', 'Closing')}</th>
            </tr>
          </thead>
          <tbody>
            ${branchRowsHtml || `<tr><td colspan="11" style="text-align:center;padding:24px;color:#6E6A63;">${b('لا توجد بيانات فروع لهذا الشهر', 'No branch data for this month')}</td></tr>`}
          </tbody>
          <tfoot>
            <tr style="background:#EFECE6;font-weight:700;color:#111111;border-top:2px solid #111111;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <td style="padding:9px 6px;text-align:${textAlign};">${b('الإجمالي العام', 'Grand Total')}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;text-align:center;">${ctx.totals.reportCount}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(ctx.totals.openingCarryoverHalalas / 100, false, lang)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(ctx.totals.cashHalalas / 100, false, lang)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(ctx.totals.cardHalalas / 100, false, lang)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(ctx.totals.totalSalesHalalas / 100, false, lang)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${ctx.totals.targetHalalas > 0 ? formatSAR(ctx.totals.targetHalalas / 100, false, lang) : '—'}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#8F7748;">${overallAchievement !== null ? `${overallAchievement}%` : '—'}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#B45309;">${formatSAR(ctx.totals.expensesHalalas / 100, false, lang)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(ctx.totals.depositHalalas / 100, false, lang)}</td>
              <td style="padding:9px 6px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:${ctx.totals.closingCarryoverHalalas > 0 ? '#8F7748' : ctx.totals.closingCarryoverHalalas < 0 ? '#B91C1C' : '#15803D'};">${formatSAR(ctx.totals.closingCarryoverHalalas / 100, false, lang)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <!-- Month-over-Month Comparison Table -->
      <div style="margin-bottom:24px;">
        <div style="font-size:12px;font-weight:700;color:#111111;margin-bottom:8px;">${b(`ثانياً: مقارنة الأداء مع الشهر السابق (${escapeHtml(localizedMonthLabel)} مقابل ${escapeHtml(localizedPrevMonthLabel)})`, `2. Month-over-Month Comparison (${escapeHtml(localizedMonthLabel)} vs ${escapeHtml(localizedPrevMonthLabel)})`)}</div>
        <table style="width:100%;border-collapse:collapse;font-size:10.5px;">
          <thead>
            <tr style="background:#F6F5F2;color:#6E6A63;border-top:1px solid #E6E3DC;border-bottom:1px solid #E6E3DC;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <th style="padding:7px 8px;text-align:${textAlign};font-weight:600;">${b('البند المالي', 'Financial Item')}</th>
              <th style="padding:7px 8px;text-align:${numAlign};font-weight:600;">${escapeHtml(localizedMonthLabel)}</th>
              <th style="padding:7px 8px;text-align:${numAlign};font-weight:600;">${escapeHtml(localizedPrevMonthLabel)}</th>
              <th style="padding:7px 8px;text-align:${numAlign};font-weight:600;">${b('الفرق (ر.س)', 'Variance (SAR)')}</th>
              <th style="padding:7px 8px;text-align:${numAlign};font-weight:600;">${b('نسبة التغير', 'Change %')}</th>
            </tr>
          </thead>
          <tbody>
            ${momRowsHtml}
          </tbody>
        </table>
      </div>

      <!-- Accounting Sign-Off Boxes -->
      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-top:24px;padding-top:16px;border-top:1px dashed #DFD8CA;">
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:12px 14px;min-height:74px;">
          <div style="font-size:10px;font-weight:700;color:#6E6A63;">${b('إعداد النظام المالي', 'Prepared By System')}</div>
          <div style="font-size:11px;font-weight:600;color:#161513;margin-top:6px;">${b('EMAD RIZQ · الإغلاق الآلي', 'EMAD RIZQ · Auto Closing')}</div>
          <div style="font-size:9.5px;color:#6E6A63;margin-top:12px;">${b('التاريخ:', 'Date:')} ${escapeHtml(getRiyadhTodayIso())}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:12px 14px;min-height:74px;">
          <div style="font-size:10px;font-weight:700;color:#6E6A63;">${b('مراجعة المحاسب', 'Accountant Review')}</div>
          <div style="font-size:10px;color:#A8A298;margin-top:26px;">${b('الاسم / التوقيع: ______________________', 'Name / Signature: ___________________')}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:12px 14px;min-height:74px;">
          <div style="font-size:10px;font-weight:700;color:#6E6A63;">${b('اعتماد الإدارة العامة — عماد رزق', 'Executive Approval — EMAD RIZQ')}</div>
          <div style="font-size:10px;color:#A8A298;margin-top:26px;">${b('الاعتماد / الختم: ______________________', 'Approval / Stamp: ___________________')}</div>
        </div>
      </div>

      <!-- Footer -->
      <div style="margin-top:18px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;font-size:10px;color:#6E6A63;border-top:1px solid #E6E3DC;padding-top:10px;">
        <div>${b('EMAD RIZQ (عماد رزق) — تقرير الإغلاق المالي الشهري الرسمي', 'EMAD RIZQ — Official Monthly Financial Closing Report')}</div>
        <div>${b('العملة: الريال السعودي (SAR) · المرجع:', 'Currency: Saudi Riyal (SAR) · Ref:')} ${escapeHtml(refCode)}</div>
      </div>
    </div>
  `;

  document.body.classList.add('erizq-printing');
  document.body.appendChild(overlay);

  const logoImg = overlay.querySelector<HTMLImageElement>('#erizq-print-logo');
  if (logoImg) {
    logoImg.onerror = () => {
      if (logoImg.src !== FALLBACK_CDN_LOGO) {
        logoImg.src = FALLBACK_CDN_LOGO;
      }
    };
  }

  void getInlineLogoDataUrl().then((dataUrl) => {
    if (logoImg && dataUrl.startsWith('data:image/')) {
      logoImg.src = dataUrl;
    }
  });

  const closeOverlay = () => {
    window.removeEventListener('keydown', onKeyDown);
    removeExistingPrintOverlay();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeOverlay();
  };
  window.addEventListener('keydown', onKeyDown);

  const printNowBtn = overlay.querySelector<HTMLButtonElement>('#erizq-print-now-btn');
  const nativePrintBtn = overlay.querySelector<HTMLButtonElement>('#erizq-native-print-btn');
  const closeBtn = overlay.querySelector<HTMLButtonElement>('#erizq-print-close-btn');
  const statusEl = overlay.querySelector<HTMLDivElement>('#erizq-print-status');
  const sheetEl = overlay.querySelector<HTMLDivElement>('#erizq-print-sheet');

  let generating = false;

  const generateAndDownloadPdf = async (statusSuffix?: string) => {
    if (generating || !sheetEl) return;
    generating = true;
    const originalLabel = printNowBtn?.textContent || b('حفظ كملف PDF', 'Save as PDF');
    if (printNowBtn) {
      printNowBtn.disabled = true;
      printNowBtn.style.opacity = '0.7';
      printNowBtn.textContent = b('جاري تجهيز PDF...', 'Generating PDF...');
    }
    if (statusEl) {
      statusEl.textContent = b(
        'جاري إنشاء تقرير الإغلاق الشهري بدقة عالية...',
        'Generating high-resolution monthly closing PDF...',
      );
    }

    let offscreenHost: HTMLDivElement | null = null;
    try {
      const logoDataUrl = await getInlineLogoDataUrl();
      if (logoImg && logoDataUrl.startsWith('data:image/')) {
        logoImg.src = logoDataUrl;
      }
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }

      offscreenHost = document.createElement('div');
      offscreenHost.dir = dir;
      offscreenHost.style.cssText =
        'position:fixed;left:0;top:0;width:1040px;opacity:0;background:#ffffff;z-index:-1;pointer-events:none;overflow:visible;';
      const clonedSheet = sheetEl.cloneNode(true) as HTMLDivElement;
      clonedSheet.style.maxWidth = '1040px';
      clonedSheet.style.width = '1040px';
      clonedSheet.style.margin = '0';
      clonedSheet.style.boxShadow = 'none';
      clonedSheet.style.borderRadius = '0';
      const clonedLogo = clonedSheet.querySelector<HTMLImageElement>('#erizq-print-logo');
      if (clonedLogo && logoDataUrl.startsWith('data:image/')) {
        clonedLogo.src = logoDataUrl;
      }
      offscreenHost.appendChild(clonedSheet);
      document.body.appendChild(offscreenHost);

      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

      const renderedCanvas = await toCanvas(clonedSheet, {
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        cacheBust: false,
        skipFonts: true,
      });

      saveCanvasAsPdf(renderedCanvas, `ERIZQ-Monthly-Closing-${ctx.monthKey}-${lang.toUpperCase()}.pdf`);

      if (statusEl) {
        statusEl.textContent =
          statusSuffix ||
          b(
            'تم تحميل تقرير الإغلاق الشهري (PDF) بنجاح — جاهز للطباعة أو الإرسال للمحاسب.',
            'Monthly closing PDF downloaded — ready to print or share with your accountant.',
          );
      }
    } catch {
      if (statusEl) {
        statusEl.textContent = b(
          'تعذر إنشاء ملف PDF، جرب زر «طباعة مباشرة».',
          'Unable to generate PDF; try "Direct Print".',
        );
      }
    } finally {
      if (offscreenHost) offscreenHost.remove();
      generating = false;
      if (printNowBtn) {
        printNowBtn.disabled = false;
        printNowBtn.style.opacity = '1';
        printNowBtn.textContent = originalLabel;
      }
    }
  };

  const tryNativePrintOrDownload = () => {
    let beforePrintFired = false;
    const onBeforePrint = () => {
      beforePrintFired = true;
    };
    window.addEventListener('beforeprint', onBeforePrint, { once: true });
    const start = performance.now();
    try {
      window.focus();
      window.print();
    } catch {
      // Blocked by sandbox
    }
    const elapsed = performance.now() - start;
    setTimeout(() => {
      window.removeEventListener('beforeprint', onBeforePrint);
      if (!beforePrintFired && elapsed < 25) {
        void generateAndDownloadPdf(
          b(
            'المتصفح قيّد نافذة الطباعة — تم تحميل تقرير الإغلاق الشهري كملف PDF تلقائياً.',
            'Browser print dialog is restricted — monthly closing PDF downloaded automatically.',
          ),
        );
      }
    }, 150);
  };

  const langArBtn = overlay.querySelector<HTMLButtonElement>('#erizq-print-lang-ar');
  const langEnBtn = overlay.querySelector<HTMLButtonElement>('#erizq-print-lang-en');
  langArBtn?.addEventListener('click', () => {
    if (lang !== 'ar') {
      window.removeEventListener('keydown', onKeyDown);
      printMonthlyClosingPdf(ctx, 'ar');
    }
  });
  langEnBtn?.addEventListener('click', () => {
    if (lang !== 'en') {
      window.removeEventListener('keydown', onKeyDown);
      printMonthlyClosingPdf(ctx, 'en');
    }
  });

  printNowBtn?.addEventListener('click', () => {
    void generateAndDownloadPdf();
  });
  nativePrintBtn?.addEventListener('click', tryNativePrintOrDownload);
  closeBtn?.addEventListener('click', closeOverlay);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeOverlay();
  });
}

export interface VatBranchSummaryRow {
  branchId: string;
  branchName: string;
  reportCount: number;
  grossSalesHalalas: number;
  cashSalesHalalas: number;
  cardSalesHalalas: number;
  taxableBaseHalalas: number;
  outputVatHalalas: number;
  expensesHalalas: number;
  estimatedInputVatHalalas: number;
  netVatHalalas: number;
}

export interface VatMonthBreakdownRow {
  monthKey: string;
  monthLabel: string;
  reportCount: number;
  grossSalesHalalas: number;
  taxableBaseHalalas: number;
  outputVatHalalas: number;
  expensesHalalas: number;
  estimatedInputVatHalalas: number;
}

export interface VatReportExportContext {
  periodKey: string; // e.g. 2026-Q4 or 2026-12
  periodLabel: string; // e.g. الربع الرابع 2026
  periodTypeLabel: string; // شهري | ربع سنوي
  dateRangeLabel: string;
  branchScopeLabel: string;
  vatRatePercent: number;
  vatInclusive: boolean;
  includeExpensesEstimate: boolean;
  taxNumber: string;
  branchRows: VatBranchSummaryRow[];
  monthRows: VatMonthBreakdownRow[];
  totals: {
    reportCount: number;
    grossSalesHalalas: number;
    cashSalesHalalas: number;
    cardSalesHalalas: number;
    taxableBaseHalalas: number;
    outputVatHalalas: number;
    cashVatHalalas: number;
    cardVatHalalas: number;
    expensesHalalas: number;
    estimatedInputVatHalalas: number;
    netVatHalalas: number;
  };
}

export async function exportVatReportCsv(
  ctx: VatReportExportContext,
  forcedLang?: AppLanguage,
): Promise<boolean> {
  const lang =
    forcedLang ??
    (await chooseExportLanguage({
      ar: 'تصدير تقرير ضريبة القيمة المضافة (CSV)',
      en: 'Export VAT Report (CSV)',
    }));
  if (!lang) return false;

  const b = (ar: string, en: string) => tx(lang, ar, en);

  const headers = [
    b('الفرع', 'Branch'),
    b('عدد التقارير', 'Reports'),
    ctx.vatInclusive
      ? b('إجمالي المبيعات (شامل الضريبة)', 'Gross Sales (VAT Inclusive)')
      : b('إجمالي المبيعات (بعد إضافة الضريبة)', 'Gross Sales (After VAT)'),
    b('المبيعات الخاضعة للضريبة (قبل الضريبة)', 'Taxable Sales Base (Excl. VAT)'),
    b(`ضريبة المخرجات (${ctx.vatRatePercent}%)`, `Output VAT (${ctx.vatRatePercent}%)`),
    b('مبيعات الكاش', 'Cash Sales'),
    b('مبيعات الشبكة', 'Card Sales'),
    ...(ctx.includeExpensesEstimate
      ? [
          b('المصروفات التشغيلية', 'Operating Expenses'),
          b(
            `ضريبة المدخلات التقديرية (${ctx.vatRatePercent}%)`,
            `Estimated Input VAT (${ctx.vatRatePercent}%)`,
          ),
          b('صافي الضريبة التقديري', 'Estimated Net VAT'),
        ]
      : []),
  ];

  const rows = ctx.branchRows.map((row) => [
    row.branchName,
    row.reportCount,
    (row.grossSalesHalalas / 100).toFixed(2),
    (row.taxableBaseHalalas / 100).toFixed(2),
    (row.outputVatHalalas / 100).toFixed(2),
    (row.cashSalesHalalas / 100).toFixed(2),
    (row.cardSalesHalalas / 100).toFixed(2),
    ...(ctx.includeExpensesEstimate
      ? [
          (row.expensesHalalas / 100).toFixed(2),
          (row.estimatedInputVatHalalas / 100).toFixed(2),
          (row.netVatHalalas / 100).toFixed(2),
        ]
      : []),
  ]);

  rows.push([
    b('الإجمالي الكلي', 'Grand Total'),
    ctx.totals.reportCount,
    (ctx.totals.grossSalesHalalas / 100).toFixed(2),
    (ctx.totals.taxableBaseHalalas / 100).toFixed(2),
    (ctx.totals.outputVatHalalas / 100).toFixed(2),
    (ctx.totals.cashSalesHalalas / 100).toFixed(2),
    (ctx.totals.cardSalesHalalas / 100).toFixed(2),
    ...(ctx.includeExpensesEstimate
      ? [
          (ctx.totals.expensesHalalas / 100).toFixed(2),
          (ctx.totals.estimatedInputVatHalalas / 100).toFixed(2),
          (ctx.totals.netVatHalalas / 100).toFixed(2),
        ]
      : []),
  ]);

  const content =
    '\uFEFF' + [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `ERIZQ-VAT-${ctx.periodKey}-${lang.toUpperCase()}.csv`);
  return true;
}

/**
 * Renders an official branded Saudi VAT 15% Monthly / Quarterly Declaration Summary PDF
 * with EMAD RIZQ identity, optional 15-digit Tax Number, per-branch & per-month VAT tables,
 * and executive accountant sign-off blocks.
 */
export function printVatReportPdf(
  ctx: VatReportExportContext,
  forcedLang?: AppLanguage,
): void {
  if (!forcedLang) {
    void chooseExportLanguage({
      ar: 'تقرير ضريبة القيمة المضافة (PDF)',
      en: 'VAT Report (PDF)',
    }).then((chosen) => {
      if (chosen) printVatReportPdf(ctx, chosen);
    });
    return;
  }

  removeExistingPrintOverlay();

  const lang = forcedLang;
  const isEn = lang === 'en';
  const dir = isEn ? 'ltr' : 'rtl';
  const b = (ar: string, en: string) => tx(lang, ar, en);
  const sheetFont = isEn
    ? "'Plus Jakarta Sans','IBM Plex Sans Arabic',Arial,sans-serif"
    : "'IBM Plex Sans Arabic',Arial,sans-serif";
  const textAlign = isEn ? 'left' : 'right';
  const numAlign = isEn ? 'right' : 'left';

  const localizedPeriodLabel = localizeExportText(ctx.periodLabel, lang);
  const localizedPeriodType = localizeExportText(ctx.periodTypeLabel, lang);
  const localizedDateRange = localizeExportText(ctx.dateRangeLabel, lang);
  const localizedBranchScope = localizeExportText(ctx.branchScopeLabel, lang);

  const logoPrimarySrc = `${window.location.origin}/logo.png`;
  const issuedAt = formatRiyadhDateTime(new Date(), lang);
  const refCode = `VAT-${ctx.periodKey}`;
  const basisLabel = ctx.vatInclusive
    ? b(
        `المبيعات المسجلة شاملة لضريبة القيمة المضافة (${ctx.vatRatePercent}%)`,
        `Recorded sales are inclusive of ${ctx.vatRatePercent}% VAT`,
      )
    : b(
        `ضريبة القيمة المضافة (${ctx.vatRatePercent}%) مضافة على صافي المبيعات المسجلة`,
        `${ctx.vatRatePercent}% VAT added on top of recorded sales`,
      );

  const branchRowsHtml = ctx.branchRows
    .map((row) => {
      const sharePct =
        ctx.totals.outputVatHalalas > 0
          ? ((row.outputVatHalalas / ctx.totals.outputVatHalalas) * 100).toFixed(1)
          : '0.0';
      return `
      <tr style="border-bottom:1px solid #E6E3DC;">
        <td style="padding:8px 6px;font-weight:700;color:#161513;text-align:${textAlign};">${escapeHtml(row.branchName)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;text-align:center;color:#6E6A63;">${row.reportCount}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(row.grossSalesHalalas / 100, false, lang)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(row.taxableBaseHalalas / 100, false, lang)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};font-weight:700;color:#8F7748;">${formatSAR(row.outputVatHalalas / 100, false, lang)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#6E6A63;">${formatSAR(row.cashSalesHalalas / 100, false, lang)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#6E6A63;">${formatSAR(row.cardSalesHalalas / 100, false, lang)}</td>
        ${
          ctx.includeExpensesEstimate
            ? `
          <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#15803D;">${formatSAR(row.estimatedInputVatHalalas / 100, false, lang)}</td>
          <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};font-weight:700;color:#111111;">${formatSAR(row.netVatHalalas / 100, false, lang)}</td>
        `
            : `<td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#6E6A63;">${sharePct}%</td>`
        }
      </tr>
    `;
    })
    .join('');

  const monthRowsHtml =
    ctx.monthRows.length > 1
      ? `
      <div style="margin-bottom:18px;">
        <div style="font-size:12px;font-weight:700;color:#111111;margin-bottom:8px;">${b('التوزيع الشهري داخل الفترة الربع سنوية', 'Monthly Breakdown Within the Quarter')}</div>
        <table style="width:100%;border-collapse:collapse;font-size:10px;">
          <thead>
            <tr style="background:#F6F5F2;color:#161513;border-bottom:1px solid #DFD8CA;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <th style="padding:7px 8px;text-align:${textAlign};font-weight:700;">${b('الشهر', 'Month')}</th>
              <th style="padding:7px 8px;text-align:center;font-weight:700;">${b('التقارير', 'Reports')}</th>
              <th style="padding:7px 8px;text-align:${numAlign};font-weight:700;">${b('إجمالي المبيعات (شامل)', 'Gross Sales (Incl. VAT)')}</th>
              <th style="padding:7px 8px;text-align:${numAlign};font-weight:700;">${b('الوعاء الخاضع (قبل الضريبة)', 'Taxable Base (Excl. VAT)')}</th>
              <th style="padding:7px 8px;text-align:${numAlign};font-weight:700;">${b(`ضريبة القيمة المضافة (${ctx.vatRatePercent}%)`, `VAT (${ctx.vatRatePercent}%)`)}</th>
            </tr>
          </thead>
          <tbody>
            ${ctx.monthRows
              .map(
                (m) => `
              <tr style="border-bottom:1px solid #E6E3DC;">
                <td style="padding:7px 8px;font-weight:600;color:#161513;text-align:${textAlign};">${escapeHtml(localizeExportText(m.monthLabel, lang))}</td>
                <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;text-align:center;color:#6E6A63;">${m.reportCount}</td>
                <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(m.grossSalesHalalas / 100, true, lang)}</td>
                <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(m.taxableBaseHalalas / 100, true, lang)}</td>
                <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};font-weight:700;color:#8F7748;">${formatSAR(m.outputVatHalalas / 100, true, lang)}</td>
              </tr>
            `,
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `
      : '';

  const overlay = document.createElement('div');
  overlay.id = 'erizq-print-overlay';
  overlay.dir = dir;
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:9999;background:rgba(17,17,17,0.68);backdrop-filter:blur(3px);overflow-y:auto;padding:16px;';

  overlay.innerHTML = `
    <div class="no-print" style="max-width:1040px;margin:0 auto 12px auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;background:#111111;color:#EAE6DF;padding:12px 18px;border-radius:14px;border:1px solid rgba(198,182,151,0.3);">
      <div>
        <div style="font-size:13px;font-weight:700;">${b(`تقرير ضريبة القيمة المضافة (${ctx.vatRatePercent}%)`, `VAT Report (${ctx.vatRatePercent}%)`)} · ${escapeHtml(localizedPeriodLabel)}</div>
        <div id="erizq-print-status" style="font-size:11px;color:#C6B697;margin-top:2px;">${b('ملخص جاهز للمحاسب وللإقرار الضريبي — متاح للحفظ كملف PDF أو الطباعة', 'Tax-ready summary for your accountant — available as PDF or direct print')}</div>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
        ${renderPrintLangSwitcherHtml(lang)}
        <button id="erizq-print-now-btn" type="button" style="cursor:pointer;background:#C6B697;color:#111111;border:none;border-radius:10px;padding:8px 18px;font-family:inherit;font-size:12px;font-weight:700;">
          ${b('حفظ كملف PDF', 'Save as PDF')}
        </button>
        <button id="erizq-native-print-btn" type="button" style="cursor:pointer;background:rgba(255,255,255,0.08);color:#EAE6DF;border:1px solid rgba(198,182,151,0.35);border-radius:10px;padding:8px 14px;font-family:inherit;font-size:12px;font-weight:600;">
          ${b('طباعة مباشرة', 'Direct Print')}
        </button>
        <button id="erizq-print-close-btn" type="button" style="cursor:pointer;background:transparent;color:#EAE6DF;border:1px solid rgba(255,255,255,0.22);border-radius:10px;padding:8px 14px;font-family:inherit;font-size:12px;font-weight:600;">
          ${b('إغلاق', 'Close')}
        </button>
      </div>
    </div>

    <div id="erizq-print-sheet" style="max-width:1040px;margin:0 auto;background:#ffffff;color:#161513;border-radius:16px;padding:26px;box-shadow:0 20px 50px rgba(0,0,0,0.25);font-family:${sheetFont};font-size:11px;">
      <!-- Official VAT Header -->
      <div style="background:#111111;color:#EAE6DF;padding:20px 24px;border-radius:12px;border-bottom:4px solid #C6B697;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;margin-bottom:18px;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
        <div style="display:flex;align-items:center;gap:14px;">
          <div style="background:#111111;border:1px solid rgba(198,182,151,0.35);border-radius:10px;padding:6px 10px;display:flex;align-items:center;justify-content:center;">
            <img id="erizq-print-logo" src="${logoPrimarySrc}" alt="EMAD RIZQ" referrerpolicy="no-referrer" style="height:54px;width:auto;display:block;object-fit:contain;" />
          </div>
          <div>
            <div style="font-size:18px;font-weight:700;color:#EAE6DF;">EMAD RIZQ · عماد رزق</div>
            <div style="font-size:13px;color:#C6B697;margin-top:3px;font-weight:700;">${b(`ملخص إقرار ضريبة القيمة المضافة (VAT ${ctx.vatRatePercent}%)`, `VAT Declaration Summary (VAT ${ctx.vatRatePercent}%)`)} — ${escapeHtml(localizedPeriodType)}</div>
            <div style="font-size:10px;color:#A8A298;margin-top:2px;">${escapeHtml(basisLabel)}</div>
          </div>
        </div>
        <div style="text-align:${numAlign};font-size:11px;color:#EAE6DF;line-height:1.8;">
          <div><strong>${b('الفترة الضريبية:', 'Tax Period:')}</strong> ${escapeHtml(localizedPeriodLabel)}</div>
          <div><strong>${b('النطاق:', 'Scope:')}</strong> ${escapeHtml(localizedBranchScope)}</div>
          ${ctx.taxNumber ? `<div><strong>${b('الرقم الضريبي:', 'VAT Number:')}</strong> <span style="font-family:'IBM Plex Mono',monospace;direction:ltr;display:inline-block;">${escapeHtml(ctx.taxNumber)}</span></div>` : ''}
          <div><strong>${b('المرجع:', 'Ref:')}</strong> <span style="font-family:'IBM Plex Mono',monospace;">${escapeHtml(refCode)}</span> · ${escapeHtml(issuedAt)}</div>
        </div>
      </div>

      <!-- Executive VAT KPI Summary -->
      <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:18px;">
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:12px 14px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${b('إجمالي المبيعات (شامل الضريبة)', 'Gross Sales (VAT Incl.)')}</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:14px;font-weight:700;color:#111111;">${formatSAR(ctx.totals.grossSalesHalalas / 100, true, lang)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:12px 14px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${b('المبيعات الخاضعة للضريبة (الوعاء)', 'Taxable Sales Base')}</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:14px;font-weight:700;color:#161513;">${formatSAR(ctx.totals.taxableBaseHalalas / 100, true, lang)}</div>
        </div>
        <div style="border:1px solid #C6B697;border-radius:10px;padding:12px 14px;background:#FAF7F0;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#8F7748;font-weight:700;margin-bottom:4px;">${b(`ضريبة المخرجات المستحقة (${ctx.vatRatePercent}%)`, `Output VAT Payable (${ctx.vatRatePercent}%)`)}</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:14px;font-weight:700;color:#8F7748;">${formatSAR(ctx.totals.outputVatHalalas / 100, true, lang)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:12px 14px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${ctx.includeExpensesEstimate ? b('صافي الضريبة التقديري', 'Estimated Net VAT') : b('توزيع ضريبة الكاش / الشبكة', 'Cash / Card VAT Split')}</div>
          ${
            ctx.includeExpensesEstimate
              ? `<div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:14px;font-weight:700;color:#111111;">${formatSAR(ctx.totals.netVatHalalas / 100, true, lang)}</div>`
              : `<div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:11px;font-weight:600;color:#161513;">${b('كاش:', 'Cash:')} ${formatSAR(ctx.totals.cashVatHalalas / 100, false, lang)} | ${b('شبكة:', 'Card:')} ${formatSAR(ctx.totals.cardVatHalalas / 100, false, lang)}</div>`
          }
        </div>
      </div>

      ${monthRowsHtml}

      <!-- Per-Branch VAT Summary Table -->
      <div style="margin-bottom:20px;">
        <div style="font-size:12px;font-weight:700;color:#111111;margin-bottom:8px;">${b('تفصيل ضريبة القيمة المضافة حسب الفروع', 'VAT Breakdown by Branch')} (${escapeHtml(localizedDateRange)})</div>
        <table style="width:100%;border-collapse:collapse;font-size:10px;">
          <thead>
            <tr style="background:#262421;color:#ffffff;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <th style="padding:8px 6px;text-align:${textAlign};border-bottom:2px solid #C6B697;">${b('الفرع', 'Branch')}</th>
              <th style="padding:8px 5px;text-align:center;border-bottom:2px solid #C6B697;">${b('التقارير', 'Reports')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;">${b('إجمالي المبيعات', 'Gross Sales')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;">${b('قبل الضريبة', 'Excl. VAT')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;">${b(`الضريبة (${ctx.vatRatePercent}%)`, `VAT (${ctx.vatRatePercent}%)`)}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;">${b('الكاش', 'Cash')}</th>
              <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;">${b('الشبكة', 'Card')}</th>
              ${
                ctx.includeExpensesEstimate
                  ? `
                <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;">${b('ضريبة المصروفات', 'Input VAT')}</th>
                <th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;">${b('صافي الضريبة', 'Net VAT')}</th>
              `
                  : `<th style="padding:8px 5px;text-align:${numAlign};border-bottom:2px solid #C6B697;">${b('الحصة', 'Share')}</th>`
              }
            </tr>
          </thead>
          <tbody>
            ${branchRowsHtml || `<tr><td colspan="${ctx.includeExpensesEstimate ? 9 : 8}" style="text-align:center;padding:20px;color:#6E6A63;">${b('لا توجد مبيعات مسجلة في هذه الفترة', 'No sales recorded in this period')}</td></tr>`}
          </tbody>
          <tfoot>
            <tr style="background:#EFECE6;font-weight:700;color:#111111;border-top:2px solid #111111;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <td style="padding:9px 6px;text-align:${textAlign};">${b('الإجمالي الكلي', 'Grand Total')}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;text-align:center;">${ctx.totals.reportCount}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(ctx.totals.grossSalesHalalas / 100, false, lang)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(ctx.totals.taxableBaseHalalas / 100, false, lang)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#8F7748;">${formatSAR(ctx.totals.outputVatHalalas / 100, false, lang)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(ctx.totals.cashSalesHalalas / 100, false, lang)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(ctx.totals.cardSalesHalalas / 100, false, lang)}</td>
              ${
                ctx.includeExpensesEstimate
                  ? `
                <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};color:#15803D;">${formatSAR(ctx.totals.estimatedInputVatHalalas / 100, false, lang)}</td>
                <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">${formatSAR(ctx.totals.netVatHalalas / 100, false, lang)}</td>
              `
                  : `<td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:${numAlign};">100%</td>`
              }
            </tr>
          </tfoot>
        </table>
      </div>

      <!-- Accountant Sign-Off Block -->
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;margin-top:22px;padding-top:14px;border-top:1px solid #E6E3DC;">
        <div style="border:1px dashed #DFD8CA;border-radius:10px;padding:12px 16px;">
          <div style="font-size:10px;color:#6E6A63;">${b('مراجعة المحاسب المالي', 'Financial Accountant Review')}</div>
          <div style="margin-top:26px;border-top:1px solid #E6E3DC;padding-top:6px;font-size:10px;color:#6E6A63;">${b('الاسم والتوقيع', 'Name & Signature')}</div>
        </div>
        <div style="border:1px dashed #DFD8CA;border-radius:10px;padding:12px 16px;">
          <div style="font-size:10px;color:#6E6A63;">${b('اعتماد الإدارة العامة — عماد رزق', 'Executive Approval — EMAD RIZQ')}</div>
          <div style="margin-top:26px;border-top:1px solid #E6E3DC;padding-top:6px;font-size:10px;color:#6E6A63;">${b('الختم والتوقيع', 'Stamp & Signature')}</div>
        </div>
      </div>

      <div style="margin-top:16px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;font-size:10px;color:#6E6A63;">
        <div>${b('ملاحظة: يُعد هذا التقرير ملخصاً استرشادياً لدعم الإقرار الضريبي بناءً على تقارير المبيعات اليومية المعتمدة في نظام ERIZQ.', 'Note: This report serves as a reference summary for VAT filing based on daily sales reports recorded in ERIZQ.')}</div>
        <div>${b('العملة: الريال السعودي (SAR)', 'Currency: Saudi Riyal (SAR)')}</div>
      </div>
    </div>
  `;

  document.body.classList.add('erizq-printing');
  document.body.appendChild(overlay);

  const logoImg = overlay.querySelector<HTMLImageElement>('#erizq-print-logo');
  if (logoImg) {
    logoImg.onerror = () => {
      if (logoImg.src !== FALLBACK_CDN_LOGO) logoImg.src = FALLBACK_CDN_LOGO;
    };
  }
  void getInlineLogoDataUrl().then((dataUrl) => {
    if (logoImg && dataUrl.startsWith('data:image/')) {
      logoImg.src = dataUrl;
    }
  });

  const closeOverlay = () => {
    window.removeEventListener('keydown', onKeyDown);
    removeExistingPrintOverlay();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeOverlay();
  };
  window.addEventListener('keydown', onKeyDown);

  const printNowBtn = overlay.querySelector<HTMLButtonElement>('#erizq-print-now-btn');
  const nativePrintBtn = overlay.querySelector<HTMLButtonElement>('#erizq-native-print-btn');
  const closeBtn = overlay.querySelector<HTMLButtonElement>('#erizq-print-close-btn');
  const statusEl = overlay.querySelector<HTMLDivElement>('#erizq-print-status');
  const sheetEl = overlay.querySelector<HTMLDivElement>('#erizq-print-sheet');

  let generating = false;

  const generateAndDownloadPdf = async (statusSuffix?: string) => {
    if (generating || !sheetEl) return;
    generating = true;
    const originalLabel = printNowBtn?.textContent || b('حفظ كملف PDF', 'Save as PDF');
    if (printNowBtn) {
      printNowBtn.disabled = true;
      printNowBtn.style.opacity = '0.7';
      printNowBtn.textContent = b('جاري تجهيز PDF...', 'Generating PDF...');
    }
    if (statusEl) {
      statusEl.textContent = b(
        'جاري تجهيز ملف تقرير ضريبة القيمة المضافة (PDF)...',
        'Generating VAT Report PDF...',
      );
    }

    let offscreenHost: HTMLDivElement | null = null;
    try {
      const logoDataUrl = await getInlineLogoDataUrl();
      if (logoImg && logoDataUrl.startsWith('data:image/')) {
        logoImg.src = logoDataUrl;
      }
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }

      offscreenHost = document.createElement('div');
      offscreenHost.dir = dir;
      offscreenHost.style.cssText =
        'position:fixed;left:0;top:0;width:1040px;opacity:0;background:#ffffff;z-index:-1;pointer-events:none;overflow:visible;';
      const clonedSheet = sheetEl.cloneNode(true) as HTMLDivElement;
      clonedSheet.style.maxWidth = '1040px';
      clonedSheet.style.width = '1040px';
      clonedSheet.style.margin = '0';
      clonedSheet.style.boxShadow = 'none';
      clonedSheet.style.borderRadius = '0';
      const clonedLogo = clonedSheet.querySelector<HTMLImageElement>('#erizq-print-logo');
      if (clonedLogo && logoDataUrl.startsWith('data:image/')) {
        clonedLogo.src = logoDataUrl;
      }
      offscreenHost.appendChild(clonedSheet);
      document.body.appendChild(offscreenHost);

      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

      const renderedCanvas = await toCanvas(clonedSheet, {
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        cacheBust: false,
        skipFonts: true,
      });

      saveCanvasAsPdf(renderedCanvas, `ERIZQ-VAT-${ctx.periodKey}-${lang.toUpperCase()}.pdf`);

      if (statusEl) {
        statusEl.textContent =
          statusSuffix ||
          b(
            'تم تحميل تقرير ضريبة القيمة المضافة (PDF) بنجاح.',
            'VAT Report PDF downloaded successfully.',
          );
      }
    } catch {
      if (statusEl) {
        statusEl.textContent = b(
          'تعذر إنشاء ملف PDF، جرب زر «طباعة مباشرة».',
          'Unable to generate PDF; try "Direct Print".',
        );
      }
    } finally {
      if (offscreenHost) offscreenHost.remove();
      generating = false;
      if (printNowBtn) {
        printNowBtn.disabled = false;
        printNowBtn.style.opacity = '1';
        printNowBtn.textContent = originalLabel;
      }
    }
  };

  const tryNativePrintOrDownload = () => {
    let beforePrintFired = false;
    const onBeforePrint = () => {
      beforePrintFired = true;
    };
    window.addEventListener('beforeprint', onBeforePrint, { once: true });
    const start = performance.now();
    try {
      window.focus();
      window.print();
    } catch {
      // Blocked by sandbox
    }
    const elapsed = performance.now() - start;
    setTimeout(() => {
      window.removeEventListener('beforeprint', onBeforePrint);
      if (!beforePrintFired && elapsed < 25) {
        void generateAndDownloadPdf(
          b(
            'المتصفح قيّد نافذة الطباعة — تم تحميل تقرير الضريبة كملف PDF تلقائياً.',
            'Browser print dialog is restricted — VAT report PDF downloaded automatically.',
          ),
        );
      }
    }, 150);
  };

  const langArBtn = overlay.querySelector<HTMLButtonElement>('#erizq-print-lang-ar');
  const langEnBtn = overlay.querySelector<HTMLButtonElement>('#erizq-print-lang-en');
  langArBtn?.addEventListener('click', () => {
    if (lang !== 'ar') {
      window.removeEventListener('keydown', onKeyDown);
      printVatReportPdf(ctx, 'ar');
    }
  });
  langEnBtn?.addEventListener('click', () => {
    if (lang !== 'en') {
      window.removeEventListener('keydown', onKeyDown);
      printVatReportPdf(ctx, 'en');
    }
  });

  printNowBtn?.addEventListener('click', () => {
    void generateAndDownloadPdf();
  });
  nativePrintBtn?.addEventListener('click', tryNativePrintOrDownload);
  closeBtn?.addEventListener('click', closeOverlay);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeOverlay();
  });
}

