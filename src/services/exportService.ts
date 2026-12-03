import { DailyReport } from '../types/erizq';
import {
  formatRiyadhDateTime,
  formatSAR,
  getRiyadhTodayIso,
  REPORT_STATUS_LABELS,
} from '../utils/finance';
import { apiPostBlob } from './apiClient';

export interface ExportContext {
  title: string;
  dateRangeLabel: string;
  branchLabel: string;
  reports: DailyReport[];
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(value: string | number): string {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildCsvBlob(reports: DailyReport[]): Blob {
  const headers = [
    'التاريخ',
    'الفرع',
    'الموظف',
    'الكاش (ر.س)',
    'الشبكة (ر.س)',
    'إجمالي المبيعات',
    'المصروفات',
    'صافي المبيعات',
    'الإيداع',
    'فرق الإيداع',
    'الحالة',
    'ملاحظات',
  ];
  const rows = reports.map((r) => [
    r.reportDate,
    r.branchName,
    r.employeeName,
    r.cash.toFixed(2),
    r.card.toFixed(2),
    r.totalSales.toFixed(2),
    r.expenses.toFixed(2),
    r.netSales.toFixed(2),
    r.deposit.toFixed(2),
    r.depositDifference.toFixed(2),
    REPORT_STATUS_LABELS[r.status] || r.status,
    r.notes || '',
  ]);
  const content =
    '\uFEFF' + [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  return new Blob([content], { type: 'text/csv;charset=utf-8;' });
}

export async function exportReportsToExcel(ctx: ExportContext): Promise<void> {
  try {
    const blob = await apiPostBlob('/api/exports/excel', {
      title: ctx.title,
      dateRangeLabel: ctx.dateRangeLabel,
      branchLabel: ctx.branchLabel,
      reports: ctx.reports.map((r) => ({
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
        depositDifference: r.depositDifference,
        status: r.status,
        notes: r.notes,
      })),
    });
    triggerDownload(blob, `ERIZQ-Sales-${getRiyadhTodayIso()}.xlsx`);
  } catch {
    triggerDownload(buildCsvBlob(ctx.reports), `ERIZQ-Sales-${getRiyadhTodayIso()}.csv`);
  }
}

export async function exportReportsToCsv(ctx: ExportContext): Promise<void> {
  try {
    const blob = await apiPostBlob('/api/exports/csv', {
      reports: ctx.reports.map((r) => ({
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
        depositDifference: r.depositDifference,
        status: r.status,
        notes: r.notes,
      })),
    });
    triggerDownload(blob, `ERIZQ-Sales-${getRiyadhTodayIso()}.csv`);
  } catch {
    triggerDownload(buildCsvBlob(ctx.reports), `ERIZQ-Sales-${getRiyadhTodayIso()}.csv`);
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

/**
 * Generates an Arabic RTL branded printable PDF report via a sandboxed print iframe
 * (never uses window.open, preserves perfect Arabic ligatures and RTL table formatting).
 */
export function printReportsAsPdf(ctx: ExportContext): void {
  const totals = ctx.reports.reduce(
    (acc, r) => ({
      cash: acc.cash + r.cashHalalas,
      card: acc.card + r.cardHalalas,
      total: acc.total + r.totalSalesHalalas,
      expenses: acc.expenses + r.expensesHalalas,
      net: acc.net + r.netSalesHalalas,
      deposit: acc.deposit + r.depositHalalas,
      diff: acc.diff + r.depositDifferenceHalalas,
    }),
    { cash: 0, card: 0, total: 0, expenses: 0, net: 0, deposit: 0, diff: 0 },
  );

  const rowsHtml = ctx.reports
    .map(
      (r) => `
      <tr>
        <td class="mono">${escapeHtml(r.reportDate)}</td>
        <td>${escapeHtml(r.branchName)}</td>
        <td>${escapeHtml(r.employeeName)}</td>
        <td class="num">${formatSAR(r.cash, false)}</td>
        <td class="num">${formatSAR(r.card, false)}</td>
        <td class="num bold">${formatSAR(r.totalSales, false)}</td>
        <td class="num">${formatSAR(r.expenses, false)}</td>
        <td class="num bold green">${formatSAR(r.netSales, false)}</td>
        <td class="num">${formatSAR(r.deposit, false)}</td>
        <td class="num ${r.depositDifferenceHalalas !== 0 ? 'warn' : ''}">${formatSAR(r.depositDifference, false)}</td>
        <td>${escapeHtml(REPORT_STATUS_LABELS[r.status] || r.status)}</td>
      </tr>
    `,
    )
    .join('');

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(ctx.title)}</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;600&family=IBM+Plex+Sans+Arabic:wght@400;600;700&display=swap');
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'IBM Plex Sans Arabic', Arial, sans-serif;
      color: #161513;
      background: #fff;
      margin: 0;
      padding: 0;
      font-size: 11px;
    }
    .header {
      background: #111111;
      color: #fff;
      padding: 18px 22px;
      border-bottom: 4px solid #C6B697;
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 16px;
    }
    .brand { font-size: 22px; font-weight: 700; letter-spacing: 0.04em; }
    .subtitle { font-size: 12px; color: #EAE6DF; margin-top: 2px; }
    .meta { text-align: left; font-size: 10.5px; color: #EAE6DF; line-height: 1.7; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      gap: 10px;
      margin-bottom: 16px;
    }
    .kpi {
      border: 1px solid #E6E3DC;
      border-radius: 8px;
      padding: 10px 12px;
      background: #F6F5F2;
    }
    .kpi-label { font-size: 10px; color: #6E6A63; margin-bottom: 4px; }
    .kpi-val { font-family: 'IBM Plex Mono', monospace; font-size: 13px; font-weight: 600; color: #111111; }
    table { width: 100%; border-collapse: collapse; }
    th {
      background: #262421;
      color: #fff;
      font-weight: 600;
      padding: 8px 6px;
      text-align: right;
      border-bottom: 2px solid #C6B697;
      font-size: 10.5px;
    }
    td {
      padding: 7px 6px;
      border-bottom: 1px solid #E6E3DC;
      text-align: right;
    }
    tr:nth-child(even) td { background: #FAF9F6; }
    .num, .mono { font-family: 'IBM Plex Mono', monospace; direction: ltr; text-align: left; }
    .bold { font-weight: 600; }
    .green { color: #111111; }
    .warn { color: #B45309; font-weight: 600; }
    tfoot td {
      background: #EFECE6 !important;
      font-weight: 700;
      color: #111111;
      border-top: 2px solid #111111;
      padding: 9px 6px;
    }
    .footer {
      margin-top: 16px;
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      color: #6E6A63;
      border-top: 1px solid #E6E3DC;
      padding-top: 8px;
    }
  </style>
</head>
<body>
  <div class="header">
    <div style="display:flex;align-items:center;gap:14px;">
      <img src="${window.location.origin}/logo.png" alt="EMAD RIZQ" style="height:48px;width:auto;mix-blend-mode:screen;" />
      <div>
        <div class="brand">EMAD RIZQ · عماد رزق</div>
        <div class="subtitle">${escapeHtml(ctx.title)}</div>
      </div>
    </div>
    <div class="meta">
      <div>الفترة: ${escapeHtml(ctx.dateRangeLabel)}</div>
      <div>الفرع: ${escapeHtml(ctx.branchLabel)}</div>
      <div>تاريخ الإصدار: ${escapeHtml(formatRiyadhDateTime(new Date()))} (توقيت الرياض)</div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi"><div class="kpi-label">إجمالي المبيعات</div><div class="kpi-val">${formatSAR(totals.total / 100)}</div></div>
    <div class="kpi"><div class="kpi-label">إجمالي الكاش</div><div class="kpi-val">${formatSAR(totals.cash / 100)}</div></div>
    <div class="kpi"><div class="kpi-label">إجمالي الشبكة</div><div class="kpi-val">${formatSAR(totals.card / 100)}</div></div>
    <div class="kpi"><div class="kpi-label">إجمالي المصروفات</div><div class="kpi-val">${formatSAR(totals.expenses / 100)}</div></div>
    <div class="kpi"><div class="kpi-label">إجمالي الإيداعات</div><div class="kpi-val">${formatSAR(totals.deposit / 100)}</div></div>
    <div class="kpi"><div class="kpi-label">صافي المبيعات</div><div class="kpi-val">${formatSAR(totals.net / 100)}</div></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>التاريخ</th>
        <th>الفرع</th>
        <th>الموظف</th>
        <th>الكاش (ر.س)</th>
        <th>الشبكة (ر.س)</th>
        <th>إجمالي المبيعات</th>
        <th>المصروفات</th>
        <th>صافي المبيعات</th>
        <th>الإيداع</th>
        <th>فرق الإيداع</th>
        <th>الحالة</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="11" style="text-align:center;padding:24px;">لا توجد تقارير ضمن النطاق المحدد</td></tr>'}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="3">الإجمالي (${ctx.reports.length} تقرير)</td>
        <td class="num">${formatSAR(totals.cash / 100, false)}</td>
        <td class="num">${formatSAR(totals.card / 100, false)}</td>
        <td class="num">${formatSAR(totals.total / 100, false)}</td>
        <td class="num">${formatSAR(totals.expenses / 100, false)}</td>
        <td class="num">${formatSAR(totals.net / 100, false)}</td>
        <td class="num">${formatSAR(totals.deposit / 100, false)}</td>
        <td class="num">${formatSAR(totals.diff / 100, false)}</td>
        <td>SAR</td>
      </tr>
    </tfoot>
  </table>

  <div class="footer">
    <div>نظام ERIZQ لإدارة تقارير المبيعات اليومية — وثيقة مالية رسمية</div>
    <div>العملة: الريال السعودي (SAR) · المنطقة الزمنية: Asia/Riyadh</div>
  </div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const iframeDoc = iframe.contentWindow?.document;
  if (!iframeDoc || !iframe.contentWindow) {
    iframe.remove();
    return;
  }

  iframeDoc.open();
  iframeDoc.write(html);
  iframeDoc.close();

  const triggerPrint = () => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => iframe.remove(), 1500);
  };

  if (iframe.contentWindow.document.readyState === 'complete') {
    setTimeout(triggerPrint, 350);
  } else {
    iframe.onload = () => setTimeout(triggerPrint, 350);
  }
}
