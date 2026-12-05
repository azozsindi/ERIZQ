import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Edit3,
  FileCheck2,
  FileSpreadsheet,
  Printer,
  Target,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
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
  MonthlyClosingBranchRow,
  printMonthlyClosingPdf,
  printReportsAsPdf,
} from '../services/exportService';
import { parseArabicError } from '../services/firestoreError';
import { fetchReportsForUser } from '../services/reportService';
import {
  fetchMonthlyTargets,
  getMonthProgressInfo,
  getPreviousMonthKey,
  saveMonthlyTargetsBatch,
} from '../services/targetService';
import { Branch, DailyReport } from '../types/erizq';
import {
  ARABIC_MONTHS,
  computeBranchCashLedger,
  formatSARFromHalalas,
  getCarryoverBeforeDate,
  getRiyadhMonthIso,
  getRiyadhYear,
  parseMoneyToHalalas,
} from '../utils/finance';

function formatMonthArabic(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  const label = ARABIC_MONTHS.find((item) => item.value === m)?.label || m;
  return `${label} ${y}`;
}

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

  // Monthly branch sales targets (branchId -> halalas)
  const [targetsByBranch, setTargetsByBranch] = useState<Record<string, number>>({});
  const [prevMonthTargets, setPrevMonthTargets] = useState<Record<string, number>>({});
  const [editingTargets, setEditingTargets] = useState(false);
  const [draftTargets, setDraftTargets] = useState<Record<string, string>>({});
  const [savingTargets, setSavingTargets] = useState(false);

  const isAdmin = profile?.role === 'admin';
  const targetMonthKey = `${selectedYear}-${selectedMonth}`;
  const prevMonthKey = useMemo(() => getPreviousMonthKey(targetMonthKey), [targetMonthKey]);
  const monthProgress = useMemo(() => getMonthProgressInfo(targetMonthKey), [targetMonthKey]);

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

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setEditingTargets(false);
    Promise.all([
      fetchMonthlyTargets(profile, targetMonthKey),
      isAdmin ? fetchMonthlyTargets(profile, prevMonthKey) : Promise.resolve({}),
    ])
      .then(([currTargets, prevTargets]) => {
        if (!active) return;
        setTargetsByBranch(currTargets);
        setPrevMonthTargets(prevTargets);
      })
      .catch(() => {
        // fallback already handled inside targetService
      });
    return () => {
      active = false;
    };
  }, [profile, targetMonthKey, prevMonthKey, isAdmin]);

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

  // Pre-group all reports by branchId for opening carryover calculation
  const reportsByBranchAll = useMemo(() => {
    const map = new Map<string, DailyReport[]>();
    reports.forEach((r) => {
      const list = map.get(r.branchId);
      if (list) list.push(r);
      else map.set(r.branchId, [r]);
    });
    return map;
  }, [reports]);

  const prevSalesByBranch = useMemo(() => {
    const map = new Map<string, number>();
    reports
      .filter((r) => r.reportMonth === prevMonthKey)
      .forEach((r) => {
        map.set(r.branchId, (map.get(r.branchId) || 0) + r.totalSalesHalalas);
      });
    return map;
  }, [reports, prevMonthKey]);

  // Unified branch closing summary rows (includes every active branch in scope, or branch with reports in this month)
  const branchClosingRows = useMemo<MonthlyClosingBranchRow[]>(() => {
    const monthStartIso = `${targetMonthKey}-01`;
    const activeBranchesInScope = branches.filter((b) => {
      if (selectedBranchId !== 'all' && b.branchId !== selectedBranchId) return false;
      return b.status === 'active';
    });

    const branchMetaMap = new Map<string, string>();
    activeBranchesInScope.forEach((b) => branchMetaMap.set(b.branchId, b.branchName));
    monthReports.forEach((r) => {
      if (!branchMetaMap.has(r.branchId)) branchMetaMap.set(r.branchId, r.branchName);
    });

    const agg = new Map<
      string,
      {
        count: number;
        cash: number;
        card: number;
        totalSales: number;
        expenses: number;
        netSales: number;
        deposit: number;
        latestDate: string;
        closingCarryover: number | null;
      }
    >();

    monthReports.forEach((r) => {
      const cur = agg.get(r.branchId) || {
        count: 0,
        cash: 0,
        card: 0,
        totalSales: 0,
        expenses: 0,
        netSales: 0,
        deposit: 0,
        latestDate: '',
        closingCarryover: null,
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
      agg.set(r.branchId, cur);
    });

    const rows: MonthlyClosingBranchRow[] = [];
    branchMetaMap.forEach((branchName, branchId) => {
      const allBranchReps = reportsByBranchAll.get(branchId) || [];
      const openingCarryoverHalalas = getCarryoverBeforeDate(allBranchReps, monthStartIso).previousCashBalanceHalalas;
      const cur = agg.get(branchId);
      const closingCarryoverHalalas =
        cur && cur.closingCarryover !== null ? cur.closingCarryover : openingCarryoverHalalas;

      rows.push({
        branchId,
        branchName,
        reportCount: cur?.count ?? 0,
        openingCarryoverHalalas,
        cashHalalas: cur?.cash ?? 0,
        cardHalalas: cur?.card ?? 0,
        totalSalesHalalas: cur?.totalSales ?? 0,
        targetHalalas: targetsByBranch[branchId] ?? 0,
        expensesHalalas: cur?.expenses ?? 0,
        netSalesHalalas: cur?.netSales ?? 0,
        depositHalalas: cur?.deposit ?? 0,
        closingCarryoverHalalas,
        prevMonthSalesHalalas: prevSalesByBranch.get(branchId) ?? 0,
      });
    });

    return rows.sort((a, b) => b.totalSalesHalalas - a.totalSalesHalalas || a.branchName.localeCompare(b.branchName, 'ar'));
  }, [
    branches,
    monthReports,
    selectedBranchId,
    targetMonthKey,
    ledgerMap,
    reportsByBranchAll,
    targetsByBranch,
    prevSalesByBranch,
  ]);

  const totals = useMemo(() => {
    return branchClosingRows.reduce(
      (acc, row) => ({
        reportCount: acc.reportCount + row.reportCount,
        openingCarryoverHalalas: acc.openingCarryoverHalalas + row.openingCarryoverHalalas,
        cashHalalas: acc.cashHalalas + row.cashHalalas,
        cardHalalas: acc.cardHalalas + row.cardHalalas,
        totalSalesHalalas: acc.totalSalesHalalas + row.totalSalesHalalas,
        targetHalalas: acc.targetHalalas + row.targetHalalas,
        expensesHalalas: acc.expensesHalalas + row.expensesHalalas,
        netSalesHalalas: acc.netSalesHalalas + row.netSalesHalalas,
        depositHalalas: acc.depositHalalas + row.depositHalalas,
        closingCarryoverHalalas: acc.closingCarryoverHalalas + row.closingCarryoverHalalas,
      }),
      {
        reportCount: 0,
        openingCarryoverHalalas: 0,
        cashHalalas: 0,
        cardHalalas: 0,
        totalSalesHalalas: 0,
        targetHalalas: 0,
        expensesHalalas: 0,
        netSalesHalalas: 0,
        depositHalalas: 0,
        closingCarryoverHalalas: 0,
      },
    );
  }, [branchClosingRows]);

  const prevTotals = useMemo(() => {
    return prevMonthReports.reduce(
      (acc, r) => ({
        cashHalalas: acc.cashHalalas + r.cashHalalas,
        cardHalalas: acc.cardHalalas + r.cardHalalas,
        totalSalesHalalas: acc.totalSalesHalalas + r.totalSalesHalalas,
        expensesHalalas: acc.expensesHalalas + r.expensesHalalas,
        depositHalalas: acc.depositHalalas + r.depositHalalas,
      }),
      {
        cashHalalas: 0,
        cardHalalas: 0,
        totalSalesHalalas: 0,
        expensesHalalas: 0,
        depositHalalas: 0,
      },
    );
  }, [prevMonthReports]);

  const growthPercent = useMemo(() => {
    if (prevTotals.totalSalesHalalas === 0) return null;
    return ((totals.totalSalesHalalas - prevTotals.totalSalesHalalas) / prevTotals.totalSalesHalalas) * 100;
  }, [totals.totalSalesHalalas, prevTotals.totalSalesHalalas]);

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
  const fullMonthLabel = `${monthArabicLabel} ${selectedYear}`;
  const prevMonthFullLabel = formatMonthArabic(prevMonthKey);
  const branchLabel =
    selectedBranchId === 'all'
      ? 'جميع الفروع'
      : branches.find((b) => b.branchId === selectedBranchId)?.branchName || 'فرع محدد';

  // Target KPI math
  const overallTargetPct =
    totals.targetHalalas > 0 ? (totals.totalSalesHalalas / totals.targetHalalas) * 100 : null;
  const remainingTargetHalalas = Math.max(0, totals.targetHalalas - totals.totalSalesHalalas);
  const surplusTargetHalalas = Math.max(0, totals.totalSalesHalalas - totals.targetHalalas);
  const requiredDailyHalalas =
    monthProgress.remainingDays > 0 && remainingTargetHalalas > 0
      ? Math.round(remainingTargetHalalas / monthProgress.remainingDays)
      : 0;
  const projectedMonthSalesHalalas =
    monthProgress.isCurrentMonth && monthProgress.elapsedDays > 0
      ? Math.round((totals.totalSalesHalalas / monthProgress.elapsedDays) * monthProgress.totalDays)
      : totals.totalSalesHalalas;

  const hasPrevMonthTargets = Object.values(prevMonthTargets).some((v) => v > 0);

  const openTargetsEditor = () => {
    const initial: Record<string, string> = {};
    branches
      .filter((b) => b.status === 'active')
      .forEach((b) => {
        const currentHalalas = targetsByBranch[b.branchId] || 0;
        initial[b.branchId] = currentHalalas > 0 ? String(currentHalalas / 100) : '';
      });
    setDraftTargets(initial);
    setEditingTargets(true);
  };

  const handleCopyPreviousTargets = () => {
    const copied: Record<string, string> = {};
    branches
      .filter((b) => b.status === 'active')
      .forEach((b) => {
        const prevVal = prevMonthTargets[b.branchId] || 0;
        copied[b.branchId] = prevVal > 0 ? String(prevVal / 100) : '';
      });
    setDraftTargets(copied);
    setEditingTargets(true);
    notify('info', `تم نسخ أهداف ${prevMonthFullLabel} — اضغط «حفظ الأهداف» للاعتماد`);
  };

  const handleSaveTargets = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSavingTargets(true);
    try {
      const nextMap: Record<string, number> = { ...targetsByBranch };
      Object.entries(draftTargets).forEach(([branchId, raw]) => {
        const halalas = parseMoneyToHalalas(raw);
        if (halalas > 0) nextMap[branchId] = halalas;
        else delete nextMap[branchId];
      });
      const saved = await saveMonthlyTargetsBatch(
        profile,
        targetMonthKey,
        branches,
        targetsByBranch,
        nextMap,
      );
      setTargetsByBranch(saved);
      setEditingTargets(false);
      notify('success', `تم حفظ أهداف المبيعات لشهر ${fullMonthLabel}`);
    } catch (err) {
      notify('error', 'تعذر حفظ الأهداف الشهرية', parseArabicError(err));
    } finally {
      setSavingTargets(false);
    }
  };

  const exportPayload = {
    title: `التقرير المالي الشهري — ${fullMonthLabel}`,
    dateRangeLabel: fullMonthLabel,
    branchLabel,
    reports: monthReports,
    allReports: reports,
  };

  const handleOpenClosingReport = () => {
    printMonthlyClosingPdf({
      monthKey: targetMonthKey,
      monthLabel: fullMonthLabel,
      prevMonthLabel: prevMonthFullLabel,
      branchScopeLabel: branchLabel,
      rows: branchClosingRows,
      totals,
      prevTotals,
    });
  };

  const activeBranchesForEditor = useMemo(
    () =>
      branches.filter(
        (b) => b.status === 'active' && (selectedBranchId === 'all' || b.branchId === selectedBranchId),
      ),
    [branches, selectedBranchId],
  );

  return (
    <div className="space-y-6">
      {/* Month / Year / Branch Controls + Accountant Closing Report CTA */}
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

          {isAdmin && (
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
            disabled={loading || branchClosingRows.length === 0}
            onClick={handleOpenClosingReport}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#111111] px-4 py-2 text-xs font-bold text-[#EAE6DF] transition-colors hover:bg-[#262421] disabled:opacity-50 whitespace-nowrap"
          >
            <FileCheck2 className="h-3.5 w-3.5 text-[#C6B697]" />
            <span>تقرير الإغلاق الشهري (للمحاسب)</span>
          </button>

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
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E6E3DC] px-3 py-2 text-xs font-medium text-[#111111] hover:bg-[#F6F5F2] disabled:opacity-50 whitespace-nowrap"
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
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E6E3DC] px-3 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2] disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            disabled={monthReports.length === 0}
            onClick={() => printReportsAsPdf(exportPayload)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E6E3DC] px-3 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2] disabled:opacity-50 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>التفاصيل PDF</span>
          </button>
        </div>
      </section>

      {/* Monthly KPI Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: 'إجمالي المبيعات الشهرية',
            value: formatSARFromHalalas(totals.totalSalesHalalas),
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
                  {growthPercent.toFixed(1)}% عن {prevMonthFullLabel}
                </span>
              ) : (
                <span className="text-xs text-[#6E6A63]">لا توجد بيانات في {prevMonthFullLabel}</span>
              ),
          },
          {
            label: 'صافي المبيعات الشهرية',
            value: formatSARFromHalalas(totals.netSalesHalalas),
            sub: (
              <span className="text-xs text-[#6E6A63]">
                المصروفات:{' '}
                <span className="font-mono tabular-nums" dir="ltr">
                  {formatSARFromHalalas(totals.expensesHalalas)}
                </span>
              </span>
            ),
          },
          {
            label: 'توزيع التحصيل (كاش / شبكة)',
            value: formatSARFromHalalas(totals.cashHalalas),
            sub: (
              <span className="text-xs text-[#6E6A63]">
                الشبكة:{' '}
                <span className="font-mono font-medium text-[#262421] tabular-nums" dir="ltr">
                  {formatSARFromHalalas(totals.cardHalalas)}
                </span>
              </span>
            ),
          },
          {
            label: 'الإيداعات والرصيد المرحّل للتالي',
            value: formatSARFromHalalas(totals.depositHalalas),
            sub: (
              <span
                className={`font-mono text-xs font-medium tabular-nums ${
                  totals.closingCarryoverHalalas > 0
                    ? 'text-[#8F7748]'
                    : totals.closingCarryoverHalalas < 0
                      ? 'text-[#B91C1C]'
                      : 'text-[#15803D]'
                }`}
              >
                {totals.closingCarryoverHalalas === 0
                  ? 'كامل الأرصدة النقدية مودعة'
                  : `الرصيد المرحّل: ${formatSARFromHalalas(totals.closingCarryoverHalalas)}`}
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

      {/* ==================== MONTHLY SALES TARGETS SECTION (ADMIN) ==================== */}
      {isAdmin && (
        <section className="rounded-xl border border-[#E6E3DC] bg-white p-5">
          <div className="flex flex-col gap-3 border-b border-[#E6E3DC] pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4 text-[#8F7748]" />
                <h3 className="text-sm font-bold text-[#161513]">
                  أهداف المبيعات الشهرية للفروع — {fullMonthLabel}
                </h3>
              </div>
              <p className="mt-1 text-xs text-[#6E6A63]">
                {monthProgress.isCurrentMonth
                  ? `اليوم ${monthProgress.elapsedDays} من ${monthProgress.totalDays} · المتبقي ${monthProgress.remainingDays} يوماً · وتيرة الشهر المتوقعة ${monthProgress.expectedPacePct.toFixed(0)}%`
                  : monthProgress.isPastMonth
                    ? `تقييم الإنجاز النهائي لشهر ${fullMonthLabel} (${monthProgress.totalDays} يوماً)`
                    : `تخطيط أهداف شهر ${fullMonthLabel}`}
              </p>
            </div>

            {!editingTargets && (
              <div className="flex flex-wrap items-center gap-2">
                {hasPrevMonthTargets && totals.targetHalalas === 0 && (
                  <button
                    type="button"
                    onClick={handleCopyPreviousTargets}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#DFD8CA] bg-[#FAF7F0] px-3 py-1.5 text-xs font-semibold text-[#8F7748] transition-colors hover:bg-[#F3ECE0] whitespace-nowrap"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>نسخ أهداف {prevMonthFullLabel}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={openTargetsEditor}
                  disabled={activeBranchesForEditor.length === 0}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111111] transition-colors hover:bg-[#F6F5F2] disabled:opacity-50 whitespace-nowrap"
                >
                  <Edit3 className="h-3.5 w-3.5 text-[#8F7748]" />
                  <span>{totals.targetHalalas > 0 ? 'تعديل الأهداف' : 'تحديد أهداف الفروع'}</span>
                </button>
              </div>
            )}
          </div>

          {editingTargets ? (
            <form onSubmit={handleSaveTargets} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {activeBranchesForEditor.map((branch) => {
                  const prevVal = prevMonthTargets[branch.branchId] || 0;
                  return (
                    <div
                      key={branch.branchId}
                      className="rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`target-${branch.branchId}`}
                          className="text-xs font-bold text-[#161513]"
                        >
                          {branch.branchName}
                        </label>
                        {prevVal > 0 && (
                          <span className="font-mono text-[10px] text-[#6E6A63]" dir="ltr">
                            السابق: {formatSARFromHalalas(prevVal, false)}
                          </span>
                        )}
                      </div>
                      <div className="relative mt-2">
                        <input
                          id={`target-${branch.branchId}`}
                          type="number"
                          min="0"
                          step="any"
                          inputMode="decimal"
                          placeholder="0.00"
                          value={draftTargets[branch.branchId] ?? ''}
                          onChange={(e) =>
                            setDraftTargets((prev) => ({
                              ...prev,
                              [branch.branchId]: e.target.value,
                            }))
                          }
                          className="w-full rounded-lg border border-[#DFD8CA] bg-white px-3 py-2 pl-12 font-mono text-sm font-semibold text-[#111111] tabular-nums focus:border-[#111111] focus:outline-none"
                          dir="ltr"
                        />
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[11px] font-medium text-[#6E6A63]">
                          ر.س
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E6E3DC] pt-4">
                <div className="text-xs text-[#6E6A63]">
                  إجمالي الأهداف المدخلة:{' '}
                  <span className="font-mono font-bold text-[#111111] tabular-nums" dir="ltr">
                    {formatSARFromHalalas(
                      Object.values(draftTargets).reduce((s, v) => s + parseMoneyToHalalas(v), 0),
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingTargets(false)}
                    disabled={savingTargets}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E6E3DC] px-3.5 py-2 text-xs font-medium text-[#6E6A63] hover:bg-[#F6F5F2]"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>إلغاء</span>
                  </button>
                  <button
                    type="submit"
                    disabled={savingTargets}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#111111] px-4 py-2 text-xs font-bold text-[#EAE6DF] hover:bg-[#262421] disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5 text-[#C6B697]" />
                    <span>{savingTargets ? 'جاري الحفظ...' : 'حفظ الأهداف'}</span>
                  </button>
                </div>
              </div>
            </form>
          ) : totals.targetHalalas === 0 ? (
            <div className="mt-4 flex flex-col items-center justify-between gap-3 rounded-lg bg-[#F6F5F2] px-5 py-6 text-center sm:flex-row sm:text-right">
              <div>
                <p className="text-xs font-semibold text-[#161513]">
                  لم يتم تحديد أهداف مبيعات لشهر {fullMonthLabel} بعد
                </p>
                <p className="mt-1 text-xs text-[#6E6A63]">
                  حدّد الهدف الشهري لكل فرع لمتابعة نسبة الإنجاز يومياً، المتوسط اليومي المطلوب، وتضمينها في تقرير الإغلاق الشهري.
                </p>
              </div>
              <button
                type="button"
                onClick={openTargetsEditor}
                disabled={activeBranchesForEditor.length === 0}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#111111] px-4 py-2 text-xs font-semibold text-[#EAE6DF] hover:bg-[#262421] disabled:opacity-50 whitespace-nowrap"
              >
                <Target className="h-3.5 w-3.5 text-[#C6B697]" />
                <span>تحديد الأهداف الآن</span>
              </button>
            </div>
          ) : (
            <div className="mt-4 space-y-5">
              {/* Overall Target Achievement Bar & Forecast Strip */}
              <div className="grid grid-cols-1 gap-4 rounded-xl bg-[#FAF8F4] p-4 lg:grid-cols-12 lg:items-center">
                <div className="lg:col-span-5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-[#6E6A63]">نسبة الإنجاز الإجمالية</span>
                    <span className="font-mono text-lg font-bold text-[#111111] tabular-nums">
                      {overallTargetPct !== null ? `${overallTargetPct.toFixed(1)}%` : '0%'}
                    </span>
                  </div>
                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#EAE6DF]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        (overallTargetPct ?? 0) >= 100
                          ? 'bg-[#15803D]'
                          : (overallTargetPct ?? 0) >= monthProgress.expectedPacePct * 0.9
                            ? 'bg-[#111111]'
                            : 'bg-[#8F7748]'
                      }`}
                      style={{ width: `${Math.min(100, overallTargetPct ?? 0)}%` }}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-[#6E6A63]">
                    <span>
                      المحقق:{' '}
                      <strong className="font-mono text-[#111111] tabular-nums" dir="ltr">
                        {formatSARFromHalalas(totals.totalSalesHalalas)}
                      </strong>
                    </span>
                    <span>
                      الهدف:{' '}
                      <strong className="font-mono text-[#111111] tabular-nums" dir="ltr">
                        {formatSARFromHalalas(totals.targetHalalas)}
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 border-t border-[#E6E3DC] pt-3 sm:grid-cols-3 lg:col-span-7 lg:border-t-0 lg:border-r lg:pr-4 lg:pt-0">
                  <div>
                    <p className="text-[11px] text-[#6E6A63]">
                      {surplusTargetHalalas > 0 ? 'فائض عن الهدف' : 'المتبقي للهدف'}
                    </p>
                    <p
                      className={`mt-1 font-mono text-sm font-bold tabular-nums ${
                        surplusTargetHalalas > 0 ? 'text-[#15803D]' : 'text-[#111111]'
                      }`}
                      dir="ltr"
                    >
                      {surplusTargetHalalas > 0
                        ? `+${formatSARFromHalalas(surplusTargetHalalas)}`
                        : formatSARFromHalalas(remainingTargetHalalas)}
                    </p>
                  </div>

                  <div>
                    <p className="text-[11px] text-[#6E6A63]">المطلوب يومياً</p>
                    <p className="mt-1 font-mono text-sm font-bold text-[#8F7748] tabular-nums" dir="ltr">
                      {requiredDailyHalalas > 0 ? formatSARFromHalalas(requiredDailyHalalas) : '—'}
                    </p>
                    <p className="mt-0.5 text-[10px] text-[#6E6A63]">
                      {monthProgress.remainingDays > 0
                        ? `خلال ${monthProgress.remainingDays} يوماً متبقياً`
                        : 'انتهى الشهر'}
                    </p>
                  </div>

                  <div className="col-span-2 sm:col-span-1">
                    <p className="text-[11px] text-[#6E6A63]">
                      {monthProgress.isCurrentMonth ? 'التوقع بنهاية الشهر' : 'المحقق النهائي'}
                    </p>
                    <p className="mt-1 font-mono text-sm font-bold text-[#161513] tabular-nums" dir="ltr">
                      {formatSARFromHalalas(projectedMonthSalesHalalas)}
                    </p>
                    <p className="mt-0.5 text-[10px] text-[#6E6A63]">
                      {totals.targetHalalas > 0
                        ? `${((projectedMonthSalesHalalas / totals.targetHalalas) * 100).toFixed(0)}% من الهدف`
                        : '—'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Per-Branch Target Progress List */}
              <div className="divide-y divide-[#E6E3DC]">
                {branchClosingRows.map((row) => {
                  const pct =
                    row.targetHalalas > 0 ? (row.totalSalesHalalas / row.targetHalalas) * 100 : null;
                  const diff = row.totalSalesHalalas - row.targetHalalas;
                  const statusInfo =
                    pct === null
                      ? { label: 'بدون هدف محدد', color: 'text-[#6E6A63]' }
                      : pct >= 100
                        ? { label: 'تم تحقيق الهدف', color: 'text-[#15803D]' }
                        : pct >= monthProgress.expectedPacePct * 0.9
                          ? { label: 'على المسار', color: 'text-[#111111]' }
                          : { label: 'أقل من الوتيرة المتوقعة', color: 'text-[#B45309]' };

                  return (
                    <div
                      key={row.branchId}
                      className="flex flex-col gap-2 py-3.5 first:pt-1 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-[#161513]">{row.branchName}</span>
                            <span className="text-[#BDB7AC]" aria-hidden="true">
                              ·
                            </span>
                            <span className={`font-semibold ${statusInfo.color}`}>{statusInfo.label}</span>
                          </div>
                          <div className="font-mono text-xs tabular-nums" dir="ltr">
                            <span className="font-bold text-[#111111]">
                              {formatSARFromHalalas(row.totalSalesHalalas, false)}
                            </span>
                            {row.targetHalalas > 0 && (
                              <span className="text-[#6E6A63]">
                                {' '}
                                / {formatSARFromHalalas(row.targetHalalas)}
                              </span>
                            )}
                          </div>
                        </div>

                        {pct !== null && (
                          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#F6F5F2]">
                            <div
                              className={`h-full rounded-full ${
                                pct >= 100
                                  ? 'bg-[#15803D]'
                                  : pct >= monthProgress.expectedPacePct * 0.9
                                    ? 'bg-[#111111]'
                                    : 'bg-[#C6B697]'
                              }`}
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center justify-between gap-4 text-xs sm:w-44 sm:justify-end">
                        <span className="font-mono font-bold text-[#111111] tabular-nums">
                          {pct !== null ? `${pct.toFixed(1)}%` : '—'}
                        </span>
                        {row.targetHalalas > 0 && (
                          <span
                            className={`font-mono text-[11px] tabular-nums ${
                              diff >= 0 ? 'font-semibold text-[#15803D]' : 'text-[#6E6A63]'
                            }`}
                            dir="ltr"
                          >
                            {diff >= 0
                              ? `+${formatSARFromHalalas(diff, false)}`
                              : `متبقي ${formatSARFromHalalas(Math.abs(diff), false)}`}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Charts */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-7">
          <h3 className="text-sm font-bold text-[#161513]">الأداء اليومي خلال شهر {fullMonthLabel}</h3>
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
                    formatter={(v: unknown) => [
                      `${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س`,
                    ]}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Line
                    type="monotone"
                    dataKey="totalSales"
                    name="إجمالي المبيعات"
                    stroke="#111111"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="netSales"
                    name="صافي المبيعات"
                    stroke="#C6B697"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-5">
          <h3 className="text-sm font-bold text-[#161513]">
            {totals.targetHalalas > 0
              ? 'المبيعات المحققة مقابل الهدف حسب الفرع'
              : 'مقارنة المبيعات الشهرية حسب الفرع'}
          </h3>
          {branchClosingRows.length === 0 ? (
            <div className="mt-4 flex h-64 items-center justify-center rounded-lg bg-[#F6F5F2] text-xs text-[#6E6A63]">
              لا توجد بيانات للمقارنة.
            </div>
          ) : (
            <div className="mt-4 h-72 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={branchClosingRows.map((b) => ({
                    name: b.branchName,
                    total: Number((b.totalSalesHalalas / 100).toFixed(2)),
                    secondary:
                      totals.targetHalalas > 0
                        ? Number((b.targetHalalas / 100).toFixed(2))
                        : Number((b.prevMonthSalesHalalas / 100).toFixed(2)),
                  }))}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E3DC" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#6E6A63' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#6E6A63' }} />
                  <Tooltip
                    formatter={(v: unknown) => [
                      `${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س`,
                    ]}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="total" name="مبيعات الشهر" fill="#111111" radius={[4, 4, 0, 0]} />
                  <Bar
                    dataKey="secondary"
                    name={totals.targetHalalas > 0 ? 'الهدف الشهري' : `مبيعات ${prevMonthFullLabel}`}
                    fill="#C6B697"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Official Monthly Closing Summary Table by Branch */}
      <section className="overflow-hidden rounded-xl border border-[#E6E3DC] bg-white">
        <div className="flex flex-col gap-2 border-b border-[#E6E3DC] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#161513]">
              جدول الإغلاق المالي الشهري حسب الفرع — {fullMonthLabel}
            </h3>
            <p className="mt-0.5 text-xs text-[#6E6A63]">
              يعرض الرصيد الافتتاحي المرحّل من الشهر السابق، إجمالي المبيعات ونسبة النمو، الهدف، المصروفات، الإيداعات، والرصيد المرحّل للشهر القادم.
            </p>
          </div>
          <button
            type="button"
            disabled={loading || branchClosingRows.length === 0}
            onClick={handleOpenClosingReport}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#DFD8CA] bg-[#FAF7F0] px-3 py-1.5 text-xs font-semibold text-[#111111] hover:bg-[#F3ECE0] disabled:opacity-50 whitespace-nowrap"
          >
            <FileCheck2 className="h-3.5 w-3.5 text-[#8F7748]" />
            <span>معاينة وطباعة الإغلاق</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1060px] text-right text-xs">
            <thead>
              <tr className="border-b border-[#E6E3DC] bg-[#F6F5F2] text-[#6E6A63]">
                <th className="px-4 py-3 font-semibold">الفرع</th>
                <th className="px-3 py-3 font-semibold">الأيام</th>
                <th className="px-3 py-3 font-semibold">الرصيد الافتتاحي</th>
                <th className="px-3 py-3 font-semibold">الكاش</th>
                <th className="px-3 py-3 font-semibold">الشبكة</th>
                <th className="px-3 py-3 font-semibold">إجمالي المبيعات</th>
                <th className="px-3 py-3 font-semibold">عن الشهر السابق</th>
                <th className="px-3 py-3 font-semibold">الهدف / الإنجاز</th>
                <th className="px-3 py-3 font-semibold">المصروفات</th>
                <th className="px-3 py-3 font-semibold">الإيداعات</th>
                <th className="px-4 py-3 font-semibold">المرحّل للشهر التالي</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E3DC]">
              {branchClosingRows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-[#6E6A63]">
                    لا توجد بيانات فروع مسجلة خلال شهر {fullMonthLabel}.
                  </td>
                </tr>
              ) : (
                branchClosingRows.map((row) => {
                  const rowGrowth =
                    row.prevMonthSalesHalalas > 0
                      ? ((row.totalSalesHalalas - row.prevMonthSalesHalalas) / row.prevMonthSalesHalalas) * 100
                      : null;
                  const rowAch =
                    row.targetHalalas > 0 ? (row.totalSalesHalalas / row.targetHalalas) * 100 : null;

                  return (
                    <tr key={row.branchId} className="hover:bg-[#F6F5F2]/70">
                      <td className="px-4 py-3 font-semibold text-[#161513]">{row.branchName}</td>
                      <td className="px-3 py-3 font-mono text-[#6E6A63] tabular-nums">{row.reportCount}</td>
                      <td className="px-3 py-3 font-mono text-[#6E6A63] tabular-nums" dir="ltr">
                        {formatSARFromHalalas(row.openingCarryoverHalalas, false)}
                      </td>
                      <td className="px-3 py-3 font-mono tabular-nums" dir="ltr">
                        {formatSARFromHalalas(row.cashHalalas, false)}
                      </td>
                      <td className="px-3 py-3 font-mono tabular-nums" dir="ltr">
                        {formatSARFromHalalas(row.cardHalalas, false)}
                      </td>
                      <td className="px-3 py-3 font-mono font-bold text-[#111111] tabular-nums" dir="ltr">
                        {formatSARFromHalalas(row.totalSalesHalalas, false)}
                      </td>
                      <td className="px-3 py-3 font-mono tabular-nums" dir="ltr">
                        {rowGrowth !== null ? (
                          <span className={rowGrowth >= 0 ? 'font-semibold text-[#15803D]' : 'font-semibold text-[#B91C1C]'}>
                            {rowGrowth >= 0 ? '+' : ''}
                            {rowGrowth.toFixed(1)}%
                          </span>
                        ) : (
                          <span className="text-[#A8A298]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 font-mono tabular-nums" dir="ltr">
                        {row.targetHalalas > 0 ? (
                          <div>
                            <span
                              className={`font-bold ${
                                (rowAch ?? 0) >= 100
                                  ? 'text-[#15803D]'
                                  : (rowAch ?? 0) >= 75
                                    ? 'text-[#8F7748]'
                                    : 'text-[#B91C1C]'
                              }`}
                            >
                              {rowAch?.toFixed(1)}%
                            </span>
                            <span className="mr-1.5 text-[10px] text-[#6E6A63]">
                              / {formatSARFromHalalas(row.targetHalalas, false)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[#A8A298]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 font-mono text-[#B45309] tabular-nums" dir="ltr">
                        {formatSARFromHalalas(row.expensesHalalas, false)}
                      </td>
                      <td className="px-3 py-3 font-mono tabular-nums" dir="ltr">
                        {formatSARFromHalalas(row.depositHalalas, false)}
                      </td>
                      <td
                        className={`px-4 py-3 font-mono tabular-nums ${
                          row.closingCarryoverHalalas > 0
                            ? 'font-bold text-[#8F7748]'
                            : row.closingCarryoverHalalas < 0
                              ? 'font-bold text-[#B91C1C]'
                              : 'text-[#15803D]'
                        }`}
                        dir="ltr"
                      >
                        {formatSARFromHalalas(row.closingCarryoverHalalas, false)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {branchClosingRows.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-[#111111] bg-[#FAF8F4] font-bold text-[#111111]">
                  <td className="px-4 py-3.5">الإجمالي العام</td>
                  <td className="px-3 py-3.5 font-mono tabular-nums">{totals.reportCount}</td>
                  <td className="px-3 py-3.5 font-mono tabular-nums" dir="ltr">
                    {formatSARFromHalalas(totals.openingCarryoverHalalas, false)}
                  </td>
                  <td className="px-3 py-3.5 font-mono tabular-nums" dir="ltr">
                    {formatSARFromHalalas(totals.cashHalalas, false)}
                  </td>
                  <td className="px-3 py-3.5 font-mono tabular-nums" dir="ltr">
                    {formatSARFromHalalas(totals.cardHalalas, false)}
                  </td>
                  <td className="px-3 py-3.5 font-mono tabular-nums" dir="ltr">
                    {formatSARFromHalalas(totals.totalSalesHalalas, false)}
                  </td>
                  <td className="px-3 py-3.5 font-mono tabular-nums" dir="ltr">
                    {growthPercent !== null ? (
                      <span className={growthPercent >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                        {growthPercent >= 0 ? '+' : ''}
                        {growthPercent.toFixed(1)}%
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-3 py-3.5 font-mono tabular-nums" dir="ltr">
                    {overallTargetPct !== null ? (
                      <span className="text-[#8F7748]">{overallTargetPct.toFixed(1)}%</span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-3 py-3.5 font-mono text-[#B45309] tabular-nums" dir="ltr">
                    {formatSARFromHalalas(totals.expensesHalalas, false)}
                  </td>
                  <td className="px-3 py-3.5 font-mono tabular-nums" dir="ltr">
                    {formatSARFromHalalas(totals.depositHalalas, false)}
                  </td>
                  <td
                    className={`px-4 py-3.5 font-mono tabular-nums ${
                      totals.closingCarryoverHalalas > 0
                        ? 'text-[#8F7748]'
                        : totals.closingCarryoverHalalas < 0
                          ? 'text-[#B91C1C]'
                          : 'text-[#15803D]'
                    }`}
                    dir="ltr"
                  >
                    {formatSARFromHalalas(totals.closingCarryoverHalalas, false)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>
    </div>
  );
}
