import { toCanvas } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { DailyReport } from '../types/erizq';
import {
  CashLedgerEntry,
  computeBranchCashLedger,
  formatRiyadhDateTime,
  formatSAR,
  getRiyadhTodayIso,
  REPORT_STATUS_LABELS,
} from '../utils/finance';
import { apiPostBlob } from './apiClient';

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

function buildCsvBlob(ctx: ExportContext): Blob {
  const ledger = getLedgerForExport(ctx);
  const headers = [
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
      REPORT_STATUS_LABELS[r.status] || r.status,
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

export async function exportReportsToExcel(ctx: ExportContext): Promise<void> {
  try {
    const blob = await apiPostBlob('/api/exports/excel', {
      title: ctx.title,
      dateRangeLabel: ctx.dateRangeLabel,
      branchLabel: ctx.branchLabel,
      reports: buildExportPayloadRows(ctx),
    });
    triggerDownload(blob, `ERIZQ-Sales-${getRiyadhTodayIso()}.xlsx`);
  } catch {
    triggerDownload(buildCsvBlob(ctx), `ERIZQ-Sales-${getRiyadhTodayIso()}.csv`);
  }
}

export async function exportReportsToCsv(ctx: ExportContext): Promise<void> {
  try {
    const blob = await apiPostBlob('/api/exports/csv', {
      reports: buildExportPayloadRows(ctx),
    });
    triggerDownload(blob, `ERIZQ-Sales-${getRiyadhTodayIso()}.csv`);
  } catch {
    triggerDownload(buildCsvBlob(ctx), `ERIZQ-Sales-${getRiyadhTodayIso()}.csv`);
  }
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
): Promise<HTMLCanvasElement> {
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
  if (logoImg) {
    const maxLogoH = 112;
    const ratio = logoImg.naturalWidth > 0 ? logoImg.naturalWidth / logoImg.naturalHeight : 1;
    const drawW = Math.min(240, Math.round(maxLogoH * ratio));
    const drawH = Math.round(drawW / ratio);
    c.drawImage(logoImg, rightEdge - drawW, y + (headerBlockHeight - 8 - drawH) / 2, drawW, drawH);
  }

  c.direction = 'rtl';
  c.textAlign = 'right';
  c.fillStyle = '#EAE6DF';
  c.font = '700 38px "IBM Plex Sans Arabic", Arial, sans-serif';
  c.fillText('EMAD RIZQ · عماد رزق', rightEdge - (logoImg ? 260 : 0), y + 84);
  c.fillStyle = '#C6B697';
  c.font = '600 24px "IBM Plex Sans Arabic", Arial, sans-serif';
  c.fillText(ctx.title, rightEdge - (logoImg ? 260 : 0), y + 132);

  c.textAlign = 'left';
  c.fillStyle = '#EAE6DF';
  c.font = '500 22px "IBM Plex Sans Arabic", Arial, sans-serif';
  const leftEdge = padding + 36;
  c.fillText(`الفترة: ${ctx.dateRangeLabel}`, leftEdge, y + 66);
  c.fillText(`الفرع: ${ctx.branchLabel}`, leftEdge, y + 106);
  c.fillText(`الإصدار: ${issuedAt}`, leftEdge, y + 146);

  // KPI cards
  y += headerBlockHeight + 28;
  const kpis = [
    { label: 'إجمالي المبيعات', value: formatSAR(totals.total / 100), color: '#111111' },
    { label: 'إجمالي الكاش', value: formatSAR(totals.cash / 100), color: '#161513' },
    { label: 'إجمالي الشبكة', value: formatSAR(totals.card / 100), color: '#161513' },
    { label: 'إجمالي المصروفات', value: formatSAR(totals.expenses / 100), color: '#B45309' },
    { label: 'إجمالي الإيداعات', value: formatSAR(totals.deposit / 100), color: '#161513' },
    { label: 'صافي المبيعات', value: formatSAR(totals.net / 100), color: '#15803D' },
  ];
  const cardGap = 16;
  const cardW = (width - padding * 2 - cardGap * 5) / 6;
  kpis.forEach((k, idx) => {
    const cx = width - padding - cardW - idx * (cardW + cardGap);
    c.fillStyle = '#F6F5F2';
    c.fillRect(cx, y, cardW, kpiHeight);
    c.strokeStyle = '#E6E3DC';
    c.lineWidth = 2;
    c.strokeRect(cx, y, cardW, kpiHeight);
    c.textAlign = 'right';
    c.fillStyle = '#6E6A63';
    c.font = '500 20px "IBM Plex Sans Arabic", Arial, sans-serif';
    c.fillText(k.label, cx + cardW - 18, y + 42);
    c.textAlign = 'left';
    c.fillStyle = k.color;
    c.font = '700 24px "IBM Plex Mono", monospace';
    c.fillText(k.value, cx + 18, y + 88);
  });

  // Table Header (12 columns summing to 1968px)
  y += kpiHeight + 28;
  const cols = [
    { label: 'التاريخ', w: 188, align: 'right' as const },
    { label: 'الفرع', w: 242, align: 'right' as const },
    { label: 'الكاش', w: 142, align: 'left' as const },
    { label: 'الشبكة', w: 142, align: 'left' as const },
    { label: 'الإجمالي', w: 152, align: 'left' as const },
    { label: 'المصروف', w: 138, align: 'left' as const },
    { label: 'الصافي', w: 152, align: 'left' as const },
    { label: 'السابق', w: 142, align: 'left' as const },
    { label: 'المطلوب', w: 152, align: 'left' as const },
    { label: 'الإيداع', w: 142, align: 'left' as const },
    { label: 'المرحّل', w: 152, align: 'left' as const },
    { label: 'الحالة', w: 224, align: 'right' as const },
  ];

  c.fillStyle = '#262421';
  c.fillRect(padding, y, width - padding * 2, tableHeaderHeight);
  let colX = width - padding;
  cols.forEach((col) => {
    colX -= col.w;
    c.fillStyle = '#FFFFFF';
    c.font = '600 19px "IBM Plex Sans Arabic", Arial, sans-serif';
    c.textAlign = col.align;
    const tx = col.align === 'right' ? colX + col.w - 10 : colX + 10;
    c.fillText(col.label, tx, y + 34);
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
      formatSAR(r.cash, false),
      formatSAR(r.card, false),
      formatSAR(r.totalSales, false),
      formatSAR(r.expenses, false),
      formatSAR(r.netSales, false),
      formatSAR(l.previousCashBalanceHalalas / 100, false),
      formatSAR(l.requiredDepositHalalas / 100, false),
      formatSAR(r.deposit, false),
      formatSAR(l.carriedOverBalanceHalalas / 100, false),
      REPORT_STATUS_LABELS[r.status] || r.status,
    ];
    let rx = width - padding;
    cols.forEach((col, ci) => {
      rx -= col.w;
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
          : '500 18px "IBM Plex Sans Arabic", Arial, sans-serif';
      const tx = col.align === 'right' ? rx + col.w - 10 : rx + 10;
      c.fillText(vals[ci].slice(0, 22), tx, y + 31);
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
    `الإجمالي (${ctx.reports.length})`,
    '',
    formatSAR(totals.cash / 100, false),
    formatSAR(totals.card / 100, false),
    formatSAR(totals.total / 100, false),
    formatSAR(totals.expenses / 100, false),
    formatSAR(totals.net / 100, false),
    '—',
    '—',
    formatSAR(totals.deposit / 100, false),
    formatSAR(totals.latestCarried / 100, false),
    'SAR',
  ];
  let fx = width - padding;
  cols.forEach((col, ci) => {
    fx -= col.w;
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
        : '700 19px "IBM Plex Sans Arabic", Arial, sans-serif';
    const tx = col.align === 'right' ? fx + col.w - 10 : fx + 10;
    c.fillText(footVals[ci], tx, y + 31);
  });

  // Bottom Brand Line
  y += rowHeight + 40;
  c.fillStyle = '#6E6A63';
  c.font = '500 19px "IBM Plex Sans Arabic", Arial, sans-serif';
  c.textAlign = 'right';
  c.fillText('EMAD RIZQ (عماد رزق) — نظام إدارة تقارير المبيعات اليومية', width - padding, y);
  c.textAlign = 'left';
  c.fillText('العملة: الريال السعودي (SAR)', padding, y);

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
export function printReportsAsPdf(ctx: ExportContext): void {
  removeExistingPrintOverlay();

  const ledger = getLedgerForExport(ctx);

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
  const issuedAt = formatRiyadhDateTime(new Date());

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
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#161513;">${escapeHtml(r.reportDate)}</td>
        <td style="padding:7px 5px;font-weight:600;color:#161513;">${escapeHtml(r.branchName)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(r.cash, false)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(r.card, false)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-weight:700;color:#111111;">${formatSAR(r.totalSales, false)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#B45309;">${formatSAR(r.expenses, false)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-weight:700;color:#15803D;">${formatSAR(r.netSales, false)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#6E6A63;">${formatSAR(l.previousCashBalanceHalalas / 100, false)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-weight:700;color:#111111;">${formatSAR(l.requiredDepositHalalas / 100, false)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(r.deposit, false)}</td>
        <td style="padding:7px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-weight:700;color:${carriedColor};">${formatSAR(l.carriedOverBalanceHalalas / 100, false)}</td>
        <td style="padding:7px 5px;color:#161513;">${escapeHtml(REPORT_STATUS_LABELS[r.status] || r.status)}</td>
      </tr>
    `;
    })
    .join('');

  const overlay = document.createElement('div');
  overlay.id = 'erizq-print-overlay';
  overlay.dir = 'rtl';
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:9999;background:rgba(17,17,17,0.65);backdrop-filter:blur(3px);overflow-y:auto;padding:16px;';

  overlay.innerHTML = `
    <div class="no-print" style="max-width:1040px;margin:0 auto 12px auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;background:#111111;color:#EAE6DF;padding:12px 18px;border-radius:14px;border:1px solid rgba(198,182,151,0.3);">
      <div>
        <div style="font-size:13px;font-weight:700;">معاينة الطباعة · EMAD RIZQ</div>
        <div id="erizq-print-status" style="font-size:11px;color:#C6B697;margin-top:2px;">جاهز للتحميل كملف PDF أو الطباعة المباشرة مع الشعار</div>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
        <button id="erizq-print-now-btn" type="button" style="cursor:pointer;background:#C6B697;color:#111111;border:none;border-radius:10px;padding:8px 18px;font-family:inherit;font-size:12px;font-weight:700;">
          طباعة / حفظ PDF
        </button>
        <button id="erizq-native-print-btn" type="button" style="cursor:pointer;background:rgba(255,255,255,0.08);color:#EAE6DF;border:1px solid rgba(198,182,151,0.35);border-radius:10px;padding:8px 14px;font-family:inherit;font-size:12px;font-weight:600;">
          طباعة مباشرة
        </button>
        <button id="erizq-print-close-btn" type="button" style="cursor:pointer;background:transparent;color:#EAE6DF;border:1px solid rgba(255,255,255,0.22);border-radius:10px;padding:8px 14px;font-family:inherit;font-size:12px;font-weight:600;">
          إغلاق
        </button>
      </div>
    </div>

    <div id="erizq-print-sheet" style="max-width:1040px;margin:0 auto;background:#ffffff;color:#161513;border-radius:16px;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,0.25);font-family:'IBM Plex Sans Arabic',Arial,sans-serif;font-size:11px;">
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
            <div style="font-size:12px;color:#C6B697;margin-top:3px;font-weight:600;">${escapeHtml(ctx.title)}</div>
          </div>
        </div>
        <div style="text-align:left;font-size:11px;color:#EAE6DF;line-height:1.8;">
          <div><strong>الفترة:</strong> ${escapeHtml(ctx.dateRangeLabel)}</div>
          <div><strong>الفرع:</strong> ${escapeHtml(ctx.branchLabel)}</div>
          <div><strong>تاريخ الإصدار:</strong> ${escapeHtml(issuedAt)}</div>
        </div>
      </div>

      <!-- Financial KPI Summary -->
      <div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin-bottom:18px;">
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">إجمالي المبيعات</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#111111;">${formatSAR(totals.total / 100)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">إجمالي الكاش</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#161513;">${formatSAR(totals.cash / 100)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">إجمالي الشبكة</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#161513;">${formatSAR(totals.card / 100)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">إجمالي المصروفات</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#B45309;">${formatSAR(totals.expenses / 100)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">إجمالي الإيداعات</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#161513;">${formatSAR(totals.deposit / 100)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">صافي المبيعات</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#15803D;">${formatSAR(totals.net / 100)}</div>
        </div>
      </div>

      <!-- Reports Table -->
      <div style="overflow-x:auto;">
        <table style="width:100%;border-collapse:collapse;font-size:10px;">
          <thead>
            <tr style="background:#262421;color:#ffffff;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <th style="padding:8px 5px;text-align:right;border-bottom:2px solid #C6B697;font-weight:600;">التاريخ</th>
              <th style="padding:8px 5px;text-align:right;border-bottom:2px solid #C6B697;font-weight:600;">الفرع</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">الكاش</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">الشبكة</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">الإجمالي</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">المصروف</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">الصافي</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">السابق</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">المطلوب</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">الإيداع</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">المرحّل</th>
              <th style="padding:8px 5px;text-align:right;border-bottom:2px solid #C6B697;font-weight:600;">الحالة</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="12" style="text-align:center;padding:24px;color:#6E6A63;">لا توجد تقارير ضمن النطاق المحدد</td></tr>'}
          </tbody>
          <tfoot>
            <tr style="background:#EFECE6;font-weight:700;color:#111111;border-top:2px solid #111111;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <td colspan="2" style="padding:9px 5px;">الإجمالي (${ctx.reports.length} تقرير)</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(totals.cash / 100, false)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(totals.card / 100, false)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(totals.total / 100, false)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(totals.expenses / 100, false)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#15803D;">${formatSAR(totals.net / 100, false)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#6E6A63;">—</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#6E6A63;">—</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(totals.deposit / 100, false)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:${totals.latestCarried > 0 ? '#8F7748' : totals.latestCarried < 0 ? '#B91C1C' : '#15803D'};">${formatSAR(totals.latestCarried / 100, false)}</td>
              <td style="padding:9px 5px;">SAR</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <!-- Footer -->
      <div style="margin-top:18px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;font-size:10px;color:#6E6A63;border-top:1px solid #E6E3DC;padding-top:10px;">
        <div>EMAD RIZQ (عماد رزق) — نظام إدارة تقارير المبيعات اليومية</div>
        <div>العملة: الريال السعودي (SAR)</div>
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
    const originalLabel = printNowBtn?.textContent || 'طباعة / حفظ PDF';
    if (printNowBtn) {
      printNowBtn.disabled = true;
      printNowBtn.style.opacity = '0.7';
      printNowBtn.textContent = 'جاري تجهيز PDF...';
    }
    if (statusEl) {
      statusEl.textContent = 'جاري تجهيز ملف PDF عالي الدقة مع شعار عماد رزق...';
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
      offscreenHost.dir = 'rtl';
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
        renderedCanvas = await renderFallbackReportCanvas(ctx, ledger, totals, issuedAt, logoDataUrl);
      }

      const filename = `ERIZQ-Report-${getRiyadhTodayIso()}.pdf`;
      saveCanvasAsPdf(renderedCanvas, filename);

      if (statusEl) {
        statusEl.textContent =
          statusSuffix || 'تم تحميل ملف PDF بنجاح — يمكنك فتحه وطباعته مباشرة.';
      }
    } catch {
      try {
        const logoDataUrl = await getInlineLogoDataUrl();
        const fallbackCanvas = await renderFallbackReportCanvas(ctx, ledger, totals, issuedAt, logoDataUrl);
        saveCanvasAsPdf(fallbackCanvas, `ERIZQ-Report-${getRiyadhTodayIso()}.pdf`);
        if (statusEl) {
          statusEl.textContent = 'تم تحميل ملف PDF بنجاح — يمكنك فتحه وطباعته مباشرة.';
        }
      } catch {
        if (statusEl) {
          statusEl.textContent = 'تعذر إنشاء ملف PDF، جرب زر «طباعة مباشرة».';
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
          'المتصفح قيّد نافذة الطباعة داخل المعاينة — تم تحميل ملف PDF الجاهز للطباعة تلقائياً.',
        );
      }
    }, 150);
  };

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

function formatGrowthBadgeText(current: number, previous: number): { text: string; color: string } {
  if (previous <= 0) {
    return current > 0
      ? { text: 'جديد', color: '#8F7748' }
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
export function printMonthlyClosingPdf(ctx: MonthlyClosingContext): void {
  removeExistingPrintOverlay();

  const logoPrimarySrc = `${window.location.origin}/logo.png`;
  const issuedAt = formatRiyadhDateTime(new Date());
  const refCode = `CLOSE-${ctx.monthKey}`;
  const overallAchievement =
    ctx.totals.targetHalalas > 0
      ? ((ctx.totals.totalSalesHalalas / ctx.totals.targetHalalas) * 100).toFixed(1)
      : null;
  const salesGrowth = formatGrowthBadgeText(ctx.totals.totalSalesHalalas, ctx.prevTotals.totalSalesHalalas);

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
        <td style="padding:8px 6px;font-weight:700;color:#161513;">${escapeHtml(row.branchName)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;text-align:center;color:#6E6A63;">${row.reportCount}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#6E6A63;">${formatSAR(row.openingCarryoverHalalas / 100, false)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(row.cashHalalas / 100, false)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(row.cardHalalas / 100, false)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-weight:700;color:#111111;">${formatSAR(row.totalSalesHalalas / 100, false)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#6E6A63;">${row.targetHalalas > 0 ? formatSAR(row.targetHalalas / 100, false) : '—'}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-weight:700;color:${achColor};">${achPct !== null ? `${achPct}%` : '—'}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#B45309;">${formatSAR(row.expensesHalalas / 100, false)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(row.depositHalalas / 100, false)}</td>
        <td style="padding:8px 6px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-weight:700;color:${closingColor};">${formatSAR(row.closingCarryoverHalalas / 100, false)}</td>
      </tr>
    `;
    })
    .join('');

  const momItems = [
    { label: 'إجمالي المبيعات', curr: ctx.totals.totalSalesHalalas, prev: ctx.prevTotals.totalSalesHalalas },
    { label: 'مبيعات الكاش', curr: ctx.totals.cashHalalas, prev: ctx.prevTotals.cashHalalas },
    { label: 'مبيعات الشبكة', curr: ctx.totals.cardHalalas, prev: ctx.prevTotals.cardHalalas },
    { label: 'المصروفات التشغيلية', curr: ctx.totals.expensesHalalas, prev: ctx.prevTotals.expensesHalalas },
    { label: 'الإيداعات البنكية', curr: ctx.totals.depositHalalas, prev: ctx.prevTotals.depositHalalas },
  ];

  const momRowsHtml = momItems
    .map((item) => {
      const diff = item.curr - item.prev;
      const growth = formatGrowthBadgeText(item.curr, item.prev);
      return `
      <tr style="border-bottom:1px solid #E6E3DC;">
        <td style="padding:7px 8px;font-weight:600;color:#161513;">${item.label}</td>
        <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-weight:700;color:#111111;">${formatSAR(item.curr / 100)}</td>
        <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#6E6A63;">${formatSAR(item.prev / 100)}</td>
        <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:${diff >= 0 ? '#15803D' : '#B91C1C'};">${diff >= 0 ? '+' : ''}${formatSAR(diff / 100)}</td>
        <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-weight:700;color:${growth.color};">${growth.text}</td>
      </tr>
    `;
    })
    .join('');

  const overlay = document.createElement('div');
  overlay.id = 'erizq-print-overlay';
  overlay.dir = 'rtl';
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:9999;background:rgba(17,17,17,0.68);backdrop-filter:blur(3px);overflow-y:auto;padding:16px;';

  overlay.innerHTML = `
    <div class="no-print" style="max-width:1040px;margin:0 auto 12px auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;background:#111111;color:#EAE6DF;padding:12px 18px;border-radius:14px;border:1px solid rgba(198,182,151,0.3);">
      <div>
        <div style="font-size:13px;font-weight:700;">تقرير الإغلاق المالي الشهري (للمحاسب) · ${escapeHtml(ctx.monthLabel)}</div>
        <div id="erizq-print-status" style="font-size:11px;color:#C6B697;margin-top:2px;">جاهز للتحميل كملف PDF رسمي أو الطباعة المباشرة</div>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
        <button id="erizq-print-now-btn" type="button" style="cursor:pointer;background:#C6B697;color:#111111;border:none;border-radius:10px;padding:8px 18px;font-family:inherit;font-size:12px;font-weight:700;">
          حفظ كملف PDF
        </button>
        <button id="erizq-native-print-btn" type="button" style="cursor:pointer;background:rgba(255,255,255,0.08);color:#EAE6DF;border:1px solid rgba(198,182,151,0.35);border-radius:10px;padding:8px 14px;font-family:inherit;font-size:12px;font-weight:600;">
          طباعة مباشرة
        </button>
        <button id="erizq-print-close-btn" type="button" style="cursor:pointer;background:transparent;color:#EAE6DF;border:1px solid rgba(255,255,255,0.22);border-radius:10px;padding:8px 14px;font-family:inherit;font-size:12px;font-weight:600;">
          إغلاق
        </button>
      </div>
    </div>

    <div id="erizq-print-sheet" style="max-width:1040px;margin:0 auto;background:#ffffff;color:#161513;border-radius:16px;padding:26px;box-shadow:0 20px 50px rgba(0,0,0,0.25);font-family:'IBM Plex Sans Arabic',Arial,sans-serif;font-size:11px;">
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
            <div style="font-size:13px;color:#C6B697;margin-top:3px;font-weight:700;">تقرير الإغلاق المالي الشهري — ${escapeHtml(ctx.monthLabel)}</div>
          </div>
        </div>
        <div style="text-align:left;font-size:11px;color:#EAE6DF;line-height:1.85;">
          <div><strong>رقم المرجع:</strong> <span style="font-family:'IBM Plex Mono',monospace;">${escapeHtml(refCode)}</span></div>
          <div><strong>النطاق:</strong> ${escapeHtml(ctx.branchScopeLabel)}</div>
          <div><strong>تاريخ الإصدار:</strong> ${escapeHtml(issuedAt)}</div>
        </div>
      </div>

      <!-- Executive Summary Strip -->
      <div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin-bottom:20px;">
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">إجمالي المبيعات</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#111111;">${formatSAR(ctx.totals.totalSalesHalalas / 100)}</div>
          <div style="font-size:9.5px;color:${salesGrowth.color};margin-top:3px;font-weight:600;">${salesGrowth.text} عن ${escapeHtml(ctx.prevMonthLabel)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">إجمالي الكاش</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#161513;">${formatSAR(ctx.totals.cashHalalas / 100)}</div>
          <div style="font-size:9.5px;color:#6E6A63;margin-top:3px;">${ctx.totals.totalSalesHalalas > 0 ? Math.round((ctx.totals.cashHalalas / ctx.totals.totalSalesHalalas) * 100) : 0}% من المبيعات</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">إجمالي الشبكة</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#161513;">${formatSAR(ctx.totals.cardHalalas / 100)}</div>
          <div style="font-size:9.5px;color:#6E6A63;margin-top:3px;">${ctx.totals.totalSalesHalalas > 0 ? Math.round((ctx.totals.cardHalalas / ctx.totals.totalSalesHalalas) * 100) : 0}% من المبيعات</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">إجمالي المصروفات</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#B45309;">${formatSAR(ctx.totals.expensesHalalas / 100)}</div>
          <div style="font-size:9.5px;color:#6E6A63;margin-top:3px;">الصافي: ${formatSAR(ctx.totals.netSalesHalalas / 100, false)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">إجمالي الإيداعات</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:#161513;">${formatSAR(ctx.totals.depositHalalas / 100)}</div>
          <div style="font-size:9.5px;color:#6E6A63;margin-top:3px;">${overallAchievement !== null ? `إنجاز الهدف: ${overallAchievement}%` : `${ctx.totals.reportCount} تقرير`}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:10px 12px;background:#FAF7F0;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">المرحّل للشهر التالي</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:12.5px;font-weight:700;color:${ctx.totals.closingCarryoverHalalas > 0 ? '#8F7748' : ctx.totals.closingCarryoverHalalas < 0 ? '#B91C1C' : '#15803D'};">${formatSAR(ctx.totals.closingCarryoverHalalas / 100)}</div>
          <div style="font-size:9.5px;color:#6E6A63;margin-top:3px;">${ctx.totals.closingCarryoverHalalas === 0 ? 'كامل الرصيد مودع' : 'رصيد ختامي مرحّل'}</div>
        </div>
      </div>

      <!-- Branch Closing Table -->
      <div style="margin-bottom:20px;">
        <div style="font-size:12px;font-weight:700;color:#111111;margin-bottom:8px;">أولاً: ملخص الإغلاق المالي وحركة الصندوق حسب الفرع</div>
        <table style="width:100%;border-collapse:collapse;font-size:10px;">
          <thead>
            <tr style="background:#262421;color:#ffffff;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <th style="padding:8px 6px;text-align:right;border-bottom:2px solid #C6B697;font-weight:600;">الفرع</th>
              <th style="padding:8px 5px;text-align:center;border-bottom:2px solid #C6B697;font-weight:600;">الأيام</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">افتتاحي</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">الكاش</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">الشبكة</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">المبيعات</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">الهدف</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">الإنجاز</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">المصروف</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">الإيداع</th>
              <th style="padding:8px 6px;text-align:left;border-bottom:2px solid #C6B697;font-weight:600;">مرحّل للتالي</th>
            </tr>
          </thead>
          <tbody>
            ${branchRowsHtml || '<tr><td colspan="11" style="text-align:center;padding:24px;color:#6E6A63;">لا توجد بيانات فروع لهذا الشهر</td></tr>'}
          </tbody>
          <tfoot>
            <tr style="background:#EFECE6;font-weight:700;color:#111111;border-top:2px solid #111111;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <td style="padding:9px 6px;">الإجمالي العام</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;text-align:center;">${ctx.totals.reportCount}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(ctx.totals.openingCarryoverHalalas / 100, false)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(ctx.totals.cashHalalas / 100, false)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(ctx.totals.cardHalalas / 100, false)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(ctx.totals.totalSalesHalalas / 100, false)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${ctx.totals.targetHalalas > 0 ? formatSAR(ctx.totals.targetHalalas / 100, false) : '—'}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#8F7748;">${overallAchievement !== null ? `${overallAchievement}%` : '—'}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#B45309;">${formatSAR(ctx.totals.expensesHalalas / 100, false)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(ctx.totals.depositHalalas / 100, false)}</td>
              <td style="padding:9px 6px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:${ctx.totals.closingCarryoverHalalas > 0 ? '#8F7748' : ctx.totals.closingCarryoverHalalas < 0 ? '#B91C1C' : '#15803D'};">${formatSAR(ctx.totals.closingCarryoverHalalas / 100, false)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <!-- Month-over-Month Comparison Table -->
      <div style="margin-bottom:24px;">
        <div style="font-size:12px;font-weight:700;color:#111111;margin-bottom:8px;">ثانياً: مقارنة الأداء مع الشهر السابق (${escapeHtml(ctx.monthLabel)} مقابل ${escapeHtml(ctx.prevMonthLabel)})</div>
        <table style="width:100%;border-collapse:collapse;font-size:10.5px;">
          <thead>
            <tr style="background:#F6F5F2;color:#6E6A63;border-top:1px solid #E6E3DC;border-bottom:1px solid #E6E3DC;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <th style="padding:7px 8px;text-align:right;font-weight:600;">البند المالي</th>
              <th style="padding:7px 8px;text-align:left;font-weight:600;">${escapeHtml(ctx.monthLabel)}</th>
              <th style="padding:7px 8px;text-align:left;font-weight:600;">${escapeHtml(ctx.prevMonthLabel)}</th>
              <th style="padding:7px 8px;text-align:left;font-weight:600;">الفرق (ر.س)</th>
              <th style="padding:7px 8px;text-align:left;font-weight:600;">نسبة التغير</th>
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
          <div style="font-size:10px;font-weight:700;color:#6E6A63;">إعداد النظام المالي</div>
          <div style="font-size:11px;font-weight:600;color:#161513;margin-top:6px;">EMAD RIZQ · الإغلاق الآلي</div>
          <div style="font-size:9.5px;color:#6E6A63;margin-top:12px;">التاريخ: ${escapeHtml(getRiyadhTodayIso())}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:12px 14px;min-height:74px;">
          <div style="font-size:10px;font-weight:700;color:#6E6A63;">مراجعة المحاسب</div>
          <div style="font-size:10px;color:#A8A298;margin-top:26px;">الاسم / التوقيع: ______________________</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:12px 14px;min-height:74px;">
          <div style="font-size:10px;font-weight:700;color:#6E6A63;">اعتماد الإدارة العامة — عماد رزق</div>
          <div style="font-size:10px;color:#A8A298;margin-top:26px;">الاعتماد / الختم: ______________________</div>
        </div>
      </div>

      <!-- Footer -->
      <div style="margin-top:18px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;font-size:10px;color:#6E6A63;border-top:1px solid #E6E3DC;padding-top:10px;">
        <div>EMAD RIZQ (عماد رزق) — تقرير الإغلاق المالي الشهري الرسمي</div>
        <div>العملة: الريال السعودي (SAR) · المرجع: ${escapeHtml(refCode)}</div>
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
    const originalLabel = printNowBtn?.textContent || 'حفظ كملف PDF';
    if (printNowBtn) {
      printNowBtn.disabled = true;
      printNowBtn.style.opacity = '0.7';
      printNowBtn.textContent = 'جاري تجهيز PDF...';
    }
    if (statusEl) {
      statusEl.textContent = 'جاري إنشاء تقرير الإغلاق الشهري بدقة عالية...';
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
      offscreenHost.dir = 'rtl';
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

      saveCanvasAsPdf(renderedCanvas, `ERIZQ-Monthly-Closing-${ctx.monthKey}.pdf`);

      if (statusEl) {
        statusEl.textContent =
          statusSuffix || 'تم تحميل تقرير الإغلاق الشهري (PDF) بنجاح — جاهز للطباعة أو الإرسال للمحاسب.';
      }
    } catch {
      if (statusEl) {
        statusEl.textContent = 'تعذر إنشاء ملف PDF، جرب زر «طباعة مباشرة».';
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
          'المتصفح قيّد نافذة الطباعة — تم تحميل تقرير الإغلاق الشهري كملف PDF تلقائياً.',
        );
      }
    }, 150);
  };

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

export function exportVatReportCsv(ctx: VatReportExportContext): void {
  const headers = [
    'الفرع',
    'عدد التقارير',
    ctx.vatInclusive ? 'إجمالي المبيعات (شامل الضريبة)' : 'إجمالي المبيعات (بعد إضافة الضريبة)',
    'المبيعات الخاضعة للضريبة (قبل الضريبة)',
    `ضريبة المخرجات (${ctx.vatRatePercent}%)`,
    'مبيعات الكاش',
    'مبيعات الشبكة',
    ...(ctx.includeExpensesEstimate
      ? ['المصروفات التشغيلية', `ضريبة المدخلات التقديرية (${ctx.vatRatePercent}%)`, 'صافي الضريبة التقديري']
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
    'الإجمالي الكلي',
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
  triggerDownload(blob, `ERIZQ-VAT-${ctx.periodKey}.csv`);
}

/**
 * Renders an official branded Saudi VAT 15% Monthly / Quarterly Declaration Summary PDF
 * with EMAD RIZQ identity, optional 15-digit Tax Number, per-branch & per-month VAT tables,
 * and executive accountant sign-off blocks.
 */
export function printVatReportPdf(ctx: VatReportExportContext): void {
  removeExistingPrintOverlay();

  const logoPrimarySrc = `${window.location.origin}/logo.png`;
  const issuedAt = formatRiyadhDateTime(new Date());
  const refCode = `VAT-${ctx.periodKey}`;
  const basisLabel = ctx.vatInclusive
    ? `المبيعات المسجلة شاملة لضريبة القيمة المضافة (${ctx.vatRatePercent}%)`
    : `ضريبة القيمة المضافة (${ctx.vatRatePercent}%) مضافة على صافي المبيعات المسجلة`;

  const branchRowsHtml = ctx.branchRows
    .map((row) => {
      const sharePct =
        ctx.totals.outputVatHalalas > 0
          ? ((row.outputVatHalalas / ctx.totals.outputVatHalalas) * 100).toFixed(1)
          : '0.0';
      return `
      <tr style="border-bottom:1px solid #E6E3DC;">
        <td style="padding:8px 6px;font-weight:700;color:#161513;">${escapeHtml(row.branchName)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;text-align:center;color:#6E6A63;">${row.reportCount}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(row.grossSalesHalalas / 100, false)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(row.taxableBaseHalalas / 100, false)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-weight:700;color:#8F7748;">${formatSAR(row.outputVatHalalas / 100, false)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#6E6A63;">${formatSAR(row.cashSalesHalalas / 100, false)}</td>
        <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#6E6A63;">${formatSAR(row.cardSalesHalalas / 100, false)}</td>
        ${
          ctx.includeExpensesEstimate
            ? `
          <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#15803D;">${formatSAR(row.estimatedInputVatHalalas / 100, false)}</td>
          <td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-weight:700;color:#111111;">${formatSAR(row.netVatHalalas / 100, false)}</td>
        `
            : `<td style="padding:8px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#6E6A63;">${sharePct}%</td>`
        }
      </tr>
    `;
    })
    .join('');

  const monthRowsHtml =
    ctx.monthRows.length > 1
      ? `
      <div style="margin-bottom:18px;">
        <div style="font-size:12px;font-weight:700;color:#111111;margin-bottom:8px;">التوزيع الشهري داخل الفترة الربع سنوية</div>
        <table style="width:100%;border-collapse:collapse;font-size:10px;">
          <thead>
            <tr style="background:#F6F5F2;color:#161513;border-bottom:1px solid #DFD8CA;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <th style="padding:7px 8px;text-align:right;font-weight:700;">الشهر</th>
              <th style="padding:7px 8px;text-align:center;font-weight:700;">التقارير</th>
              <th style="padding:7px 8px;text-align:left;font-weight:700;">إجمالي المبيعات (شامل)</th>
              <th style="padding:7px 8px;text-align:left;font-weight:700;">الوعاء الخاضع (قبل الضريبة)</th>
              <th style="padding:7px 8px;text-align:left;font-weight:700;">ضريبة القيمة المضافة (${ctx.vatRatePercent}%)</th>
            </tr>
          </thead>
          <tbody>
            ${ctx.monthRows
              .map(
                (m) => `
              <tr style="border-bottom:1px solid #E6E3DC;">
                <td style="padding:7px 8px;font-weight:600;color:#161513;">${escapeHtml(m.monthLabel)}</td>
                <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;text-align:center;color:#6E6A63;">${m.reportCount}</td>
                <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(m.grossSalesHalalas / 100)}</td>
                <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(m.taxableBaseHalalas / 100)}</td>
                <td style="padding:7px 8px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-weight:700;color:#8F7748;">${formatSAR(m.outputVatHalalas / 100)}</td>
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
  overlay.dir = 'rtl';
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:9999;background:rgba(17,17,17,0.68);backdrop-filter:blur(3px);overflow-y:auto;padding:16px;';

  overlay.innerHTML = `
    <div class="no-print" style="max-width:1040px;margin:0 auto 12px auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;background:#111111;color:#EAE6DF;padding:12px 18px;border-radius:14px;border:1px solid rgba(198,182,151,0.3);">
      <div>
        <div style="font-size:13px;font-weight:700;">تقرير ضريبة القيمة المضافة (${ctx.vatRatePercent}%) · ${escapeHtml(ctx.periodLabel)}</div>
        <div id="erizq-print-status" style="font-size:11px;color:#C6B697;margin-top:2px;">ملخص جاهز للمحاسب وللإقرار الضريبي — متاح للحفظ كملف PDF أو الطباعة</div>
      </div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
        <button id="erizq-print-now-btn" type="button" style="cursor:pointer;background:#C6B697;color:#111111;border:none;border-radius:10px;padding:8px 18px;font-family:inherit;font-size:12px;font-weight:700;">
          حفظ كملف PDF
        </button>
        <button id="erizq-native-print-btn" type="button" style="cursor:pointer;background:rgba(255,255,255,0.08);color:#EAE6DF;border:1px solid rgba(198,182,151,0.35);border-radius:10px;padding:8px 14px;font-family:inherit;font-size:12px;font-weight:600;">
          طباعة مباشرة
        </button>
        <button id="erizq-print-close-btn" type="button" style="cursor:pointer;background:transparent;color:#EAE6DF;border:1px solid rgba(255,255,255,0.22);border-radius:10px;padding:8px 14px;font-family:inherit;font-size:12px;font-weight:600;">
          إغلاق
        </button>
      </div>
    </div>

    <div id="erizq-print-sheet" style="max-width:1040px;margin:0 auto;background:#ffffff;color:#161513;border-radius:16px;padding:26px;box-shadow:0 20px 50px rgba(0,0,0,0.25);font-family:'IBM Plex Sans Arabic',Arial,sans-serif;font-size:11px;">
      <!-- Official VAT Header -->
      <div style="background:#111111;color:#EAE6DF;padding:20px 24px;border-radius:12px;border-bottom:4px solid #C6B697;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;margin-bottom:18px;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
        <div style="display:flex;align-items:center;gap:14px;">
          <div style="background:#111111;border:1px solid rgba(198,182,151,0.35);border-radius:10px;padding:6px 10px;display:flex;align-items:center;justify-content:center;">
            <img id="erizq-print-logo" src="${logoPrimarySrc}" alt="EMAD RIZQ" referrerpolicy="no-referrer" style="height:54px;width:auto;display:block;object-fit:contain;" />
          </div>
          <div>
            <div style="font-size:18px;font-weight:700;color:#EAE6DF;">EMAD RIZQ · عماد رزق</div>
            <div style="font-size:13px;color:#C6B697;margin-top:3px;font-weight:700;">ملخص إقرار ضريبة القيمة المضافة (VAT ${ctx.vatRatePercent}%) — ${escapeHtml(ctx.periodTypeLabel)}</div>
            <div style="font-size:10px;color:#A8A298;margin-top:2px;">${escapeHtml(basisLabel)}</div>
          </div>
        </div>
        <div style="text-align:left;font-size:11px;color:#EAE6DF;line-height:1.8;">
          <div><strong>الفترة الضريبية:</strong> ${escapeHtml(ctx.periodLabel)}</div>
          <div><strong>النطاق:</strong> ${escapeHtml(ctx.branchScopeLabel)}</div>
          ${ctx.taxNumber ? `<div><strong>الرقم الضريبي:</strong> <span style="font-family:'IBM Plex Mono',monospace;direction:ltr;display:inline-block;">${escapeHtml(ctx.taxNumber)}</span></div>` : ''}
          <div><strong>المرجع:</strong> <span style="font-family:'IBM Plex Mono',monospace;">${escapeHtml(refCode)}</span> · ${escapeHtml(issuedAt)}</div>
        </div>
      </div>

      <!-- Executive VAT KPI Summary -->
      <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:18px;">
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:12px 14px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">إجمالي المبيعات (شامل الضريبة)</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:14px;font-weight:700;color:#111111;">${formatSAR(ctx.totals.grossSalesHalalas / 100)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:12px 14px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">المبيعات الخاضعة للضريبة (الوعاء)</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:14px;font-weight:700;color:#161513;">${formatSAR(ctx.totals.taxableBaseHalalas / 100)}</div>
        </div>
        <div style="border:1px solid #C6B697;border-radius:10px;padding:12px 14px;background:#FAF7F0;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#8F7748;font-weight:700;margin-bottom:4px;">ضريبة المخرجات المستحقة (${ctx.vatRatePercent}%)</div>
          <div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:14px;font-weight:700;color:#8F7748;">${formatSAR(ctx.totals.outputVatHalalas / 100)}</div>
        </div>
        <div style="border:1px solid #E6E3DC;border-radius:10px;padding:12px 14px;background:#F6F5F2;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
          <div style="font-size:10px;color:#6E6A63;margin-bottom:4px;">${ctx.includeExpensesEstimate ? 'صافي الضريبة التقديري' : 'توزيع ضريبة الكاش / الشبكة'}</div>
          ${
            ctx.includeExpensesEstimate
              ? `<div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:14px;font-weight:700;color:#111111;">${formatSAR(ctx.totals.netVatHalalas / 100)}</div>`
              : `<div style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;font-size:11px;font-weight:600;color:#161513;">كاش: ${formatSAR(ctx.totals.cashVatHalalas / 100, false)} | شبكة: ${formatSAR(ctx.totals.cardVatHalalas / 100, false)}</div>`
          }
        </div>
      </div>

      ${monthRowsHtml}

      <!-- Per-Branch VAT Summary Table -->
      <div style="margin-bottom:20px;">
        <div style="font-size:12px;font-weight:700;color:#111111;margin-bottom:8px;">تفصيل ضريبة القيمة المضافة حسب الفروع (${ctx.dateRangeLabel})</div>
        <table style="width:100%;border-collapse:collapse;font-size:10px;">
          <thead>
            <tr style="background:#262421;color:#ffffff;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <th style="padding:8px 6px;text-align:right;border-bottom:2px solid #C6B697;">الفرع</th>
              <th style="padding:8px 5px;text-align:center;border-bottom:2px solid #C6B697;">التقارير</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;">إجمالي المبيعات</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;">قبل الضريبة</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;">الضريبة (${ctx.vatRatePercent}%)</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;">الكاش</th>
              <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;">الشبكة</th>
              ${
                ctx.includeExpensesEstimate
                  ? `
                <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;">ضريبة المصروفات</th>
                <th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;">صافي الضريبة</th>
              `
                  : `<th style="padding:8px 5px;text-align:left;border-bottom:2px solid #C6B697;">الحصة</th>`
              }
            </tr>
          </thead>
          <tbody>
            ${branchRowsHtml || `<tr><td colspan="${ctx.includeExpensesEstimate ? 9 : 8}" style="text-align:center;padding:20px;color:#6E6A63;">لا توجد مبيعات مسجلة في هذه الفترة</td></tr>`}
          </tbody>
          <tfoot>
            <tr style="background:#EFECE6;font-weight:700;color:#111111;border-top:2px solid #111111;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
              <td style="padding:9px 6px;">الإجمالي الكلي</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;text-align:center;">${ctx.totals.reportCount}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(ctx.totals.grossSalesHalalas / 100, false)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(ctx.totals.taxableBaseHalalas / 100, false)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#8F7748;">${formatSAR(ctx.totals.outputVatHalalas / 100, false)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(ctx.totals.cashSalesHalalas / 100, false)}</td>
              <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(ctx.totals.cardSalesHalalas / 100, false)}</td>
              ${
                ctx.includeExpensesEstimate
                  ? `
                <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;color:#15803D;">${formatSAR(ctx.totals.estimatedInputVatHalalas / 100, false)}</td>
                <td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">${formatSAR(ctx.totals.netVatHalalas / 100, false)}</td>
              `
                  : `<td style="padding:9px 5px;font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:left;">100%</td>`
              }
            </tr>
          </tfoot>
        </table>
      </div>

      <!-- Accountant Sign-Off Block -->
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;margin-top:22px;padding-top:14px;border-top:1px solid #E6E3DC;">
        <div style="border:1px dashed #DFD8CA;border-radius:10px;padding:12px 16px;">
          <div style="font-size:10px;color:#6E6A63;">مراجعة المحاسب المالي</div>
          <div style="margin-top:26px;border-top:1px solid #E6E3DC;padding-top:6px;font-size:10px;color:#6E6A63;">الاسم والتوقيع</div>
        </div>
        <div style="border:1px dashed #DFD8CA;border-radius:10px;padding:12px 16px;">
          <div style="font-size:10px;color:#6E6A63;">اعتماد الإدارة العامة — عماد رزق</div>
          <div style="margin-top:26px;border-top:1px solid #E6E3DC;padding-top:6px;font-size:10px;color:#6E6A63;">الختم والتوقيع</div>
        </div>
      </div>

      <div style="margin-top:16px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;font-size:10px;color:#6E6A63;">
        <div>ملاحظة: يُعد هذا التقرير ملخصاً استرشادياً لدعم الإقرار الضريبي بناءً على تقارير المبيعات اليومية المعتمدة في نظام ERIZQ.</div>
        <div>العملة: الريال السعودي (SAR)</div>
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
    const originalLabel = printNowBtn?.textContent || 'حفظ كملف PDF';
    if (printNowBtn) {
      printNowBtn.disabled = true;
      printNowBtn.style.opacity = '0.7';
      printNowBtn.textContent = 'جاري تجهيز PDF...';
    }
    if (statusEl) {
      statusEl.textContent = 'جاري تجهيز ملف تقرير ضريبة القيمة المضافة (PDF)...';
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
      offscreenHost.dir = 'rtl';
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

      saveCanvasAsPdf(renderedCanvas, `ERIZQ-VAT-${ctx.periodKey}.pdf`);

      if (statusEl) {
        statusEl.textContent =
          statusSuffix || 'تم تحميل تقرير ضريبة القيمة المضافة (PDF) بنجاح.';
      }
    } catch {
      if (statusEl) {
        statusEl.textContent = 'تعذر إنشاء ملف PDF، جرب زر «طباعة مباشرة».';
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
          'المتصفح قيّد نافذة الطباعة — تم تحميل تقرير الضريبة كملف PDF تلقائياً.',
        );
      }
    }, 150);
  };

  printNowBtn?.addEventListener('click', () => {
    void generateAndDownloadPdf();
  });
  nativePrintBtn?.addEventListener('click', tryNativePrintOrDownload);
  closeBtn?.addEventListener('click', closeOverlay);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeOverlay();
  });
}

