import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Printer, TrendingDown, TrendingUp } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { fetchBranchesForUser } from '../services/branchService';
import {
  exportReportsToCsv,
  exportReportsToExcel,
  printReportsAsPdf,
} from '../services/exportService';
import { parseArabicError } from '../services/firestoreError';
import { fetchReportsForUser } from '../services/reportService';
import { Branch, DailyReport } from '../types/erizq';
import {
  ARABIC_MONTHS,
  computeBranchCashLedger,
  formatSARFromHalalas,
  getRiyadhMonthIso,
  getRiyadhYear,
} from '../utils/finance';

export function MonthlyReports() {
  const { profile } = useAuth();
  const { notify } = useToast();

  const currentMonthIso = getRiyadhMonthIso();
  const [selectedYear, setSelectedYear] = useState(String(getRiyadhYear()));
  const [selectedMonth, setSelectedMonth] = useState(currentMonthIso.slice(5, 7));
  const [selectedBranchId, setSelectedBranchId] = useState('all');

  const [reports, setReports] = useState<DailyReport[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setLoading(true);
    Promise.all([
      fetchReportsForUser(profile, { maxResults: 1000 }),
      fetchBranchesForUser(profile),
    ])
      .then(([repList, brList]) => {
        if (!active) return;
        setReports(repList);
        setBranches(brList);
      })
      .catch((err) => {
        if (active) notify('error', 'تعذر تحميل التقارير الشهرية', parseArabicError(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  const targetMonthKey = `${selectedYear}-${selectedMonth}`;

  // Previous month key for real growth calculation
  const prevMonthKey = useMemo(() => {
    const y = Number(selectedYear);
    const m = Number(selectedMonth);
    if (m === 1) return `${y - 1}-12`;
    return `${y}-${String(m - 1).padStart(2, '0')}`;
  }, [selectedYear, selectedMonth]);

  const monthReports = useMemo(() => {
    return reports.filter((r) => {
      if (r.reportMonth !== targetMonthKey) return false;
      if (selectedBranchId !== 'all' && r.branchId !== selectedBranchId) return false;
      return true;
    });
  }, [reports, targetMonthKey, selectedBranchId]);

  const prevMonthReports = useMemo(() => {
    return reports.filter((r) => {
      if (r.reportMonth !== prevMonthKey) return false;
      if (selectedBranchId !== 'all' && r.branchId !== selectedBranchId) return false;
      return true;
    });
  }, [reports, prevMonthKey, selectedBranchId]);

  const ledgerMap = useMemo(() => computeBranchCashLedger(reports), [reports]);

  const branchSummaryRows = useMemo(() => {
    const map = new Map<
      string,
      {
        branchId: string;
        branchName: string;
        count: number;
        cash: number;
        card: number;
        totalSales: number;
        expenses: number;
        netSales: number;
        deposit: number;
        latestDate: string;
        closingCarryover: number;
      }
    >();
    monthReports.forEach((r) => {
      const cur = map.get(r.branchId) || {
        branchId: r.branchId,
        branchName: r.branchName,
        count: 0,
        cash: 0,
        card: 0,
        totalSales: 0,
        expenses: 0,
        netSales: 0,
        deposit: 0,
        latestDate: '',
        closingCarryover: 0,
      };
      cur.count += 1;
      cur.cash += r.cashHalalas;
      cur.card += r.cardHalalas;
      cur.totalSales += r.totalSalesHalalas;
      cur.expenses += r.expensesHalalas;
      cur.netSales += r.netSalesHalalas;
      cur.deposit += r.depositHalalas;
      if (r.reportDate >= cur.latestDate) {
        cur.latestDate = r.reportDate;
        cur.closingCarryover =
          ledgerMap.get(r.reportId)?.carriedOverBalanceHalalas ??
          r.cashHalalas - r.expensesHalalas - r.depositHalalas;
      }
      map.set(r.branchId, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.totalSales - a.totalSales);
  }, [monthReports, ledgerMap]);

  const totals = useMemo(() => {
    const base = monthReports.reduce(
      (acc, r) => ({
        cash: acc.cash + r.cashHalalas,
        card: acc.card + r.cardHalalas,
        expenses: acc.expenses + r.expensesHalalas,
        deposit: acc.deposit + r.depositHalalas,
        totalSales: acc.totalSales + r.totalSalesHalalas,
        netSales: acc.netSales + r.netSalesHalalas,
      }),
      { cash: 0, card: 0, expenses: 0, deposit: 0, totalSales: 0, netSales: 0 },
    );
    const closingCarryover = branchSummaryRows.reduce((sum, row) => sum + row.closingCarryover, 0);
    return { ...base, closingCarryover };
  }, [monthReports, branchSummaryRows]);

  const prevTotalSales = useMemo(
    () => prevMonthReports.reduce((sum, r) => sum + r.totalSalesHalalas, 0),
    [prevMonthReports],
  );

  const growthPercent = useMemo(() => {
    if (prevTotalSales === 0) return null;
    return ((totals.totalSales - prevTotalSales) / prevTotalSales) * 100;
  }, [totals.totalSales, prevTotalSales]);

  const dailySeries = useMemo(() => {
    const map = new Map<string, { day: string; totalSales: number; netSales: number }>();
    monthReports.forEach((r) => {
      const day = r.reportDate.slice(8, 10);
      const cur = map.get(day) || { day, totalSales: 0, netSales: 0 };
      cur.totalSales += r.totalSalesHalalas / 100;
      cur.netSales += r.netSalesHalalas / 100;
      map.set(day, cur);
    });
    return Array.from(map.values())
      .sort((a, b) => a.day.localeCompare(b.day))
      .map((d) => ({
        ...d,
        totalSales: Number(d.totalSales.toFixed(2)),
        netSales: Number(d.netSales.toFixed(2)),
      }));
  }, [monthReports]);

  const availableYears = useMemo(() => {
    const set = new Set<number>([getRiyadhYear(), getRiyadhYear() - 1]);
    reports.forEach((r) => set.add(r.reportYear));
    return Array.from(set).sort((a, b) => b - a);
  }, [reports]);

  const monthArabicLabel = ARABIC_MONTHS.find((m) => m.value === selectedMonth)?.label || selectedMonth;
  const branchLabel =
    selectedBranchId === 'all'
      ? 'جميع الفروع'
      : branches.find((b) => b.branchId === selectedBranchId)?.branchName || 'فرع محدد';

  const exportPayload = {
    title: `التقرير المالي الشهري — ${monthArabicLabel} ${selectedYear}`,
    dateRangeLabel: `${monthArabicLabel} ${selectedYear}`,
    branchLabel,
    reports: monthReports,
    allReports: reports,
  };

  return (
    <div className="space-y-6">
      {/* Month / Year / Branch Controls */}
      <section className="flex flex-col gap-4 rounded-xl border border-[#E6E3DC] bg-white p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs font-medium text-[#161513]"
          >
            {ARABIC_MONTHS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className="rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 font-mono text-xs font-medium text-[#161513]"
          >
            {availableYears.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>

          {profile?.role === 'admin' && (
            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs font-medium text-[#161513]"
            >
              <option value="all">جميع الفروع</option>
              {branches.map((b) => (
                <option key={b.branchId} value={b.branchId}>
                  {b.branchName}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exporting || monthReports.length === 0}
            onClick={async () => {
              setExporting(true);
              try {
                await exportReportsToExcel(exportPayload);
                notify('success', 'تم تصدير التقرير الشهري إلى Excel');
              } catch (err) {
                notify('error', 'فشل التصدير', parseArabicError(err));
              } finally {
                setExporting(false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DC] px-3 py-2 text-xs font-medium text-[#111111] hover:bg-[#F6F5F2] disabled:opacity-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            disabled={exporting || monthReports.length === 0}
            onClick={async () => {
              setExporting(true);
              try {
                await exportReportsToCsv(exportPayload);
                notify('success', 'تم تصدير التقرير الشهري إلى CSV');
              } catch (err) {
                notify('error', 'فشل التصدير', parseArabicError(err));
              } finally {
                setExporting(false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DC] px-3 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            disabled={monthReports.length === 0}
            onClick={() => printReportsAsPdf(exportPayload)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#262421] disabled:opacity-50"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>طباعة / PDF</span>
          </button>
        </div>
      </section>

      {/* Monthly KPI Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: 'إجمالي المبيعات الشهرية',
            value: formatSARFromHalalas(totals.totalSales),
            sub:
              growthPercent !== null ? (
                <span
                  className={`inline-flex items-center gap-1 font-mono text-xs font-semibold ${
                    growthPercent >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                  }`}
                >
                  {growthPercent >= 0 ? (
                    <TrendingUp className="h-3.5 w-3.5" />
                  ) : (
                    <TrendingDown className="h-3.5 w-3.5" />
                  )}
                  {growthPercent >= 0 ? '+' : ''}
                  {growthPercent.toFixed(1)}% عن الشهر السابق
                </span>
              ) : (
                <span className="text-xs text-[#6E6A63]">لا توجد بيانات للشهر السابق للمقارنة</span>
              ),
          },
          {
            label: 'صافي المبيعات الشهرية',
            value: formatSARFromHalalas(totals.netSales),
            sub: (
              <span className="text-xs text-[#6E6A63]">
                المصروفات: <span className="font-mono" dir="ltr">{formatSARFromHalalas(totals.expenses)}</span>
              </span>
            ),
          },
          {
            label: 'توزيع التحصيل (كاش / شبكة)',
            value: formatSARFromHalalas(totals.cash),
            sub: (
              <span className="text-xs text-[#6E6A63]">
                الشبكة: <span className="font-mono font-medium text-[#262421]" dir="ltr">{formatSARFromHalalas(totals.card)}</span>
              </span>
            ),
          },
          {
            label: 'الإيداعات الشهرية والرصيد المرحّل',
            value: formatSARFromHalalas(totals.deposit),
            sub: (
              <span
                className={`font-mono text-xs font-medium ${
                  totals.closingCarryover > 0
                    ? 'text-[#8F7748]'
                    : totals.closingCarryover < 0
                      ? 'text-[#B91C1C]'
                      : 'text-[#15803D]'
                }`}
              >
                {totals.closingCarryover === 0
                  ? 'كامل الرصيد مودع بنهاية الشهر'
                  : `الرصيد المرحّل: ${formatSARFromHalalas(totals.closingCarryover)}`}
              </span>
            ),
          },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-[#E6E3DC] bg-white p-5">
            <p className="text-xs font-medium text-[#6E6A63]">{card.label}</p>
            <p className="mt-2 font-mono text-xl font-bold text-[#111111] tabular-nums" dir="ltr">
              {loading ? '...' : card.value}
            </p>
            <div className="mt-2">{card.sub}</div>
          </div>
        ))}
      </section>

      {/* Charts */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-7">
          <h3 className="text-sm font-bold text-[#161513]">الأداء اليومي خلال شهر {monthArabicLabel} {selectedYear}</h3>
          {dailySeries.length === 0 ? (
            <div className="mt-4 flex h-64 items-center justify-center rounded-lg bg-[#F6F5F2] text-xs text-[#6E6A63]">
              لا توجد تقارير مسجلة لهذا الشهر.
            </div>
          ) : (
            <div className="mt-4 h-72 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={dailySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E3DC" />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#6E6A63' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#6E6A63' }} />
                  <Tooltip
                    formatter={(v: unknown) => [`${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س`]}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Line type="monotone" dataKey="totalSales" name="إجمالي المبيعات" stroke="#111111" strokeWidth={2.5} dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="netSales" name="صافي المبيعات" stroke="#C6B697" strokeWidth={2} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-5">
          <h3 className="text-sm font-bold text-[#161513]">مقارنة المبيعات الشهرية حسب الفرع</h3>
          {branchSummaryRows.length === 0 ? (
            <div className="mt-4 flex h-64 items-center justify-center rounded-lg bg-[#F6F5F2] text-xs text-[#6E6A63]">
              لا توجد بيانات للمقارنة.
            </div>
          ) : (
            <div className="mt-4 h-72 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={branchSummaryRows.map((b) => ({
                    name: b.branchName,
                    total: Number((b.totalSales / 100).toFixed(2)),
                    net: Number((b.netSales / 100).toFixed(2)),
                  }))}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E3DC" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#6E6A63' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#6E6A63' }} />
                  <Tooltip
                    formatter={(v: unknown) => [`${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س`]}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="total" name="إجمالي المبيعات" fill="#111111" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="net" name="صافي المبيعات" fill="#262421" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Financial Summary Table by Branch */}
      <section className="overflow-hidden rounded-xl border border-[#E6E3DC] bg-white">
        <div className="border-b border-[#E6E3DC] px-5 py-4">
          <h3 className="text-sm font-bold text-[#161513]">
            الملخص المالي الشهري حسب الفرع — {monthArabicLabel} {selectedYear}
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-right text-xs">
            <thead>
              <tr className="border-b border-[#E6E3DC] bg-[#F6F5F2] text-[#6E6A63]">
                <th className="px-4 py-3 font-semibold">الفرع</th>
                <th className="px-3 py-3 font-semibold">عدد التقارير</th>
                <th className="px-3 py-3 font-semibold">الكاش</th>
                <th className="px-3 py-3 font-semibold">الشبكة</th>
                <th className="px-3 py-3 font-semibold">إجمالي المبيعات</th>
                <th className="px-3 py-3 font-semibold">المصروفات</th>
                <th className="px-3 py-3 font-semibold">صافي المبيعات</th>
                <th className="px-3 py-3 font-semibold">الإيداعات</th>
                <th className="px-4 py-3 font-semibold">الرصيد المرحّل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E3DC]">
              {branchSummaryRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-[#6E6A63]">
                    لا توجد تقارير مسجلة خلال شهر {monthArabicLabel} {selectedYear}.
                  </td>
                </tr>
              ) : (
                branchSummaryRows.map((row) => (
                  <tr key={row.branchId} className="hover:bg-[#F6F5F2]/70">
                    <td className="px-4 py-3 font-semibold text-[#161513]">{row.branchName}</td>
                    <td className="px-3 py-3 font-mono text-[#6E6A63]">{row.count}</td>
                    <td className="px-3 py-3 font-mono tabular-nums" dir="ltr">{formatSARFromHalalas(row.cash, false)}</td>
                    <td className="px-3 py-3 font-mono tabular-nums" dir="ltr">{formatSARFromHalalas(row.card, false)}</td>
                    <td className="px-3 py-3 font-mono font-bold text-[#111111] tabular-nums" dir="ltr">{formatSARFromHalalas(row.totalSales, false)}</td>
                    <td className="px-3 py-3 font-mono text-[#B45309] tabular-nums" dir="ltr">{formatSARFromHalalas(row.expenses, false)}</td>
                    <td className="px-3 py-3 font-mono font-bold text-[#15803D] tabular-nums" dir="ltr">{formatSARFromHalalas(row.netSales, false)}</td>
                    <td className="px-3 py-3 font-mono tabular-nums" dir="ltr">{formatSARFromHalalas(row.deposit, false)}</td>
                    <td
                      className={`px-4 py-3 font-mono tabular-nums ${
                        row.closingCarryover > 0
                          ? 'font-bold text-[#8F7748]'
                          : row.closingCarryover < 0
                            ? 'font-bold text-[#B91C1C]'
                            : 'text-[#15803D]'
                      }`}
                      dir="ltr"
                    >
                      {formatSARFromHalalas(row.closingCarryover, false)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
