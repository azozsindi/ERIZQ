import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpLeft, ArrowUpRight, CalendarDays, TrendingDown, TrendingUp } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../contexts/AuthContext';
import { AppLanguage, useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { parseArabicError } from '../services/firestoreError';
import { fetchReportsForUser } from '../services/reportService';
import { getPreviousMonthKey } from '../services/targetService';
import { DailyReport } from '../types/erizq';
import {
  computeBranchCashLedger,
  formatSARFromHalalas,
  getCurrencyUnit,
  getIsoWeekday,
  getLatestBranchCarryoverMap,
  getMonths,
  getRiyadhMonthIso,
  getRiyadhYear,
  getWeekdays,
} from '../utils/finance';

type AnalysisMode = 'month' | 'year';
type RankSortKey = 'sales' | 'growth' | 'dailyAvg' | 'expenseRatio';

// Display order starting Saturday (Saudi business week)
const SAUDI_WEEK_ORDER = [6, 0, 1, 2, 3, 4, 5];
const WEEKEND_DAYS = new Set([4, 5, 6]); // Thu, Fri, Sat

function calcGrowthPct(curr: number, prev: number): number | null {
  if (prev <= 0) return null;
  return ((curr - prev) / prev) * 100;
}

function formatMonthLabel(monthKey: string, lang: AppLanguage): string {
  const [y, m] = monthKey.split('-');
  const label = getMonths(lang).find((item) => item.value === m)?.label || m;
  return `${label} ${y}`;
}

export function FinancialAnalysis() {
  const { profile } = useAuth();
  const { lang, isAr, bi } = useLanguage();
  const { notify } = useToast();

  const currentMonthIso = getRiyadhMonthIso();
  const [mode, setMode] = useState<AnalysisMode>('month');
  const [selectedYear, setSelectedYear] = useState(String(getRiyadhYear()));
  const [selectedMonth, setSelectedMonth] = useState(currentMonthIso.slice(5, 7));
  const [rankSort, setRankSort] = useState<RankSortKey>('sales');

  const [reports, setReports] = useState<DailyReport[]>([]);
  const [loading, setLoading] = useState(true);

  const months = useMemo(() => getMonths(lang), [lang]);
  const weekdays = useMemo(() => getWeekdays(lang), [lang]);
  const currencyUnit = getCurrencyUnit(lang);
  const ActionArrow = isAr ? ArrowUpLeft : ArrowUpRight;

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setLoading(true);
    fetchReportsForUser(profile, { maxResults: 1000 })
      .then((list) => {
        if (active) setReports(list);
      })
      .catch((err) => {
        if (active) {
          notify('error', bi('تعذر تحميل التحليل المالي', 'Failed to load financial analytics'), parseArabicError(err));
        }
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
  const prevMonthKey = useMemo(() => getPreviousMonthKey(targetMonthKey), [targetMonthKey]);
  const prevYearStr = String(Number(selectedYear) - 1);

  const availableYears = useMemo(() => {
    const set = new Set<number>([getRiyadhYear(), getRiyadhYear() - 1]);
    reports.forEach((r) => set.add(r.reportYear));
    return Array.from(set).sort((a, b) => b - a);
  }, [reports]);

  const currentPeriodLabel =
    mode === 'month' ? formatMonthLabel(targetMonthKey, lang) : bi(`عام ${selectedYear}`, `Year ${selectedYear}`);
  const previousPeriodLabel =
    mode === 'month' ? formatMonthLabel(prevMonthKey, lang) : bi(`عام ${prevYearStr}`, `Year ${prevYearStr}`);

  const periodReports = useMemo(() => {
    return reports.filter((r) =>
      mode === 'month' ? r.reportMonth === targetMonthKey : String(r.reportYear) === selectedYear,
    );
  }, [reports, mode, targetMonthKey, selectedYear]);

  const prevPeriodReports = useMemo(() => {
    return reports.filter((r) =>
      mode === 'month' ? r.reportMonth === prevMonthKey : String(r.reportYear) === prevYearStr,
    );
  }, [reports, mode, prevMonthKey, prevYearStr]);

  const yearReports = useMemo(
    () => reports.filter((r) => String(r.reportYear) === selectedYear),
    [reports, selectedYear],
  );

  // Period-over-Period Comparison Metrics
  const periodComparison = useMemo(() => {
    const summarize = (list: DailyReport[]) => {
      const uniqueDates = new Set<string>();
      let totalSales = 0;
      let cash = 0;
      let card = 0;
      let expenses = 0;
      let deposit = 0;
      list.forEach((r) => {
        uniqueDates.add(r.reportDate);
        totalSales += r.totalSalesHalalas;
        cash += r.cashHalalas;
        card += r.cardHalalas;
        expenses += r.expensesHalalas;
        deposit += r.depositHalalas;
      });
      const activeDays = uniqueDates.size;
      const dailyAvg = activeDays > 0 ? Math.round(totalSales / activeDays) : 0;
      const cardSharePct = totalSales > 0 ? (card / totalSales) * 100 : 0;
      const cashSharePct = totalSales > 0 ? (cash / totalSales) * 100 : 0;
      const expenseRatioPct = totalSales > 0 ? (expenses / totalSales) * 100 : 0;
      return {
        totalSales,
        cash,
        card,
        expenses,
        deposit,
        activeDays,
        dailyAvg,
        cardSharePct,
        cashSharePct,
        expenseRatioPct,
      };
    };

    const curr = summarize(periodReports);
    const prev = summarize(prevPeriodReports);

    return {
      curr,
      prev,
      salesGrowthPct: calcGrowthPct(curr.totalSales, prev.totalSales),
      salesDeltaHalalas: curr.totalSales - prev.totalSales,
      dailyAvgGrowthPct: calcGrowthPct(curr.dailyAvg, prev.dailyAvg),
      cardShareDeltaPts: prev.totalSales > 0 ? curr.cardSharePct - prev.cardSharePct : null,
      expenseRatioDeltaPts: prev.totalSales > 0 ? curr.expenseRatioPct - prev.expenseRatioPct : null,
    };
  }, [periodReports, prevPeriodReports]);

  const ledgerMap = useMemo(() => computeBranchCashLedger(reports), [reports]);
  const latestBranchCarryover = useMemo(() => getLatestBranchCarryoverMap(reports), [reports]);

  // Branch Ranking & Comparison Matrix
  const branchRankings = useMemo(() => {
    const prevByBranch = new Map<string, number>();
    prevPeriodReports.forEach((r) => {
      prevByBranch.set(r.branchId, (prevByBranch.get(r.branchId) || 0) + r.totalSalesHalalas);
    });

    const currMap = new Map<
      string,
      {
        branchId: string;
        branchName: string;
        reportCount: number;
        totalSales: number;
        cash: number;
        card: number;
        expenses: number;
        deposit: number;
      }
    >();

    periodReports.forEach((r) => {
      const cur = currMap.get(r.branchId) || {
        branchId: r.branchId,
        branchName: r.branchName,
        reportCount: 0,
        totalSales: 0,
        cash: 0,
        card: 0,
        expenses: 0,
        deposit: 0,
      };
      cur.reportCount += 1;
      cur.totalSales += r.totalSalesHalalas;
      cur.cash += r.cashHalalas;
      cur.card += r.cardHalalas;
      cur.expenses += r.expensesHalalas;
      cur.deposit += r.depositHalalas;
      currMap.set(r.branchId, cur);
    });

    const grandTotalSales = Array.from(currMap.values()).reduce((s, b) => s + b.totalSales, 0);

    const rows = Array.from(currMap.values()).map((item) => {
      const prevSales = prevByBranch.get(item.branchId) || 0;
      const growthPct = calcGrowthPct(item.totalSales, prevSales);
      const dailyAvg = item.reportCount > 0 ? Math.round(item.totalSales / item.reportCount) : 0;
      const sharePct = grandTotalSales > 0 ? (item.totalSales / grandTotalSales) * 100 : 0;
      const cashPct = item.totalSales > 0 ? (item.cash / item.totalSales) * 100 : 0;
      const cardPct = item.totalSales > 0 ? (item.card / item.totalSales) * 100 : 0;
      const expenseRatioPct = item.totalSales > 0 ? (item.expenses / item.totalSales) * 100 : 0;
      const currentCarryover = latestBranchCarryover.get(item.branchId)?.carriedOverBalanceHalalas ?? 0;

      return {
        ...item,
        prevSales,
        growthPct,
        dailyAvg,
        sharePct,
        cashPct,
        cardPct,
        expenseRatioPct,
        currentCarryover,
      };
    });

    return rows.sort((a, b) => {
      if (rankSort === 'growth') {
        const ga = a.growthPct ?? -Infinity;
        const gb = b.growthPct ?? -Infinity;
        return gb - ga || b.totalSales - a.totalSales;
      }
      if (rankSort === 'dailyAvg') {
        return b.dailyAvg - a.dailyAvg;
      }
      if (rankSort === 'expenseRatio') {
        return a.expenseRatioPct - b.expenseRatioPct;
      }
      return b.totalSales - a.totalSales;
    });
  }, [periodReports, prevPeriodReports, latestBranchCarryover, rankSort]);

  // Best Days of the Week Analysis
  const weekdayAnalysis = useMemo(() => {
    const dailyTotals = new Map<string, number>();
    periodReports.forEach((r) => {
      dailyTotals.set(r.reportDate, (dailyTotals.get(r.reportDate) || 0) + r.totalSalesHalalas);
    });

    const buckets = new Map<number, { totalHalalas: number; dayCount: number }>();
    SAUDI_WEEK_ORDER.forEach((d) => buckets.set(d, { totalHalalas: 0, dayCount: 0 }));

    dailyTotals.forEach((salesHalalas, isoDate) => {
      const wd = getIsoWeekday(isoDate);
      const b = buckets.get(wd);
      if (b) {
        b.totalHalalas += salesHalalas;
        b.dayCount += 1;
      }
    });

    const days = SAUDI_WEEK_ORDER.map((dayNum) => {
      const info = weekdays.find((w) => w.day === dayNum);
      const b = buckets.get(dayNum) || { totalHalalas: 0, dayCount: 0 };
      const avgHalalas = b.dayCount > 0 ? Math.round(b.totalHalalas / b.dayCount) : 0;
      return {
        dayNum,
        label: info?.label || String(dayNum),
        short: info?.short || String(dayNum),
        isWeekend: WEEKEND_DAYS.has(dayNum),
        dayCount: b.dayCount,
        totalHalalas: b.totalHalalas,
        avgHalalas,
        avgRiyals: Number((avgHalalas / 100).toFixed(2)),
      };
    });

    const activeDays = days.filter((d) => d.dayCount > 0);
    const bestDay = activeDays.length > 0 ? [...activeDays].sort((a, b) => b.avgHalalas - a.avgHalalas)[0] : null;
    const quietestDay = activeDays.length > 0 ? [...activeDays].sort((a, b) => a.avgHalalas - b.avgHalalas)[0] : null;

    let weekendTotal = 0;
    let weekendCount = 0;
    let midweekTotal = 0;
    let midweekCount = 0;
    days.forEach((d) => {
      if (d.isWeekend) {
        weekendTotal += d.totalHalalas;
        weekendCount += d.dayCount;
      } else {
        midweekTotal += d.totalHalalas;
        midweekCount += d.dayCount;
      }
    });

    const weekendAvgHalalas = weekendCount > 0 ? Math.round(weekendTotal / weekendCount) : 0;
    const midweekAvgHalalas = midweekCount > 0 ? Math.round(midweekTotal / midweekCount) : 0;
    const weekendLiftPct = calcGrowthPct(weekendAvgHalalas, midweekAvgHalalas);

    return {
      days,
      bestDay,
      quietestDay,
      weekendAvgHalalas,
      midweekAvgHalalas,
      weekendLiftPct,
    };
  }, [periodReports, weekdays]);

  // 12-month sales & expenses trend for selected year
  const monthlyTrend = useMemo(() => {
    return months.map((m) => {
      const key = `${selectedYear}-${m.value}`;
      const rows = yearReports.filter((r) => r.reportMonth === key);
      const total = rows.reduce((s, r) => s + r.totalSalesHalalas, 0);
      const expenses = rows.reduce((s, r) => s + r.expensesHalalas, 0);
      return {
        month: m.label,
        totalSales: Number((total / 100).toFixed(2)),
        expenses: Number((expenses / 100).toFixed(2)),
      };
    });
  }, [yearReports, selectedYear, months]);

  // Cash vs Card mix for selected period
  const paymentMix = useMemo(() => {
    const cash = periodComparison.curr.cash;
    const card = periodComparison.curr.card;
    return {
      cash,
      card,
      total: cash + card,
      chart: [
        { name: bi('مبيعات الكاش', 'Cash Sales'), value: Number((cash / 100).toFixed(2)), color: '#111111' },
        { name: bi('مبيعات الشبكة', 'Card Sales'), value: Number((card / 100).toFixed(2)), color: '#C6B697' },
      ],
    };
  }, [periodComparison, bi]);

  // Carried-over cash balance log for selected period
  const carriedOverLog = useMemo(() => {
    return periodReports
      .map((r) => {
        const entry = ledgerMap.get(r.reportId);
        const requiredDepositHalalas =
          entry?.requiredDepositHalalas ?? r.cashHalalas - r.expensesHalalas;
        const carriedOverBalanceHalalas =
          entry?.carriedOverBalanceHalalas ?? requiredDepositHalalas - r.depositHalalas;
        return {
          report: r,
          requiredDepositHalalas,
          carriedOverBalanceHalalas,
        };
      })
      .filter((item) => item.carriedOverBalanceHalalas !== 0)
      .sort((a, b) => Math.abs(b.carriedOverBalanceHalalas) - Math.abs(a.carriedOverBalanceHalalas));
  }, [periodReports, ledgerMap]);

  return (
    <div className="space-y-6">
      {/* Period Selector Header */}
      <section className="flex flex-col gap-4 rounded-xl border border-[#E6E3DC] bg-white p-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-base font-bold text-[#161513]">
            {bi(`التحليل المالي ومقارنة الأداء — ${currentPeriodLabel}`, `Financial Analytics & Benchmarks — ${currentPeriodLabel}`)}
          </h2>
          <p className="mt-1 text-xs text-[#6E6A63]">
            {bi(
              `مقارنة مع ${previousPeriodLabel} · ترتيب الفروع · تحليل أفضل أيام الأسبوع ونسبة الكاش مقابل الشبكة.`,
              `Compared against ${previousPeriodLabel} · Branch rankings · Peak weekday trends & Cash vs Card mix.`,
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center rounded-lg bg-[#F6F5F2] p-1">
            <button
              type="button"
              onClick={() => setMode('month')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'month' ? 'bg-[#111111] text-white' : 'text-[#6E6A63] hover:text-[#161513]'
              }`}
            >
              {bi('مقارنة شهرية', 'Monthly')}
            </button>
            <button
              type="button"
              onClick={() => setMode('year')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'year' ? 'bg-[#111111] text-white' : 'text-[#6E6A63] hover:text-[#161513]'
              }`}
            >
              {bi('تحليل سنوي', 'Annual')}
            </button>
          </div>

          {mode === 'month' && (
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs font-semibold text-[#161513]"
            >
              {months.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          )}

          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className="rounded-lg border border-[#E6E3DC] bg-white px-3.5 py-2 font-mono text-xs font-semibold text-[#161513]"
          >
            {availableYears.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </section>

      {loading ? (
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-10 text-center text-sm text-[#6E6A63]">
          {bi('جاري تحليل البيانات المالية والمقارنات...', 'Analyzing financial data and benchmarks...')}
        </div>
      ) : periodReports.length === 0 ? (
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-12 text-center">
          <p className="text-sm font-semibold text-[#161513]">
            {bi(`لا توجد تقارير مبيعات مسجلة في ${currentPeriodLabel}.`, `No sales reports recorded for ${currentPeriodLabel}.`)}
          </p>
          <p className="mt-1 text-xs text-[#6E6A63]">
            {bi(
              'اختر شهراً آخر أو انتقل إلى التحليل السنوي لعرض المقارنات المتاحة.',
              'Select another month or switch to Annual analysis to view available benchmarks.',
            )}
          </p>
          <div className="mt-4 flex justify-center gap-2">
            {mode === 'month' && (
              <button
                type="button"
                onClick={() => setMode('year')}
                className="rounded-lg bg-[#111111] px-4 py-2 text-xs font-semibold text-white hover:bg-[#262421]"
              >
                {bi(`عرض التحليل السنوي (${selectedYear})`, `View Annual Analysis (${selectedYear})`)}
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* 1. PERIOD-OVER-PERIOD COMPARISON CARDS */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {/* Sales Comparison */}
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
              <p className="text-xs font-medium text-[#6E6A63]">{bi('إجمالي المبيعات', 'Total Sales')}</p>
              <p className="mt-2 font-mono text-xl font-bold text-[#111111] tabular-nums" dir="ltr">
                {formatSARFromHalalas(periodComparison.curr.totalSales, true, lang)}
              </p>
              <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                {periodComparison.salesGrowthPct !== null ? (
                  <span
                    className={`inline-flex items-center gap-1 font-mono font-semibold ${
                      periodComparison.salesGrowthPct >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {periodComparison.salesGrowthPct >= 0 ? (
                      <TrendingUp className="h-3.5 w-3.5" />
                    ) : (
                      <TrendingDown className="h-3.5 w-3.5" />
                    )}
                    {periodComparison.salesGrowthPct >= 0 ? '+' : ''}
                    {periodComparison.salesGrowthPct.toFixed(1)}%
                  </span>
                ) : (
                  <span className="text-[#6E6A63]">{bi('لا توجد بيانات سابقة', 'No prior period data')}</span>
                )}
                <span className="font-mono text-[11px] text-[#6E6A63] tabular-nums" dir="ltr">
                  {previousPeriodLabel}: {formatSARFromHalalas(periodComparison.prev.totalSales, false, lang)}
                </span>
              </div>
            </div>

            {/* Daily Average Comparison */}
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
              <p className="text-xs font-medium text-[#6E6A63]">{bi('متوسط المبيعات اليومي', 'Average Daily Sales')}</p>
              <p className="mt-2 font-mono text-xl font-bold text-[#111111] tabular-nums" dir="ltr">
                {formatSARFromHalalas(periodComparison.curr.dailyAvg, true, lang)}
              </p>
              <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                {periodComparison.dailyAvgGrowthPct !== null ? (
                  <span
                    className={`inline-flex items-center gap-1 font-mono font-semibold ${
                      periodComparison.dailyAvgGrowthPct >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {periodComparison.dailyAvgGrowthPct >= 0 ? (
                      <TrendingUp className="h-3.5 w-3.5" />
                    ) : (
                      <TrendingDown className="h-3.5 w-3.5" />
                    )}
                    {periodComparison.dailyAvgGrowthPct >= 0 ? '+' : ''}
                    {periodComparison.dailyAvgGrowthPct.toFixed(1)}%
                  </span>
                ) : (
                  <span className="text-[#6E6A63]">{bi('مقارنة بالفترة السابقة', 'vs prior period')}</span>
                )}
                <span className="text-[11px] text-[#6E6A63]">
                  {bi(`عبر ${periodComparison.curr.activeDays} يوم عمل`, `Across ${periodComparison.curr.activeDays} days`)}
                </span>
              </div>
            </div>

            {/* Card vs Cash Share */}
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
              <p className="text-xs font-medium text-[#6E6A63]">{bi('توزيع الشبكة مقابل الكاش', 'Card vs Cash Mix')}</p>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-mono text-xl font-bold text-[#111111] tabular-nums">
                  {periodComparison.curr.cardSharePct.toFixed(1)}%
                </span>
                <span className="text-xs font-medium text-[#8F7748]">{bi('شبكة', 'Card')}</span>
                <span className="text-[#BDB7AC]" aria-hidden="true">·</span>
                <span className="font-mono text-sm font-bold text-[#6E6A63] tabular-nums">
                  {periodComparison.curr.cashSharePct.toFixed(1)}%
                </span>
                <span className="text-xs text-[#6E6A63]">{bi('كاش', 'Cash')}</span>
              </div>
              <p className="mt-2 text-[11px] text-[#6E6A63]">
                {periodComparison.cardShareDeltaPts !== null
                  ? bi(
                      `تغير حصة الشبكة: ${periodComparison.cardShareDeltaPts >= 0 ? '+' : ''}${periodComparison.cardShareDeltaPts.toFixed(1)} نقطة عن ${previousPeriodLabel}`,
                      `Card share change: ${periodComparison.cardShareDeltaPts >= 0 ? '+' : ''}${periodComparison.cardShareDeltaPts.toFixed(1)} pts vs ${previousPeriodLabel}`,
                    )
                  : bi('توزيع وسائل التحصيل للفترة المختارة', 'Payment channel breakdown for period')}
              </p>
            </div>

            {/* Expense Ratio Comparison */}
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
              <p className="text-xs font-medium text-[#6E6A63]">
                {bi('نسبة المصروفات إلى المبيعات', 'Expense-to-Sales Ratio')}
              </p>
              <p className="mt-2 font-mono text-xl font-bold text-[#B45309] tabular-nums">
                {periodComparison.curr.expenseRatioPct.toFixed(2)}%
              </p>
              <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                {periodComparison.expenseRatioDeltaPts !== null ? (
                  <span
                    className={`font-mono font-semibold ${
                      periodComparison.expenseRatioDeltaPts <= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {periodComparison.expenseRatioDeltaPts >= 0 ? '+' : ''}
                    {periodComparison.expenseRatioDeltaPts.toFixed(2)} {bi('نقطة', 'pts')}
                  </span>
                ) : (
                  <span className="text-[#6E6A63]">{bi('الإجمالي:', 'Total:')}</span>
                )}
                <span className="font-mono text-[11px] text-[#6E6A63] tabular-nums" dir="ltr">
                  {formatSARFromHalalas(periodComparison.curr.expenses, true, lang)}
                </span>
              </div>
            </div>
          </section>

          {/* 2. BRANCH RANKINGS & SIDE-BY-SIDE COMPARISON */}
          <section className="overflow-hidden rounded-xl border border-[#E6E3DC] bg-white">
            <div className="flex flex-col gap-3 border-b border-[#E6E3DC] px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#161513]">
                  {bi(`ترتيب ومقارنة أداء الفروع — ${currentPeriodLabel}`, `Branch Performance Ranking — ${currentPeriodLabel}`)}
                </h3>
                <p className="mt-0.5 text-xs text-[#6E6A63]">
                  {bi(
                    'مقارنة شاملة لحصة كل فرع من المبيعات، نسبة النمو، متوسط اليوم، الكاش مقابل الشبكة، والالتزام بالإيداع.',
                    'Complete comparison of branch sales share, growth rate, daily average, Cash/Card mix, and deposit status.',
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F6F5F2] p-1">
                {(
                  [
                    { id: 'sales', label: bi('الأعلى مبيعاً', 'Top Sales') },
                    { id: 'growth', label: bi('الأعلى نمواً', 'Top Growth') },
                    { id: 'dailyAvg', label: bi('الأعلى متوسطاً يومياً', 'Top Daily Avg') },
                    { id: 'expenseRatio', label: bi('الأقل مصروفاً', 'Lowest Expense %') },
                  ] as { id: RankSortKey; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRankSort(opt.id)}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      rankSort === opt.id
                        ? 'bg-white text-[#111111] shadow-xs'
                        : 'text-[#6E6A63] hover:text-[#161513]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-start text-xs">
                <thead>
                  <tr className="border-b border-[#E6E3DC] bg-[#F6F5F2] text-[#6E6A63]">
                    <th className="w-12 px-4 py-3 text-start font-semibold">#</th>
                    <th className="px-3 py-3 text-start font-semibold">{bi('الفرع', 'Branch')}</th>
                    <th className="px-3 py-3 text-start font-semibold">{bi('إجمالي المبيعات والحصة', 'Sales & Share')}</th>
                    <th className="px-3 py-3 text-start font-semibold">
                      {bi(`النمو عن ${previousPeriodLabel}`, `Growth vs ${previousPeriodLabel}`)}
                    </th>
                    <th className="px-3 py-3 text-start font-semibold">{bi('متوسط اليوم', 'Daily Avg')}</th>
                    <th className="px-3 py-3 text-start font-semibold">{bi('كاش / شبكة', 'Cash / Card')}</th>
                    <th className="px-3 py-3 text-start font-semibold">{bi('نسبة المصروفات', 'Expense Ratio')}</th>
                    <th className="px-4 py-3 text-start font-semibold">{bi('الالتزام بالإيداع', 'Deposit Status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E3DC]">
                  {branchRankings.map((b, idx) => (
                    <tr key={b.branchId} className="hover:bg-[#F6F5F2]/70">
                      <td className="px-4 py-3.5 font-mono text-xs font-bold text-[#8F7748] tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </td>
                      <td className="px-3 py-3.5">
                        <p className="font-bold text-[#161513]">{b.branchName}</p>
                        <p className="mt-0.5 text-[11px] text-[#6E6A63]">
                          {bi(`${b.reportCount} تقرير`, `${b.reportCount} reports`)}
                        </p>
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-[#111111] tabular-nums" dir="ltr">
                            {formatSARFromHalalas(b.totalSales, true, lang)}
                          </span>
                          <span className="font-mono text-[11px] text-[#6E6A63] tabular-nums">
                            {b.sharePct.toFixed(1)}%
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F6F5F2]">
                          <div
                            className="h-full rounded-full bg-[#111111]"
                            style={{ width: `${Math.min(100, b.sharePct)}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-3 py-3.5 font-mono tabular-nums" dir="ltr">
                        {b.growthPct !== null ? (
                          <span
                            className={`inline-flex items-center gap-1 font-semibold ${
                              b.growthPct >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                            }`}
                          >
                            {b.growthPct >= 0 ? '+' : ''}
                            {b.growthPct.toFixed(1)}%
                          </span>
                        ) : (
                          <span className="text-[#A8A298]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3.5 font-mono font-semibold text-[#161513] tabular-nums" dir="ltr">
                        {formatSARFromHalalas(b.dailyAvg, true, lang)}
                      </td>
                      <td className="px-3 py-3.5 font-mono text-[11px] text-[#6E6A63] tabular-nums">
                        <span className="font-semibold text-[#111111]">{b.cashPct.toFixed(0)}%</span> {bi('كاش', 'Cash')} ·{' '}
                        <span className="font-semibold text-[#8F7748]">{b.cardPct.toFixed(0)}%</span> {bi('شبكة', 'Card')}
                      </td>
                      <td className="px-3 py-3.5 font-mono tabular-nums">
                        <span
                          className={`font-semibold ${
                            b.expenseRatioPct > 15 ? 'text-[#B91C1C]' : 'text-[#B45309]'
                          }`}
                        >
                          {b.expenseRatioPct.toFixed(1)}%
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        {b.currentCarryover === 0 ? (
                          <span className="font-semibold text-[#15803D]">{bi('مودع بالكامل', 'Fully Deposited')}</span>
                        ) : b.currentCarryover > 0 ? (
                          <span className="font-mono font-semibold text-[#8F7748] tabular-nums" dir="ltr">
                            {bi('مرحّل', 'Carry')} {formatSARFromHalalas(b.currentCarryover, true, lang)}
                          </span>
                        ) : (
                          <span className="font-mono font-semibold text-[#B91C1C] tabular-nums" dir="ltr">
                            {bi('فائض', 'Excess')} {formatSARFromHalalas(Math.abs(b.currentCarryover), true, lang)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 3. BEST DAYS OF THE WEEK */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <CalendarDays className="h-4 w-4 text-[#8F7748]" />
                    <h3 className="text-sm font-bold text-[#161513]">
                      {bi('أفضل أيام الأسبوع مبيعاً — متوسط المبيعات اليومي', 'Best Days of the Week — Avg Daily Sales')}
                    </h3>
                  </div>
                  <p className="mt-0.5 text-xs text-[#6E6A63]">
                    {bi(
                      'اللون الذهبي يميّز أيام نهاية الأسبوع (الخميس – السبت) مقابل وسط الأسبوع (الأحد – الأربعاء)',
                      'Gold bars highlight Saudi weekend days (Thu–Sat) vs midweek days (Sun–Wed)',
                    )}
                  </p>
                </div>
              </div>

              <div className="mt-4 h-72 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weekdayAnalysis.days} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E6E3DC" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6E6A63' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#6E6A63' }} />
                    <Tooltip
                      formatter={(v: unknown) => [
                        `${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2 })} ${currencyUnit}`,
                        bi('متوسط المبيعات', 'Avg Sales'),
                      ]}
                    />
                    <Bar dataKey="avgRiyals" name={bi('متوسط المبيعات', 'Avg Sales')} radius={[5, 5, 0, 0]}>
                      {weekdayAnalysis.days.map((entry) => (
                        <Cell
                          key={entry.dayNum}
                          fill={entry.isWeekend ? '#C6B697' : '#111111'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-5">
              <h3 className="text-sm font-bold text-[#161513]">
                {bi('ملخص الويكند مقابل وسط الأسبوع', 'Weekend vs Midweek Summary')}
              </h3>
              <p className="mt-0.5 text-xs text-[#6E6A63]">
                {bi(`تحليل ذروة المبيعات خلال ${currentPeriodLabel}`, `Peak sales analysis for ${currentPeriodLabel}`)}
              </p>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#FAF8F4] p-3.5">
                  <p className="text-[11px] font-medium text-[#8F7748]">
                    {bi('نهاية الأسبوع (خميس–سبت)', 'Weekend (Thu–Sat)')}
                  </p>
                  <p className="mt-1.5 font-mono text-base font-bold text-[#111111] tabular-nums" dir="ltr">
                    {formatSARFromHalalas(weekdayAnalysis.weekendAvgHalalas, true, lang)}
                  </p>
                  <p className="mt-1 text-[10px] text-[#6E6A63]">{bi('متوسط اليوم', 'Daily Average')}</p>
                </div>

                <div className="rounded-xl bg-[#F6F5F2] p-3.5">
                  <p className="text-[11px] font-medium text-[#6E6A63]">
                    {bi('وسط الأسبوع (أحد–أربعاء)', 'Midweek (Sun–Wed)')}
                  </p>
                  <p className="mt-1.5 font-mono text-base font-bold text-[#111111] tabular-nums" dir="ltr">
                    {formatSARFromHalalas(weekdayAnalysis.midweekAvgHalalas, true, lang)}
                  </p>
                  <p className="mt-1 text-[10px] text-[#6E6A63]">{bi('متوسط اليوم', 'Daily Average')}</p>
                </div>
              </div>

              <div className="mt-4 divide-y divide-[#E6E3DC] border-t border-[#E6E3DC] text-xs">
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-[#6E6A63]">{bi('أقوى يوم مبيعاً', 'Strongest Day')}</span>
                  <span className="font-semibold text-[#15803D]">
                    {weekdayAnalysis.bestDay
                      ? `${weekdayAnalysis.bestDay.label} · ${formatSARFromHalalas(weekdayAnalysis.bestDay.avgHalalas, true, lang)}`
                      : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-[#6E6A63]">{bi('أهدأ يوم مبيعاً', 'Quietest Day')}</span>
                  <span className="font-semibold text-[#6E6A63]">
                    {weekdayAnalysis.quietestDay
                      ? `${weekdayAnalysis.quietestDay.label} · ${formatSARFromHalalas(weekdayAnalysis.quietestDay.avgHalalas, true, lang)}`
                      : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-[#6E6A63]">{bi('فارق الويكند عن وسط الأسبوع', 'Weekend Lift vs Midweek')}</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      (weekdayAnalysis.weekendLiftPct ?? 0) >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {weekdayAnalysis.weekendLiftPct !== null
                      ? `${weekdayAnalysis.weekendLiftPct >= 0 ? '+' : ''}${weekdayAnalysis.weekendLiftPct.toFixed(1)}%`
                      : '—'}
                  </span>
                </div>
              </div>

              <div className="mt-3 border-t border-[#E6E3DC] pt-3">
                <Link
                  to="/monthly-reports"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#111111] hover:underline"
                >
                  <span>{bi('الانتقال إلى أهداف الفروع والإغلاق الشهري', 'Go to Branch Targets & Monthly Closing')}</span>
                  <ActionArrow className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </section>

          {/* 4. YEARLY TREND + PAYMENT MIX */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-8">
              <h3 className="text-sm font-bold text-[#161513]">
                {bi(`الاتجاه الشهري للمبيعات والمصروفات (${selectedYear})`, `Monthly Sales & Expenses Trend (${selectedYear})`)}
              </h3>
              <div className="mt-4 h-72 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E6E3DC" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#6E6A63' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#6E6A63' }} />
                    <Tooltip
                      formatter={(v: unknown) => [
                        `${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2 })} ${currencyUnit}`,
                      ]}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="totalSales" name={bi('إجمالي المبيعات', 'Total Sales')} fill="#111111" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expenses" name={bi('المصروفات', 'Expenses')} fill="#D69E2E" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-4">
              <h3 className="text-sm font-bold text-[#161513]">
                {bi(`توزيع وسائل الدفع (${currentPeriodLabel})`, `Payment Channels (${currentPeriodLabel})`)}
              </h3>
              <div className="mt-2 h-56 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={paymentMix.chart}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={82}
                      paddingAngle={3}
                    >
                      {paymentMix.chart.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v: unknown) => [
                        `${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2 })} ${currencyUnit}`,
                      ]}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 space-y-2 border-t border-[#E6E3DC] pt-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#6E6A63]">
                    {bi('مبيعات الكاش', 'Cash Sales')} ({paymentMix.total > 0 ? ((paymentMix.cash / paymentMix.total) * 100).toFixed(1) : 0}%)
                  </span>
                  <span className="font-mono font-bold text-[#111111] tabular-nums" dir="ltr">
                    {formatSARFromHalalas(paymentMix.cash, true, lang)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6E6A63]">
                    {bi('مبيعات الشبكة', 'Card Sales')} ({paymentMix.total > 0 ? ((paymentMix.card / paymentMix.total) * 100).toFixed(1) : 0}%)
                  </span>
                  <span className="font-mono font-bold text-[#8F7748] tabular-nums" dir="ltr">
                    {formatSARFromHalalas(paymentMix.card, true, lang)}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* 5. CARRIED-OVER CASH LOG */}
          <section className="rounded-xl border border-[#E6E3DC] bg-white p-5">
            <h3 className="text-sm font-bold text-[#161513]">
              {bi(
                `سجل الأرصدة المرحّلة للإيداع — ${currentPeriodLabel} (${carriedOverLog.length} تقرير)`,
                `Carried-Over Cash Balances — ${currentPeriodLabel} (${carriedOverLog.length} reports)`,
              )}
            </h3>
            <p className="mt-0.5 text-xs text-[#6E6A63]">
              {bi(
                'التقارير التي تبقى فيها رصيد نقدي مرحّل لليوم التالي (الإيداع المطلوب − الإيداع الفعلي)',
                'Reports with a remaining cash balance carried over to the next day (Expected Deposit − Actual Deposit)',
              )}
            </p>

            {carriedOverLog.length === 0 ? (
              <div className="mt-4 rounded-lg bg-[#F6F5F2] py-8 text-center text-xs font-medium text-[#15803D]">
                {bi(
                  `ممتاز — جميع تقارير ${currentPeriodLabel} تم إيداع أرصدتها النقدية بالكامل دون ترحيل.`,
                  `Excellent — all reports in ${currentPeriodLabel} had their cash balances fully deposited.`,
                )}
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-start text-xs">
                  <thead>
                    <tr className="border-b border-[#E6E3DC] text-[#6E6A63]">
                      <th className="py-2 text-start font-semibold">{bi('التاريخ', 'Date')}</th>
                      <th className="py-2 text-start font-semibold">{bi('الفرع', 'Branch')}</th>
                      <th className="py-2 text-start font-semibold">{bi('المطلوب للإيداع', 'Expected Dep.')}</th>
                      <th className="py-2 text-start font-semibold">{bi('الإيداع الفعلي', 'Actual Deposit')}</th>
                      <th className="py-2 text-start font-semibold">{bi('الرصيد المرحّل', 'Carryover Balance')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E3DC]">
                    {carriedOverLog.slice(0, 10).map(({ report: r, requiredDepositHalalas, carriedOverBalanceHalalas }) => (
                      <tr key={r.reportId} className="hover:bg-[#F6F5F2]/70">
                        <td className="py-2.5 font-mono text-[#6E6A63] tabular-nums">{r.reportDate}</td>
                        <td className="py-2.5 font-medium text-[#161513]">
                          <Link to={`/reports/${r.reportId}`} className="hover:text-[#111111] hover:underline">
                            {r.branchName}
                          </Link>
                        </td>
                        <td className="py-2.5 font-mono font-semibold text-[#111111] tabular-nums" dir="ltr">
                          {formatSARFromHalalas(requiredDepositHalalas, false, lang)}
                        </td>
                        <td className="py-2.5 font-mono tabular-nums" dir="ltr">
                          {formatSARFromHalalas(r.depositHalalas, false, lang)}
                        </td>
                        <td
                          className={`py-2.5 font-mono font-bold tabular-nums ${
                            carriedOverBalanceHalalas > 0 ? 'text-[#8F7748]' : 'text-[#B91C1C]'
                          }`}
                          dir="ltr"
                        >
                          {formatSARFromHalalas(carriedOverBalanceHalalas, true, lang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
