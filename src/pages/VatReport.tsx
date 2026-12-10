import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Download,
  Printer,
  ReceiptText,
  RefreshCw,
  Settings,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../contexts/AuthContext';
import { AppLanguage, useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { fetchBranchesForUser } from '../services/branchService';
import {
  exportVatReportCsv,
  printVatReportPdf,
  VatBranchSummaryRow,
  VatMonthBreakdownRow,
} from '../services/exportService';
import {
  FeatureSettings,
  fetchFeatureSettings,
  readLocalFeatureSettings,
  subscribeFeatureSettings,
} from '../services/featureSettingsService';
import { parseArabicError } from '../services/firestoreError';
import { fetchReportsForUser } from '../services/reportService';
import { Branch, DailyReport } from '../types/erizq';
import {
  formatSARFromHalalas,
  getCurrencyUnit,
  getMonths,
  getRiyadhMonthIso,
  getRiyadhYear,
} from '../utils/finance';

type VatPeriodMode = 'quarterly' | 'monthly';
type QuarterIndex = 1 | 2 | 3 | 4;

interface QuarterMeta {
  id: QuarterIndex;
  label: string;
  shortLabel: string;
  months: string[];
  rangeText: string;
}

function getQuarters(lang: AppLanguage): QuarterMeta[] {
  if (lang === 'en') {
    return [
      { id: 1, label: 'First Quarter (Q1)', shortLabel: 'Q1', months: ['01', '02', '03'], rangeText: 'Jan – Mar' },
      { id: 2, label: 'Second Quarter (Q2)', shortLabel: 'Q2', months: ['04', '05', '06'], rangeText: 'Apr – Jun' },
      { id: 3, label: 'Third Quarter (Q3)', shortLabel: 'Q3', months: ['07', '08', '09'], rangeText: 'Jul – Sep' },
      { id: 4, label: 'Fourth Quarter (Q4)', shortLabel: 'Q4', months: ['10', '11', '12'], rangeText: 'Oct – Dec' },
    ];
  }
  return [
    { id: 1, label: 'الربع الأول (Q1)', shortLabel: 'الربع 1', months: ['01', '02', '03'], rangeText: 'يناير – مارس' },
    { id: 2, label: 'الربع الثاني (Q2)', shortLabel: 'الربع 2', months: ['04', '05', '06'], rangeText: 'أبريل – يونيو' },
    { id: 3, label: 'الربع الثالث (Q3)', shortLabel: 'الربع 3', months: ['07', '08', '09'], rangeText: 'يوليو – سبتمبر' },
    { id: 4, label: 'الربع الرابع (Q4)', shortLabel: 'الربع 4', months: ['10', '11', '12'], rangeText: 'أكتوبر – ديسمبر' },
  ];
}

function computeVatSplitHalalas(
  amountHalalas: number,
  ratePercent: number,
  inclusive: boolean,
): { grossHalalas: number; baseHalalas: number; vatHalalas: number } {
  const amt = Math.max(0, Math.round(amountHalalas || 0));
  if (ratePercent <= 0) {
    return { grossHalalas: amt, baseHalalas: amt, vatHalalas: 0 };
  }
  if (inclusive) {
    const baseHalalas = Math.round((amt * 100) / (100 + ratePercent));
    const vatHalalas = amt - baseHalalas;
    return { grossHalalas: amt, baseHalalas, vatHalalas };
  }
  const vatHalalas = Math.round((amt * ratePercent) / 100);
  return { grossHalalas: amt + vatHalalas, baseHalalas: amt, vatHalalas };
}

function getCurrentQuarter(): QuarterIndex {
  const currentMonthNum = Number(getRiyadhMonthIso().slice(5, 7));
  if (currentMonthNum <= 3) return 1;
  if (currentMonthNum <= 6) return 2;
  if (currentMonthNum <= 9) return 3;
  return 4;
}

export function VatReport() {
  const { profile } = useAuth();
  const { lang, isAr, bi } = useLanguage();
  const { notify } = useToast();

  const currentYear = getRiyadhYear();
  const currentMonth = getRiyadhMonthIso().slice(5, 7);

  const [featureSettings, setFeatureSettings] = useState<FeatureSettings>(() =>
    readLocalFeatureSettings(),
  );
  const [periodMode, setPeriodMode] = useState<VatPeriodMode>('quarterly');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedQuarter, setSelectedQuarter] = useState<QuarterIndex>(() => getCurrentQuarter());
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('all');

  const [branches, setBranches] = useState<Branch[]>([]);
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [loading, setLoading] = useState(true);

  const quarters = useMemo(() => getQuarters(lang), [lang]);
  const months = useMemo(() => getMonths(lang), [lang]);
  const currencyUnit = getCurrencyUnit(lang);

  useEffect(() => {
    const unsub = subscribeFeatureSettings((next) => setFeatureSettings(next));
    if (profile) {
      fetchFeatureSettings(profile)
        .then((s) => setFeatureSettings(s))
        .catch(() => {});
    }
    return unsub;
  }, [profile]);

  const loadData = async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const [brList, repList] = await Promise.all([
        fetchBranchesForUser(profile),
        fetchReportsForUser(profile, { maxResults: 1500 }),
      ]);
      setBranches(brList);
      setReports(repList);
    } catch (err) {
      notify(
        'error',
        bi('تعذر تحميل بيانات تقرير ضريبة القيمة المضافة', 'Failed to load VAT report data'),
        parseArabicError(err),
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid, selectedYear]);

  const activeQuarterMeta = quarters.find((q) => q.id === selectedQuarter) || quarters[0];
  const activeMonthMeta = months.find((m) => m.value === selectedMonth) || months[0];

  const activeMonthKeys = useMemo(() => {
    if (periodMode === 'monthly') {
      return [`${selectedYear}-${selectedMonth}`];
    }
    return activeQuarterMeta.months.map((m) => `${selectedYear}-${m}`);
  }, [periodMode, selectedYear, selectedMonth, activeQuarterMeta]);

  const filteredReports = useMemo(() => {
    const monthSet = new Set(activeMonthKeys);
    return reports.filter((r) => {
      if (!monthSet.has(r.reportMonth)) return false;
      if (selectedBranchId !== 'all' && r.branchId !== selectedBranchId) return false;
      return true;
    });
  }, [reports, activeMonthKeys, selectedBranchId]);

  const vatRate = featureSettings.vatRatePercent;
  const vatInclusive = featureSettings.vatInclusive;
  const includeExpensesEstimate = featureSettings.vatIncludeExpensesEstimate;

  const { branchRows, monthRows, totals } = useMemo(() => {
    const branchNameMap = new Map<string, string>();
    branches.forEach((b) => branchNameMap.set(b.branchId, b.branchName));

    const byBranch = new Map<
      string,
      {
        branchId: string;
        branchName: string;
        reportCount: number;
        rawSales: number;
        rawCash: number;
        rawCard: number;
        rawExpenses: number;
      }
    >();

    const byMonth = new Map<
      string,
      {
        monthKey: string;
        monthLabel: string;
        reportCount: number;
        rawSales: number;
        rawExpenses: number;
      }
    >();

    activeMonthKeys.forEach((mk) => {
      const mCode = mk.slice(5, 7);
      const mLabel = months.find((m) => m.value === mCode)?.label || mCode;
      byMonth.set(mk, {
        monthKey: mk,
        monthLabel: `${mLabel} ${selectedYear}`,
        reportCount: 0,
        rawSales: 0,
        rawExpenses: 0,
      });
    });

    for (const r of filteredReports) {
      const bEntry = byBranch.get(r.branchId) || {
        branchId: r.branchId,
        branchName: branchNameMap.get(r.branchId) || r.branchName,
        reportCount: 0,
        rawSales: 0,
        rawCash: 0,
        rawCard: 0,
        rawExpenses: 0,
      };
      bEntry.reportCount += 1;
      bEntry.rawSales += r.totalSalesHalalas;
      bEntry.rawCash += r.cashHalalas;
      bEntry.rawCard += r.cardHalalas;
      bEntry.rawExpenses += r.expensesHalalas;
      byBranch.set(r.branchId, bEntry);

      const mEntry = byMonth.get(r.reportMonth);
      if (mEntry) {
        mEntry.reportCount += 1;
        mEntry.rawSales += r.totalSalesHalalas;
        mEntry.rawExpenses += r.expensesHalalas;
      }
    }

    const computedBranchRows: VatBranchSummaryRow[] = Array.from(byBranch.values())
      .map((item) => {
        const salesVat = computeVatSplitHalalas(item.rawSales, vatRate, vatInclusive);
        const cashVat = computeVatSplitHalalas(item.rawCash, vatRate, vatInclusive);
        const cardVat = computeVatSplitHalalas(item.rawCard, vatRate, vatInclusive);
        const expVat = computeVatSplitHalalas(item.rawExpenses, vatRate, true);
        const estimatedInputVatHalalas = includeExpensesEstimate ? expVat.vatHalalas : 0;
        const netVatHalalas = Math.max(0, salesVat.vatHalalas - estimatedInputVatHalalas);

        return {
          branchId: item.branchId,
          branchName: item.branchName,
          reportCount: item.reportCount,
          grossSalesHalalas: salesVat.grossHalalas,
          cashSalesHalalas: cashVat.grossHalalas,
          cardSalesHalalas: cardVat.grossHalalas,
          taxableBaseHalalas: salesVat.baseHalalas,
          outputVatHalalas: salesVat.vatHalalas,
          expensesHalalas: item.rawExpenses,
          estimatedInputVatHalalas,
          netVatHalalas,
        };
      })
      .sort((a, b) => b.outputVatHalalas - a.outputVatHalalas);

    const computedMonthRows: VatMonthBreakdownRow[] = activeMonthKeys.map((mk) => {
      const m = byMonth.get(mk)!;
      const salesVat = computeVatSplitHalalas(m.rawSales, vatRate, vatInclusive);
      const expVat = computeVatSplitHalalas(m.rawExpenses, vatRate, true);
      return {
        monthKey: m.monthKey,
        monthLabel: m.monthLabel,
        reportCount: m.reportCount,
        grossSalesHalalas: salesVat.grossHalalas,
        taxableBaseHalalas: salesVat.baseHalalas,
        outputVatHalalas: salesVat.vatHalalas,
        expensesHalalas: m.rawExpenses,
        estimatedInputVatHalalas: includeExpensesEstimate ? expVat.vatHalalas : 0,
      };
    });

    const totalRawCash = filteredReports.reduce((s, r) => s + r.cashHalalas, 0);
    const totalRawCard = filteredReports.reduce((s, r) => s + r.cardHalalas, 0);
    const totalCashSplit = computeVatSplitHalalas(totalRawCash, vatRate, vatInclusive);
    const totalCardSplit = computeVatSplitHalalas(totalRawCard, vatRate, vatInclusive);

    const computedTotals = computedBranchRows.reduce(
      (acc, row) => ({
        reportCount: acc.reportCount + row.reportCount,
        grossSalesHalalas: acc.grossSalesHalalas + row.grossSalesHalalas,
        cashSalesHalalas: acc.cashSalesHalalas + row.cashSalesHalalas,
        cardSalesHalalas: acc.cardSalesHalalas + row.cardSalesHalalas,
        taxableBaseHalalas: acc.taxableBaseHalalas + row.taxableBaseHalalas,
        outputVatHalalas: acc.outputVatHalalas + row.outputVatHalalas,
        cashVatHalalas: totalCashSplit.vatHalalas,
        cardVatHalalas: totalCardSplit.vatHalalas,
        expensesHalalas: acc.expensesHalalas + row.expensesHalalas,
        estimatedInputVatHalalas: acc.estimatedInputVatHalalas + row.estimatedInputVatHalalas,
        netVatHalalas: acc.netVatHalalas + row.netVatHalalas,
      }),
      {
        reportCount: 0,
        grossSalesHalalas: 0,
        cashSalesHalalas: 0,
        cardSalesHalalas: 0,
        taxableBaseHalalas: 0,
        outputVatHalalas: 0,
        cashVatHalalas: totalCashSplit.vatHalalas,
        cardVatHalalas: totalCardSplit.vatHalalas,
        expensesHalalas: 0,
        estimatedInputVatHalalas: 0,
        netVatHalalas: 0,
      },
    );

    return { branchRows: computedBranchRows, monthRows: computedMonthRows, totals: computedTotals };
  }, [branches, filteredReports, activeMonthKeys, selectedYear, vatRate, vatInclusive, includeExpensesEstimate, months]);

  const periodKey =
    periodMode === 'quarterly'
      ? `${selectedYear}-Q${selectedQuarter}`
      : `${selectedYear}-${selectedMonth}`;
  const periodLabel =
    periodMode === 'quarterly'
      ? `${activeQuarterMeta.label} ${selectedYear}`
      : `${activeMonthMeta.label} ${selectedYear}`;
  const dateRangeLabel =
    periodMode === 'quarterly'
      ? `${activeQuarterMeta.rangeText} ${selectedYear}`
      : `${activeMonthMeta.label} ${selectedYear}`;
  const branchScopeLabel =
    selectedBranchId === 'all'
      ? bi('جميع الفروع', 'All Branches')
      : branches.find((b) => b.branchId === selectedBranchId)?.branchName || bi('فرع محدد', 'Selected Branch');

  const chartData = useMemo(() => {
    if (periodMode === 'quarterly') {
      return monthRows.map((m) => ({
        name: m.monthLabel.replace(` ${selectedYear}`, ''),
        base: Number((m.taxableBaseHalalas / 100).toFixed(2)),
        vat: Number((m.outputVatHalalas / 100).toFixed(2)),
      }));
    }
    return branchRows.slice(0, 10).map((b) => ({
      name: b.branchName.length > 16 ? `${b.branchName.slice(0, 15)}…` : b.branchName,
      base: Number((b.taxableBaseHalalas / 100).toFixed(2)),
      vat: Number((b.outputVatHalalas / 100).toFixed(2)),
    }));
  }, [periodMode, monthRows, branchRows, selectedYear]);

  const buildExportContext = () => ({
    periodKey,
    periodLabel,
    periodTypeLabel: periodMode === 'quarterly' ? bi('ربع سنوي', 'Quarterly') : bi('شهري', 'Monthly'),
    dateRangeLabel,
    branchScopeLabel,
    vatRatePercent: vatRate,
    vatInclusive,
    includeExpensesEstimate,
    taxNumber: featureSettings.vatTaxNumber,
    branchRows,
    monthRows,
    totals,
  });

  const handlePrintPdf = () => {
    printVatReportPdf(buildExportContext());
  };

  const handleExportCsv = async () => {
    const ok = await exportVatReportCsv(buildExportContext());
    if (ok) {
      notify('success', bi('تم تصدير تقرير ضريبة القيمة المضافة (CSV)', 'VAT Report exported to CSV'));
    }
  };

  const yearOptions = useMemo(() => {
    const years: number[] = [];
    for (let y = currentYear; y >= currentYear - 4; y -= 1) {
      years.push(y);
    }
    return years;
  }, [currentYear]);

  if (!featureSettings.vatEnabled) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-[#E6E3DC] bg-white p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#FAF7F0] text-[#8F7748]">
          <ReceiptText className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-base font-bold text-[#161513]">
          {bi('ميزة تقرير ضريبة القيمة المضافة (VAT 15%) موقوفة حالياً', 'VAT 15% Report Module is Currently Disabled')}
        </h2>
        <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-[#6E6A63]">
          {bi(
            'هذه الميزة اختيارية ويمكنك إعادة تفعيلها في أي وقت من صفحة الإعدادات لإظهار التقرير الضريبي الشهري والربع سنوي في القائمة الجانبية.',
            'This optional module can be re-enabled anytime from Settings to show monthly and quarterly VAT returns in the sidebar.',
          )}
        </p>
        <Link
          to="/settings"
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#111111] px-5 py-2.5 text-xs font-semibold text-[#EAE6DF] transition-colors hover:bg-[#262421]"
        >
          <Settings className="h-4 w-4 text-[#C6B697]" />
          <span>{bi('تفعيل من الإعدادات', 'Enable in Settings')}</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Controls Bar */}
      <div className="rounded-2xl border border-[#E6E3DC] bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6A63]">
              <span className="font-semibold text-[#8F7748]">
                {bi(`ضريبة القيمة المضافة (${vatRate}%)`, `Value Added Tax (${vatRate}%)`)}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {vatInclusive
                  ? bi('المبيعات شاملة للضريبة', 'Sales are VAT-inclusive')
                  : bi('الضريبة مضافة على المبيعات', 'VAT added on top of sales')}
              </span>
              {featureSettings.vatTaxNumber && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    {bi('الرقم الضريبي:', 'VAT No.:')} {featureSettings.vatTaxNumber}
                  </span>
                </>
              )}
            </div>
            <h2 className="mt-1 text-lg font-bold text-[#161513]">
              {bi(`تقرير الإقرار الضريبي — ${periodLabel}`, `VAT Return Summary — ${periodLabel}`)}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E6E3DC] bg-white px-3.5 py-2 text-xs font-semibold text-[#161513] transition-colors hover:bg-[#F6F5F2] whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{bi('تحديث', 'Refresh')}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E6E3DC] bg-white px-3.5 py-2 text-xs font-semibold text-[#161513] transition-colors hover:bg-[#F6F5F2] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-[#8F7748]" />
              <span>{bi('تصدير CSV', 'Export CSV')}</span>
            </button>

            <button
              type="button"
              onClick={handlePrintPdf}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#111111] px-4 py-2 text-xs font-semibold text-[#EAE6DF] transition-colors hover:bg-[#262421] whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5 text-[#C6B697]" />
              <span>{bi('تقرير ضريبي PDF', 'VAT Report PDF')}</span>
            </button>

            <Link
              to="/settings"
              title={bi('إعدادات الضريبة', 'VAT Settings')}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#E6E3DC] bg-white text-[#6E6A63] transition-colors hover:bg-[#F6F5F2] hover:text-[#111111]"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </Link>
          </div>
        </div>

        {/* Period & Branch Filter Row */}
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[#E6E3DC] pt-4">
          {/* Segmented Control: Quarterly vs Monthly */}
          <div className="inline-flex items-center rounded-xl bg-[#F6F5F2] p-1">
            <button
              type="button"
              onClick={() => setPeriodMode('quarterly')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                periodMode === 'quarterly'
                  ? 'bg-[#111111] text-[#EAE6DF]'
                  : 'text-[#6E6A63] hover:text-[#161513]'
              }`}
            >
              {bi('ربع سنوي (Q1–Q4)', 'Quarterly (Q1–Q4)')}
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('monthly')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                periodMode === 'monthly'
                  ? 'bg-[#111111] text-[#EAE6DF]'
                  : 'text-[#6E6A63] hover:text-[#161513]'
              }`}
            >
              {bi('شهري', 'Monthly')}
            </button>
          </div>

          {/* Year Select */}
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            aria-label={bi('السنة', 'Year')}
            className="min-h-[38px] rounded-xl border border-[#E6E3DC] bg-white px-3 py-1.5 font-mono text-xs font-semibold text-[#161513] focus:border-[#111111] focus:outline-none"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          {/* Quarter or Month Selector */}
          {periodMode === 'quarterly' ? (
            <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-[#F6F5F2] p-1">
              {quarters.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setSelectedQuarter(q.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    selectedQuarter === q.id
                      ? 'bg-white text-[#111111] shadow-xs ring-1 ring-[#DFD8CA]'
                      : 'text-[#6E6A63] hover:text-[#161513]'
                  }`}
                >
                  {q.shortLabel} ({q.rangeText})
                </button>
              ))}
            </div>
          ) : (
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              aria-label={bi('الشهر', 'Month')}
              className="min-h-[38px] rounded-xl border border-[#E6E3DC] bg-white px-3 py-1.5 text-xs font-semibold text-[#161513] focus:border-[#111111] focus:outline-none"
            >
              {months.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label} {selectedYear}
                </option>
              ))}
            </select>
          )}

          {/* Branch Filter */}
          <select
            value={selectedBranchId}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            aria-label={bi('تصفية حسب الفرع', 'Filter by branch')}
            className="min-h-[38px] rounded-xl border border-[#E6E3DC] bg-white px-3 py-1.5 text-xs font-semibold text-[#161513] focus:border-[#111111] focus:outline-none"
          >
            <option value="all">{bi(`جميع الفروع (${branches.length})`, `All Branches (${branches.length})`)}</option>
            {branches.map((b) => (
              <option key={b.branchId} value={b.branchId}>
                {b.branchName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 4 Executive VAT KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-[#E6E3DC] bg-white p-5">
          <p className="text-xs font-medium text-[#6E6A63]">
            {vatInclusive
              ? bi('إجمالي المبيعات (شامل الضريبة)', 'Gross Sales (VAT Inclusive)')
              : bi('إجمالي المبيعات (بعد إضافة الضريبة)', 'Gross Sales (Including VAT)')}
          </p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#111111]" dir="ltr">
            {formatSARFromHalalas(totals.grossSalesHalalas, true, lang)}
          </p>
          <p className="mt-1.5 text-[11px] text-[#6E6A63]">
            {bi(`إجمالي ${totals.reportCount} تقرير يومي · ${dateRangeLabel}`, `${totals.reportCount} daily reports · ${dateRangeLabel}`)}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E6E3DC] bg-white p-5">
          <p className="text-xs font-medium text-[#6E6A63]">
            {bi('المبيعات الخاضعة للضريبة (الوعاء)', 'Taxable Base (Excl. VAT)')}
          </p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#161513]" dir="ltr">
            {formatSARFromHalalas(totals.taxableBaseHalalas, true, lang)}
          </p>
          <p className="mt-1.5 text-[11px] text-[#6E6A63]">
            {bi(`صافي قيمة المبيعات قبل ضريبة ${vatRate}%`, `Net sales value before ${vatRate}% VAT`)}
          </p>
        </div>

        <div className="rounded-2xl border border-[#DFD8CA] bg-[#FAF7F0] p-5">
          <p className="text-xs font-semibold text-[#8F7748]">
            {bi(`ضريبة المخرجات المستحقة (${vatRate}%)`, `Output VAT Payable (${vatRate}%)`)}
          </p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#8F7748]" dir="ltr">
            {formatSARFromHalalas(totals.outputVatHalalas, true, lang)}
          </p>
          <p className="mt-1.5 text-[11px] text-[#6E6A63]">
            {bi('إجمالي ضريبة القيمة المضافة على المبيعات', 'Total VAT collected on sales')}
          </p>
        </div>

        {includeExpensesEstimate ? (
          <div className="rounded-2xl border border-[#E6E3DC] bg-[#111111] p-5 text-[#EAE6DF]">
            <p className="text-xs font-medium text-[#C6B697]">
              {bi('صافي الضريبة التقديري للسداد', 'Estimated Net VAT Payable')}
            </p>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-white" dir="ltr">
              {formatSARFromHalalas(totals.netVatHalalas, true, lang)}
            </p>
            <p className="mt-1.5 text-[11px] text-[#BDB7AC]">
              {bi(
                `بعد خصم تقديري لضريبة المصروفات (${formatSARFromHalalas(totals.estimatedInputVatHalalas, true, lang)})`,
                `After est. input VAT on expenses (${formatSARFromHalalas(totals.estimatedInputVatHalalas, true, lang)})`,
              )}
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-[#E6E3DC] bg-white p-5">
            <p className="text-xs font-medium text-[#6E6A63]">
              {bi('توزيع الضريبة حسب التحصيل', 'VAT Split by Payment Channel')}
            </p>
            <div className="mt-2 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#6E6A63]">{bi('ضريبة الكاش', 'Cash VAT')}</span>
                <span className="font-mono font-bold tabular-nums text-[#161513]" dir="ltr">
                  {formatSARFromHalalas(totals.cashVatHalalas, true, lang)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#6E6A63]">{bi('ضريبة الشبكة', 'Card VAT')}</span>
                <span className="font-mono font-bold tabular-nums text-[#161513]" dir="ltr">
                  {formatSARFromHalalas(totals.cardVatHalalas, true, lang)}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Quarterly Month Breakdown + Chart */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div
          className={`rounded-2xl border border-[#E6E3DC] bg-white p-5 ${
            periodMode === 'quarterly' ? 'lg:col-span-7' : 'lg:col-span-12'
          }`}
        >
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#161513]">
                {periodMode === 'quarterly'
                  ? bi('المقارنة الشهرية للوعاء الضريبي والضريبة المستحقة', 'Monthly Taxable Base vs Output VAT')
                  : bi('توزيع الوعاء الضريبي والضريبة حسب الفروع', 'Taxable Base & VAT by Branch')}
              </h3>
              <p className="mt-0.5 text-xs text-[#6E6A63]">
                {bi('القيم بالريال السعودي (SAR)', 'Amounts in Saudi Riyals (SAR)')}
              </p>
            </div>
          </div>

          {loading ? (
            <div className="h-64 animate-pulse rounded-xl bg-[#F6F5F2]" />
          ) : chartData.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-xs text-[#6E6A63]">
              {bi(`لا توجد بيانات مبيعات مسجلة خلال ${periodLabel}.`, `No sales recorded during ${periodLabel}.`)}
            </div>
          ) : (
            <div className="h-64 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#ECE8DF" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#6E6A63' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#6E6A63' }} />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      `${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })} ${currencyUnit}`,
                      name === 'base'
                        ? bi('الوعاء الخاضع (قبل الضريبة)', 'Taxable Base (Excl. VAT)')
                        : bi(`ضريبة القيمة المضافة (${vatRate}%)`, `VAT (${vatRate}%)`),
                    ]}
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #E6E3DC',
                      fontSize: '12px',
                      direction: isAr ? 'rtl' : 'ltr',
                    }}
                  />
                  <Legend
                    formatter={(val) =>
                      val === 'base'
                        ? bi('الوعاء الخاضع (قبل الضريبة)', 'Taxable Base (Excl. VAT)')
                        : bi(`ضريبة القيمة المضافة (${vatRate}%)`, `VAT (${vatRate}%)`)
                    }
                    wrapperStyle={{ fontSize: '12px' }}
                  />
                  <Bar dataKey="base" fill="#111111" radius={[6, 6, 0, 0]} maxBarSize={44} />
                  <Bar dataKey="vat" fill="#C6B697" radius={[6, 6, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {periodMode === 'quarterly' && (
          <div className="rounded-2xl border border-[#E6E3DC] bg-white p-5 lg:col-span-5">
            <h3 className="text-sm font-bold text-[#161513]">
              {bi(`أشهر ${activeQuarterMeta.label}`, `Months in ${activeQuarterMeta.label}`)}
            </h3>
            <p className="mt-0.5 text-xs text-[#6E6A63]">
              {bi('تفصيل المبيعات والضريبة لكل شهر داخل الربع', 'Monthly sales and VAT breakdown within the quarter')}
            </p>

            <div className="mt-4 divide-y divide-[#E6E3DC]">
              {monthRows.map((m) => (
                <div key={m.monthKey} className="flex items-center justify-between gap-3 py-3.5">
                  <div>
                    <p className="text-xs font-bold text-[#161513]">{m.monthLabel}</p>
                    <p className="mt-0.5 text-[11px] text-[#6E6A63]">
                      {bi(`${m.reportCount} تقرير · الوعاء:`, `${m.reportCount} reports · Base:`)}{' '}
                      <span className="font-mono tabular-nums" dir="ltr">
                        {formatSARFromHalalas(m.taxableBaseHalalas, false, lang)}
                      </span>
                    </p>
                  </div>
                  <div className="text-end">
                    <p className="font-mono text-sm font-bold tabular-nums text-[#8F7748]" dir="ltr">
                      {formatSARFromHalalas(m.outputVatHalalas, true, lang)}
                    </p>
                    <p className="font-mono text-[11px] tabular-nums text-[#6E6A63]" dir="ltr">
                      {bi('إجمالي:', 'Gross:')} {formatSARFromHalalas(m.grossSalesHalalas, false, lang)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Per-Branch VAT Table */}
      <div className="rounded-2xl border border-[#E6E3DC] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E3DC] px-5 py-4">
          <div>
            <h3 className="text-sm font-bold text-[#161513]">
              {bi('تفصيل ضريبة القيمة المضافة حسب الفروع', 'VAT Breakdown by Branch')}
            </h3>
            <p className="mt-0.5 text-xs text-[#6E6A63]">
              {periodLabel} · {branchScopeLabel}
            </p>
          </div>
          <span className="text-xs text-[#6E6A63]">
            {bi(`${branchRows.length} فرع · ${totals.reportCount} تقرير`, `${branchRows.length} branches · ${totals.reportCount} reports`)}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-start text-xs">
            <thead>
              <tr className="border-b border-[#E6E3DC] bg-[#FAF8F4] text-[#6E6A63]">
                <th className="px-4 py-3 text-start font-semibold">{bi('الفرع', 'Branch')}</th>
                <th className="px-3 py-3 text-center font-semibold">{bi('التقارير', 'Reports')}</th>
                <th className="px-3 py-3 text-end font-semibold">{bi('إجمالي المبيعات', 'Gross Sales')}</th>
                <th className="px-3 py-3 text-end font-semibold">{bi('قبل الضريبة (الوعاء)', 'Taxable Base')}</th>
                <th className="px-3 py-3 text-end font-semibold">{bi(`الضريبة (${vatRate}%)`, `VAT (${vatRate}%)`)}</th>
                <th className="px-3 py-3 text-end font-semibold">{bi('الكاش', 'Cash')}</th>
                <th className="px-3 py-3 text-end font-semibold">{bi('الشبكة', 'Card')}</th>
                {includeExpensesEstimate ? (
                  <>
                    <th className="px-3 py-3 text-end font-semibold">{bi('ضريبة المصروفات', 'Est. Input VAT')}</th>
                    <th className="px-4 py-3 text-end font-semibold">{bi('صافي الضريبة', 'Net VAT')}</th>
                  </>
                ) : (
                  <th className="px-4 py-3 text-end font-semibold">{bi('الحصة', 'Share')}</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E3DC]">
              {loading ? (
                <tr>
                  <td colSpan={includeExpensesEstimate ? 9 : 8} className="px-4 py-10 text-center text-[#6E6A63]">
                    {bi('جاري احتساب بيانات ضريبة القيمة المضافة...', 'Calculating VAT figures...')}
                  </td>
                </tr>
              ) : branchRows.length === 0 ? (
                <tr>
                  <td colSpan={includeExpensesEstimate ? 9 : 8} className="px-4 py-10 text-center text-[#6E6A63]">
                    {bi(`لا توجد تقارير مبيعات مسجلة في ${periodLabel}.`, `No sales reports recorded for ${periodLabel}.`)}
                  </td>
                </tr>
              ) : (
                branchRows.map((row) => {
                  const sharePct =
                    totals.outputVatHalalas > 0
                      ? ((row.outputVatHalalas / totals.outputVatHalalas) * 100).toFixed(1)
                      : '0.0';
                  return (
                    <tr key={row.branchId} className="transition-colors hover:bg-[#FAF8F4]">
                      <td className="px-4 py-3 font-semibold text-[#161513]">{row.branchName}</td>
                      <td className="px-3 py-3 text-center font-mono tabular-nums text-[#6E6A63]">
                        {row.reportCount}
                      </td>
                      <td className="px-3 py-3 text-end font-mono font-semibold tabular-nums text-[#111111]" dir="ltr">
                        {formatSARFromHalalas(row.grossSalesHalalas, false, lang)}
                      </td>
                      <td className="px-3 py-3 text-end font-mono tabular-nums text-[#161513]" dir="ltr">
                        {formatSARFromHalalas(row.taxableBaseHalalas, false, lang)}
                      </td>
                      <td className="px-3 py-3 text-end font-mono font-bold tabular-nums text-[#8F7748]" dir="ltr">
                        {formatSARFromHalalas(row.outputVatHalalas, false, lang)}
                      </td>
                      <td className="px-3 py-3 text-end font-mono tabular-nums text-[#6E6A63]" dir="ltr">
                        {formatSARFromHalalas(row.cashSalesHalalas, false, lang)}
                      </td>
                      <td className="px-3 py-3 text-end font-mono tabular-nums text-[#6E6A63]" dir="ltr">
                        {formatSARFromHalalas(row.cardSalesHalalas, false, lang)}
                      </td>
                      {includeExpensesEstimate ? (
                        <>
                          <td className="px-3 py-3 text-end font-mono tabular-nums text-[#15803D]" dir="ltr">
                            {formatSARFromHalalas(row.estimatedInputVatHalalas, false, lang)}
                          </td>
                          <td className="px-4 py-3 text-end font-mono font-bold tabular-nums text-[#111111]" dir="ltr">
                            {formatSARFromHalalas(row.netVatHalalas, false, lang)}
                          </td>
                        </>
                      ) : (
                        <td className="px-4 py-3 text-end font-mono tabular-nums text-[#6E6A63]" dir="ltr">
                          {sharePct}%
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
            {branchRows.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-[#111111] bg-[#EFECE6] font-bold text-[#111111]">
                  <td className="px-4 py-3">{bi('الإجمالي الكلي', 'Grand Total')}</td>
                  <td className="px-3 py-3 text-center font-mono tabular-nums">{totals.reportCount}</td>
                  <td className="px-3 py-3 text-end font-mono tabular-nums" dir="ltr">
                    {formatSARFromHalalas(totals.grossSalesHalalas, false, lang)}
                  </td>
                  <td className="px-3 py-3 text-end font-mono tabular-nums" dir="ltr">
                    {formatSARFromHalalas(totals.taxableBaseHalalas, false, lang)}
                  </td>
                  <td className="px-3 py-3 text-end font-mono tabular-nums text-[#8F7748]" dir="ltr">
                    {formatSARFromHalalas(totals.outputVatHalalas, false, lang)}
                  </td>
                  <td className="px-3 py-3 text-end font-mono tabular-nums" dir="ltr">
                    {formatSARFromHalalas(totals.cashSalesHalalas, false, lang)}
                  </td>
                  <td className="px-3 py-3 text-end font-mono tabular-nums" dir="ltr">
                    {formatSARFromHalalas(totals.cardSalesHalalas, false, lang)}
                  </td>
                  {includeExpensesEstimate ? (
                    <>
                      <td className="px-3 py-3 text-end font-mono tabular-nums text-[#15803D]" dir="ltr">
                        {formatSARFromHalalas(totals.estimatedInputVatHalalas, false, lang)}
                      </td>
                      <td className="px-4 py-3 text-end font-mono tabular-nums" dir="ltr">
                        {formatSARFromHalalas(totals.netVatHalalas, false, lang)}
                      </td>
                    </>
                  ) : (
                    <td className="px-4 py-3 text-end font-mono tabular-nums" dir="ltr">
                      100%
                    </td>
                  )}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
