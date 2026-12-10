import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpLeft,
  ArrowUpRight,
  BellRing,
  Building2,
  Calendar,
  Download,
  FilePlus2,
  Printer,
  RefreshCw,
  Target,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ReportStatusText } from '../components/common/StatusLabel';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { BranchHome } from './BranchHome';
import { fetchBranchesForUser } from '../services/branchService';
import { exportReportsToExcel, printReportsAsPdf } from '../services/exportService';
import {
  FeatureSettings,
  fetchFeatureSettings,
  readLocalFeatureSettings,
  subscribeFeatureSettings,
} from '../services/featureSettingsService';
import { parseArabicError } from '../services/firestoreError';
import {
  checkAndNotifyMissingBranchReports,
  formatAlertHourArabic,
} from '../services/missingReportAlertService';
import { fetchReportsForUser } from '../services/reportService';
import { fetchMonthlyTargets, getMonthProgressInfo } from '../services/targetService';
import { Branch, DailyReport } from '../types/erizq';
import {
  computeBranchCashLedger,
  formatArabicDate,
  formatRiyadhTimeOnly,
  formatSARFromHalalas,
  getCurrencyUnit,
  getIsoWeekday,
  getLatestBranchCarryoverMap,
  getRiyadhMonthIso,
  getRiyadhTodayIso,
  shiftIsoDate,
} from '../utils/finance';

type RangePreset = 'today' | '7d' | '30d' | 'month' | 'custom';
type MissingFilter = 'all' | 'missing' | 'submitted' | 'pending_approval';

export function Dashboard() {
  const { profile } = useAuth();
  if (profile && profile.role !== 'admin') {
    return <BranchHome />;
  }
  return <AdminDashboard />;
}

function AdminDashboard() {
  const { profile } = useAuth();
  const { lang, isAr, bi } = useLanguage();
  const { notify } = useToast();

  const todayIso = getRiyadhTodayIso();
  const currentMonthIso = getRiyadhMonthIso();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [monthTargets, setMonthTargets] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [preset, setPreset] = useState<RangePreset>('30d');
  const [startDate, setStartDate] = useState(shiftIsoDate(todayIso, -29));
  const [endDate, setEndDate] = useState(todayIso);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('all');

  // Missing report detection state
  const [checkDate, setCheckDate] = useState(todayIso);
  const [missingFilter, setMissingFilter] = useState<MissingFilter>('all');
  const [featureSettings, setFeatureSettings] = useState<FeatureSettings>(() =>
    readLocalFeatureSettings(),
  );
  const [sendingMissingAlert, setSendingMissingAlert] = useState(false);

  const currencyUnit = getCurrencyUnit(lang);
  const ActionArrow = isAr ? ArrowUpLeft : ArrowUpRight;

  useEffect(() => {
    const unsub = subscribeFeatureSettings((next) => setFeatureSettings(next));
    if (profile?.role === 'admin') {
      fetchFeatureSettings(profile)
        .then((loaded) => setFeatureSettings(loaded))
        .catch(() => {});
    }
    return unsub;
  }, [profile?.uid, profile?.role]);

  const handleRunMissingAlertForCheckDate = async () => {
    if (!profile || sendingMissingAlert) return;
    setSendingMissingAlert(true);
    try {
      const res = await checkAndNotifyMissingBranchReports(profile, featureSettings, {
        force: true,
        overrideDate: checkDate,
      });
      if (res.missingBranches.length === 0) {
        notify(
          'success',
          bi('جميع الفروع النشطة أرسلت تقاريرها', 'All active branches have submitted their reports'),
          bi(`تاريخ ${formatArabicDate(checkDate, lang)}`, `Date: ${formatArabicDate(checkDate, lang)}`),
        );
      } else if (res.createdCount > 0) {
        notify(
          'warning',
          bi(`تم إرسال ${res.createdCount} تنبيه للأدمن`, `Sent ${res.createdCount} alert(s) to Admin`),
          bi(
            `الفروع المتأخرة: ${res.missingBranches.map((b) => b.branchName).join('، ')}`,
            `Missing branches: ${res.missingBranches.map((b) => b.branchName).join(', ')}`,
          ),
        );
      } else {
        notify(
          'info',
          bi(
            `تم تسجيل تنبيهات المتأخرين مسبقاً (${res.missingBranches.length} فرع)`,
            `Missing alerts already logged (${res.missingBranches.length} branches)`,
          ),
          bi(
            `الفروع المتأخرة: ${res.missingBranches.map((b) => b.branchName).join('، ')}`,
            `Missing branches: ${res.missingBranches.map((b) => b.branchName).join(', ')}`,
          ),
        );
      }
    } catch (err) {
      notify(
        'error',
        bi('تعذر إرسال تنبيه الفروع المتأخرة', 'Failed to send missing branch alert'),
        parseArabicError(err),
      );
    } finally {
      setSendingMissingAlert(false);
    }
  };

  const loadData = async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const [brList, repList, targetsMap] = await Promise.all([
        fetchBranchesForUser(profile),
        fetchReportsForUser(profile, { maxResults: 500 }),
        fetchMonthlyTargets(profile, currentMonthIso),
      ]);
      setBranches(brList);
      setReports(repList);
      setMonthTargets(targetsMap);
    } catch (err) {
      notify('error', bi('تعذر تحميل بيانات لوحة التحكم', 'Failed to load dashboard data'), parseArabicError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  const applyPreset = (next: RangePreset) => {
    setPreset(next);
    if (next === 'today') {
      setStartDate(todayIso);
      setEndDate(todayIso);
    } else if (next === '7d') {
      setStartDate(shiftIsoDate(todayIso, -6));
      setEndDate(todayIso);
    } else if (next === '30d') {
      setStartDate(shiftIsoDate(todayIso, -29));
      setEndDate(todayIso);
    } else if (next === 'month') {
      setStartDate(`${getRiyadhMonthIso()}-01`);
      setEndDate(todayIso);
    }
  };

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (r.reportDate < startDate || r.reportDate > endDate) return false;
      if (selectedBranchId !== 'all' && r.branchId !== selectedBranchId) return false;
      return true;
    });
  }, [reports, startDate, endDate, selectedBranchId]);

  const ledgerMap = useMemo(() => computeBranchCashLedger(reports), [reports]);

  const latestBranchCarryover = useMemo(() => getLatestBranchCarryoverMap(reports), [reports]);

  const totalCarriedOverBalance = useMemo(() => {
    if (selectedBranchId !== 'all') {
      return latestBranchCarryover.get(selectedBranchId)?.carriedOverBalanceHalalas ?? 0;
    }
    let sum = 0;
    latestBranchCarryover.forEach((entry) => {
      sum += entry.carriedOverBalanceHalalas;
    });
    return sum;
  }, [latestBranchCarryover, selectedBranchId]);

  const kpis = useMemo(() => {
    return filteredReports.reduce(
      (acc, r) => ({
        totalSales: acc.totalSales + r.totalSalesHalalas,
        cash: acc.cash + r.cashHalalas,
        card: acc.card + r.cardHalalas,
        expenses: acc.expenses + r.expensesHalalas,
        deposit: acc.deposit + r.depositHalalas,
        netSales: acc.netSales + r.netSalesHalalas,
      }),
      { totalSales: 0, cash: 0, card: 0, expenses: 0, deposit: 0, netSales: 0 },
    );
  }, [filteredReports]);

  const currentMonthTargetSummary = useMemo(() => {
    const activeIds = new Set(
      branches
        .filter((b) => b.status === 'active' && (selectedBranchId === 'all' || b.branchId === selectedBranchId))
        .map((b) => b.branchId),
    );
    let targetHalalas = 0;
    Object.entries(monthTargets).forEach(([bId, val]) => {
      if (activeIds.size === 0 || activeIds.has(bId)) {
        targetHalalas += val;
      }
    });
    const actualHalalas = reports
      .filter((r) => r.reportMonth === currentMonthIso && (selectedBranchId === 'all' || r.branchId === selectedBranchId))
      .reduce((s, r) => s + r.totalSalesHalalas, 0);
    const pct = targetHalalas > 0 ? (actualHalalas / targetHalalas) * 100 : 0;
    const progress = getMonthProgressInfo(currentMonthIso);
    return {
      targetHalalas,
      actualHalalas,
      remainingHalalas: Math.max(0, targetHalalas - actualHalalas),
      pct,
      progress,
    };
  }, [branches, monthTargets, reports, currentMonthIso, selectedBranchId]);

  const dailyTrendData = useMemo(() => {
    const map = new Map<string, { date: string; totalSales: number; cash: number; card: number; netSales: number }>();
    filteredReports.forEach((r) => {
      const existing = map.get(r.reportDate) || {
        date: r.reportDate.slice(5),
        totalSales: 0,
        cash: 0,
        card: 0,
        netSales: 0,
      };
      existing.totalSales += r.totalSalesHalalas / 100;
      existing.cash += r.cashHalalas / 100;
      existing.card += r.cardHalalas / 100;
      existing.netSales += r.netSalesHalalas / 100;
      map.set(r.reportDate, existing);
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => ({
        ...v,
        totalSales: Number(v.totalSales.toFixed(2)),
        cash: Number(v.cash.toFixed(2)),
        card: Number(v.card.toFixed(2)),
        netSales: Number(v.netSales.toFixed(2)),
      }));
  }, [filteredReports]);

  const branchPerformanceData = useMemo(() => {
    const map = new Map<string, { branchName: string; totalSales: number; netSales: number; cash: number; card: number }>();
    filteredReports.forEach((r) => {
      const entry = map.get(r.branchId) || {
        branchName: r.branchName,
        totalSales: 0,
        netSales: 0,
        cash: 0,
        card: 0,
      };
      entry.totalSales += r.totalSalesHalalas / 100;
      entry.netSales += r.netSalesHalalas / 100;
      entry.cash += r.cashHalalas / 100;
      entry.card += r.cardHalalas / 100;
      map.set(r.branchId, entry);
    });
    return Array.from(map.values())
      .sort((a, b) => b.totalSales - a.totalSales)
      .map((v) => ({
        ...v,
        totalSales: Number(v.totalSales.toFixed(2)),
        netSales: Number(v.netSales.toFixed(2)),
      }));
  }, [filteredReports]);

  // Automatic missing report detection (respecting active branches, operatingDays, and no future dates)
  const missingDetectionRows = useMemo(() => {
    if (checkDate > todayIso) return [];
    const weekday = getIsoWeekday(checkDate);
    const reportsByBranch = new Map<string, DailyReport>();
    reports
      .filter((r) => r.reportDate === checkDate)
      .forEach((r) => reportsByBranch.set(r.branchId, r));

    return branches
      .filter((b) => b.status === 'active')
      .filter((b) => !b.operatingDays || b.operatingDays.length === 0 || b.operatingDays.includes(weekday))
      .map((b) => {
        const rep = reportsByBranch.get(b.branchId);
        return {
          branch: b,
          report: rep || null,
          status: rep ? rep.status : ('missing' as const),
        };
      });
  }, [branches, reports, checkDate, todayIso]);

  const filteredMissingRows = useMemo(() => {
    if (missingFilter === 'all') return missingDetectionRows;
    return missingDetectionRows.filter((row) => row.status === missingFilter);
  }, [missingDetectionRows, missingFilter]);

  const missingCount = missingDetectionRows.filter((r) => r.status === 'missing').length;
  const pendingApprovalReports = useMemo(
    () => reports.filter((r) => r.status === 'pending_approval'),
    [reports],
  );

  const selectedBranchLabel =
    selectedBranchId === 'all'
      ? bi('جميع الفروع', 'All Branches')
      : branches.find((b) => b.branchId === selectedBranchId)?.branchName || bi('فرع محدد', 'Selected Branch');

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const ok = await exportReportsToExcel({
        title: bi('ملخص لوحة التحكم — تقارير المبيعات اليومية', 'Dashboard Summary — Daily Sales Reports'),
        dateRangeLabel: bi(`${startDate} إلى ${endDate}`, `${startDate} to ${endDate}`),
        branchLabel: selectedBranchLabel,
        reports: filteredReports,
        allReports: reports,
      });
      if (ok) {
        notify('success', bi('تم تصدير ملف Excel بنجاح', 'Excel file exported successfully'));
      }
    } catch (err) {
      notify('error', bi('فشل تصدير ملف Excel', 'Failed to export Excel'), parseArabicError(err));
    } finally {
      setExporting(false);
    }
  };

  const handlePrintPdf = () => {
    printReportsAsPdf({
      title: bi('ملخص لوحة التحكم — تقارير المبيعات اليومية', 'Dashboard Summary — Daily Sales Reports'),
      dateRangeLabel: bi(`${startDate} إلى ${endDate}`, `${startDate} to ${endDate}`),
      branchLabel: selectedBranchLabel,
      reports: filteredReports,
      allReports: reports,
    });
  };

  return (
    <div className="space-y-6">
      {/* Executive Admin Header Banner */}
      <section className="rounded-2xl bg-[#111111] px-5 py-5 text-[#EAE6DF] sm:px-6 sm:py-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold tracking-wide text-[#C6B697]">
              {bi('الإدارة العامة · عماد رزق', 'HEAD OFFICE · EMAD RIZQ')}
            </p>
            <h2 className="mt-1 text-lg font-bold text-[#EAE6DF] sm:text-xl">
              {bi('ملخص الأداء المالي لجميع الفروع', 'Financial Performance Overview')}
            </h2>
            <p className="mt-1 text-xs text-[#BDB7AC]">
              {bi(
                'متابعة فورية لإجمالي المبيعات، الكاش، الشبكة، فوارق الإيداع، ورصد الفروع غير المرسلة يومياً.',
                'Real-time tracking of total sales, cash, card collections, deposit carryovers, and missing daily reports.',
              )}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              to="/monthly-reports"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-[#EAE6DF] transition-colors hover:bg-white/10 whitespace-nowrap"
            >
              <Target className="h-4 w-4 text-[#C6B697]" />
              <span>{bi('الأهداف والإغلاق', 'Targets & Closing')}</span>
            </Link>
            <Link
              to="/branches"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-[#EAE6DF] transition-colors hover:bg-white/10 whitespace-nowrap"
            >
              <Building2 className="h-4 w-4 text-[#C6B697]" />
              <span>{bi(`إدارة الفروع (${branches.length})`, `Branches (${branches.length})`)}</span>
            </Link>
            <Link
              to="/reports"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#C6B697] px-3.5 py-2 text-xs font-bold text-[#111111] transition-colors hover:bg-[#D4C6AA] whitespace-nowrap"
            >
              <span>{bi('كافة التقارير', 'All Reports')}</span>
              <ActionArrow className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </section>

      {/* Filter & Actions Bar */}
      <section className="rounded-xl border border-[#E6E3DC] bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex max-w-full items-center overflow-x-auto rounded-xl bg-[#F6F5F2] p-1">
              {(
                [
                  { id: 'today', label: bi('اليوم', 'Today') },
                  { id: '7d', label: bi('7 أيام', '7 Days') },
                  { id: '30d', label: bi('30 يوماً', '30 Days') },
                  { id: 'month', label: bi('هذا الشهر', 'This Month') },
                  { id: 'custom', label: bi('نطاق مخصص', 'Custom') },
                ] as { id: RangePreset; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => applyPreset(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    preset === tab.id
                      ? 'bg-[#111111] text-white'
                      : 'text-[#6E6A63] hover:text-[#161513]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {preset === 'custom' && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={startDate}
                  max={endDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="rounded-lg border border-[#E6E3DC] bg-white px-3 py-1.5 font-mono text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
                />
                <span className="text-xs text-[#6E6A63]">{bi('إلى', 'to')}</span>
                <input
                  type="date"
                  value={endDate}
                  min={startDate}
                  max={todayIso}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="rounded-lg border border-[#E6E3DC] bg-white px-3 py-1.5 font-mono text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
                />
              </div>
            )}

            {profile?.role === 'admin' && (
              <select
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs font-medium text-[#161513] focus:border-[#111111] focus:outline-none"
              >
                <option value="all">{bi(`جميع الفروع (${branches.length})`, `All Branches (${branches.length})`)}</option>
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
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2] whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{bi('تحديث', 'Refresh')}</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exporting || filteredReports.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs font-medium text-[#111111] hover:bg-[#F6F5F2] disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{exporting ? bi('جاري التصدير...', 'Exporting...') : bi('تصدير Excel', 'Export Excel')}</span>
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={filteredReports.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#262421] disabled:opacity-50 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{bi('طباعة / PDF', 'Print / PDF')}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Admin Empty-Setup Prompt when no branches exist yet */}
      {!loading && profile?.role === 'admin' && branches.length === 0 && (
        <section className="rounded-xl border border-[#C6B697]/50 bg-white p-6">
          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-bold text-[#111111]">{bi('ابدأ بإعداد فروع ERIZQ', 'Get Started with ERIZQ Branches')}</h2>
              <p className="mt-1 text-sm text-[#6E6A63]">
                {bi(
                  'لا توجد فروع مضافة في قاعدة البيانات حتى الآن. أضف فروعك الأولى ليتمكن كل فرع من إرسال تقارير المبيعات اليومية.',
                  'No branches exist in the database yet. Add your first branch so daily sales reports can be submitted.',
                )}
              </p>
            </div>
            <Link
              to="/branches"
              className="inline-flex items-center gap-2 rounded-lg bg-[#111111] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#262421] whitespace-nowrap"
            >
              <Building2 className="h-4 w-4" />
              <span>{bi('إضافة أول فرع', 'Add First Branch')}</span>
            </Link>
          </div>
        </section>
      )}

      {/* 6 Main KPI Cards */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-6">
        {[
          {
            label: bi('إجمالي المبيعات', 'Total Sales'),
            value: formatSARFromHalalas(kpis.totalSales, true, lang),
            meta: bi(`${filteredReports.length} تقرير`, `${filteredReports.length} reports`),
            accent: 'text-[#111111]',
          },
          {
            label: bi('إجمالي الكاش', 'Total Cash'),
            value: formatSARFromHalalas(kpis.cash, true, lang),
            meta:
              kpis.totalSales > 0
                ? bi(
                    `${Math.round((kpis.cash / kpis.totalSales) * 100)}% من المبيعات`,
                    `${Math.round((kpis.cash / kpis.totalSales) * 100)}% of sales`,
                  )
                : bi('0% من المبيعات', '0% of sales'),
            accent: 'text-[#161513]',
          },
          {
            label: bi('إجمالي الشبكة', 'Total Card'),
            value: formatSARFromHalalas(kpis.card, true, lang),
            meta:
              kpis.totalSales > 0
                ? bi(
                    `${Math.round((kpis.card / kpis.totalSales) * 100)}% من المبيعات`,
                    `${Math.round((kpis.card / kpis.totalSales) * 100)}% of sales`,
                  )
                : bi('0% من المبيعات', '0% of sales'),
            accent: 'text-[#262421]',
          },
          {
            label: bi('إجمالي المصروفات', 'Total Expenses'),
            value: formatSARFromHalalas(kpis.expenses, true, lang),
            meta:
              kpis.totalSales > 0
                ? bi(
                    `${((kpis.expenses / kpis.totalSales) * 100).toFixed(1)}% من المبيعات`,
                    `${((kpis.expenses / kpis.totalSales) * 100).toFixed(1)}% of sales`,
                  )
                : '—',
            accent: 'text-[#B45309]',
          },
          {
            label: bi('إجمالي الإيداعات', 'Total Deposits'),
            value: formatSARFromHalalas(kpis.deposit, true, lang),
            meta: bi('مجموع الإيداعات الفعلية', 'Total actual bank deposits'),
            accent: 'text-[#161513]',
          },
          {
            label: bi('الرصيد المرحّل للإيداع', 'Cash Carryover'),
            value: formatSARFromHalalas(totalCarriedOverBalance, true, lang),
            meta:
              totalCarriedOverBalance === 0
                ? bi('كامل الأرصدة النقدية مودعة', 'All cash balances deposited')
                : totalCarriedOverBalance > 0
                  ? bi('متبقي نقدي مرحّل للإيداع', 'Remaining cash pending deposit')
                  : bi('إيداع زائد عن المطلوب', 'Excess deposit recorded'),
            accent:
              totalCarriedOverBalance > 0
                ? 'text-[#8F7748]'
                : totalCarriedOverBalance < 0
                  ? 'text-[#B91C1C]'
                  : 'text-[#15803D]',
          },
        ].map((card) => (
          <div
            key={card.label}
            className="flex flex-col justify-between rounded-2xl border border-[#E6E3DC] bg-white p-3.5 sm:p-5"
          >
            <p className="text-[11px] font-medium text-[#6E6A63] sm:text-xs">{card.label}</p>
            {loading ? (
              <div className="mt-2.5 h-6 w-24 animate-pulse rounded bg-[#F6F5F2] sm:h-7 sm:w-28" />
            ) : (
              <p className={`mt-2 font-mono text-sm font-bold tabular-nums sm:text-lg ${card.accent}`} dir="ltr">
                {card.value}
              </p>
            )}
            <p className="mt-1.5 truncate text-[10px] text-[#6E6A63] sm:text-[11px]">{card.meta}</p>
          </div>
        ))}
      </section>

      {/* Current-Month Sales Target Progress Strip */}
      {!loading && currentMonthTargetSummary.targetHalalas > 0 && (
        <section className="rounded-xl border border-[#E6E3DC] bg-white p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-[#8F7748]" />
              <h2 className="text-sm font-bold text-[#161513]">
                {bi('تقدم هدف المبيعات للشهر الحالي', 'Current Month Sales Target Progress')}
              </h2>
              <span className="text-xs text-[#6E6A63]">
                · {bi(`متبقي ${currentMonthTargetSummary.progress.remainingDays} يوماً`, `${currentMonthTargetSummary.progress.remainingDays} days left`)}
              </span>
            </div>
            <Link
              to="/monthly-reports"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#111111] hover:underline whitespace-nowrap"
            >
              <span>{bi('تفاصيل الأهداف والإغلاق الشهري', 'Monthly Targets & Closing')}</span>
              <ActionArrow className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[#F6F5F2]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                currentMonthTargetSummary.pct >= 100
                  ? 'bg-[#15803D]'
                  : currentMonthTargetSummary.pct >= currentMonthTargetSummary.progress.expectedPacePct * 0.9
                    ? 'bg-[#111111]'
                    : 'bg-[#8F7748]'
              }`}
              style={{ width: `${Math.min(100, currentMonthTargetSummary.pct)}%` }}
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3 text-[#6E6A63]">
              <span>
                {bi('المحقق:', 'Achieved:')}{' '}
                <strong className="font-mono text-[#111111] tabular-nums" dir="ltr">
                  {formatSARFromHalalas(currentMonthTargetSummary.actualHalalas, true, lang)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {bi('الهدف:', 'Target:')}{' '}
                <strong className="font-mono text-[#111111] tabular-nums" dir="ltr">
                  {formatSARFromHalalas(currentMonthTargetSummary.targetHalalas, true, lang)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {currentMonthTargetSummary.remainingHalalas > 0 ? (
                  <>
                    {bi('المتبقي:', 'Remaining:')}{' '}
                    <strong className="font-mono text-[#8F7748] tabular-nums" dir="ltr">
                      {formatSARFromHalalas(currentMonthTargetSummary.remainingHalalas, true, lang)}
                    </strong>
                  </>
                ) : (
                  <strong className="text-[#15803D]">{bi('تم تحقيق الهدف الشهري', 'Monthly Target Achieved')}</strong>
                )}
              </span>
            </div>
            <span className="font-mono text-sm font-bold text-[#111111] tabular-nums">
              {currentMonthTargetSummary.pct.toFixed(1)}%
            </span>
          </div>
        </section>
      )}

      {/* Pending Amendments Banner */}
      {pendingApprovalReports.length > 0 && (
        <section className="rounded-xl border border-[#D69E2E]/40 bg-white p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" />
              <div>
                <h2 className="text-sm font-bold text-[#161513]">
                  {bi(
                    `تقارير بانتظار اعتماد التعديل (${pendingApprovalReports.length})`,
                    `Reports Pending Amendment Approval (${pendingApprovalReports.length})`,
                  )}
                </h2>
                <p className="mt-0.5 text-xs text-[#6E6A63]">
                  {bi(
                    'توجد طلبات تعديل مرفوعة من الفروع وتحتاج إلى مراجعة واعتماد الإدارة.',
                    'Amendment requests submitted by branches require management review and approval.',
                  )}
                </p>
              </div>
            </div>
            <Link
              to="/reports?status=pending_approval"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#262421] whitespace-nowrap"
            >
              <span>{bi('مراجعة الطلبات', 'Review Requests')}</span>
              <ActionArrow className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>
      )}

      {/* Charts Row */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Daily Sales Trend */}
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#161513]">
                {bi('اتجاه المبيعات اليومية وصافي المبيعات', 'Daily Total & Net Sales Trend')}
              </h2>
              <p className="mt-0.5 text-xs text-[#6E6A63]">
                {bi(
                  `الفترة من ${startDate} إلى ${endDate} (بالريال السعودي)`,
                  `Period ${startDate} to ${endDate} (SAR)`,
                )}
              </p>
            </div>
          </div>

          {dailyTrendData.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center rounded-lg bg-[#F6F5F2] text-center">
              <p className="text-sm font-medium text-[#161513]">
                {bi('لا توجد بيانات مبيعات ضمن الفترة المختارة', 'No sales data within the selected period')}
              </p>
              <p className="mt-1 text-xs text-[#6E6A63]">
                {bi(
                  'ستظهر الرسوم البيانية فور إرسال التقارير اليومية من الفروع.',
                  'Charts will appear as soon as branches submit daily reports.',
                )}
              </p>
              <Link
                to="/submit-report"
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#262421]"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                <span>{bi('إضافة تقرير يومي', 'Submit Daily Report')}</span>
              </Link>
            </div>
          ) : (
            <div className="h-72 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailyTrendData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="erizqTotalFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#111111" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#111111" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="erizqNetFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#C6B697" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#C6B697" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E3DC" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#6E6A63' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#6E6A63' }} />
                  <Tooltip
                    formatter={(value: unknown) => [
                      `${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2 })} ${currencyUnit}`,
                    ]}
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #E6E3DC',
                      fontSize: '12px',
                      direction: isAr ? 'rtl' : 'ltr',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Area
                    type="monotone"
                    dataKey="totalSales"
                    name={bi('إجمالي المبيعات', 'Total Sales')}
                    stroke="#111111"
                    strokeWidth={2}
                    fill="url(#erizqTotalFill)"
                  />
                  <Area
                    type="monotone"
                    dataKey="netSales"
                    name={bi('صافي المبيعات', 'Net Sales')}
                    stroke="#C6B697"
                    strokeWidth={2}
                    fill="url(#erizqNetFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Cash vs Card & Branch Comparison */}
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-5">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-[#161513]">
              {profile?.role === 'admin'
                ? bi('أداء الفروع (إجمالي مقابل صافي المبيعات)', 'Branch Performance (Total vs Net Sales)')
                : bi('مقارنة الكاش مقابل الشبكة', 'Cash vs Card Comparison')}
            </h2>
            <p className="mt-0.5 text-xs text-[#6E6A63]">
              {bi('مشتق مباشرة من سجلات Cloud Firestore', 'Derived directly from live Firestore records')}
            </p>
          </div>

          {(profile?.role === 'admin' ? branchPerformanceData : dailyTrendData).length === 0 ? (
            <div className="flex h-64 items-center justify-center rounded-lg bg-[#F6F5F2] text-xs text-[#6E6A63]">
              {bi('لا توجد بيانات للمقارنة في الفترة المحددة.', 'No comparison data for the selected period.')}
            </div>
          ) : (
            <div className="h-72 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                {profile?.role === 'admin' ? (
                  <BarChart data={branchPerformanceData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E6E3DC" />
                    <XAxis dataKey="branchName" tick={{ fontSize: 11, fill: '#6E6A63' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#6E6A63' }} />
                    <Tooltip
                      formatter={(value: unknown) => [
                        `${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2 })} ${currencyUnit}`,
                      ]}
                      contentStyle={{ borderRadius: '8px', border: '1px solid #E6E3DC', fontSize: '12px' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="totalSales" name={bi('إجمالي المبيعات', 'Total Sales')} fill="#111111" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="netSales" name={bi('صافي المبيعات', 'Net Sales')} fill="#C6B697" radius={[4, 4, 0, 0]} />
                  </BarChart>
                ) : (
                  <BarChart data={dailyTrendData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E6E3DC" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#6E6A63' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#6E6A63' }} />
                    <Tooltip
                      formatter={(value: unknown) => [
                        `${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2 })} ${currencyUnit}`,
                      ]}
                      contentStyle={{ borderRadius: '8px', border: '1px solid #E6E3DC', fontSize: '12px' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="cash" name={bi('الكاش', 'Cash')} fill="#111111" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="card" name={bi('الشبكة', 'Card')} fill="#C6B697" radius={[4, 4, 0, 0]} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Missing Branch Reports Detection + Recent Reports */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Missing Branch Reports Detection */}
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 xl:col-span-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#161513]">
                {bi('رصد التقارير المفقودة للفروع', 'Missing Branch Reports')}
              </h2>
              <p className="mt-0.5 text-xs text-[#6E6A63]">
                {formatArabicDate(checkDate, lang)} · {bi(`غير المرسلة: ${missingCount}`, `Missing: ${missingCount}`)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#6E6A63]" />
              <input
                type="date"
                value={checkDate}
                max={todayIso}
                onChange={(e) => setCheckDate(e.target.value)}
                className="rounded-lg border border-[#E6E3DC] px-2.5 py-1.5 font-mono text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-1 rounded-lg bg-[#F6F5F2] p-1">
            {(
              [
                { id: 'all', label: bi(`الكل (${missingDetectionRows.length})`, `All (${missingDetectionRows.length})`) },
                { id: 'missing', label: bi(`لم يتم الإرسال (${missingCount})`, `Missing (${missingCount})`) },
                { id: 'submitted', label: bi('تم الإرسال', 'Submitted') },
                { id: 'pending_approval', label: bi('بانتظار الاعتماد', 'Pending') },
              ] as { id: MissingFilter; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setMissingFilter(f.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  missingFilter === f.id
                    ? 'bg-white text-[#111111] shadow-xs'
                    : 'text-[#6E6A63] hover:text-[#161513]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="mt-4 overflow-x-auto">
            {filteredMissingRows.length === 0 ? (
              <div className="rounded-lg bg-[#F6F5F2] py-8 text-center text-xs text-[#6E6A63]">
                {branches.length === 0
                  ? bi('لا توجد فروع نشطة حالياً.', 'No active branches currently.')
                  : bi('لا توجد فروع مطابقة لحالة التصفية في هذا التاريخ.', 'No branches match this filter on this date.')}
              </div>
            ) : (
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-[#E6E3DC] text-[#6E6A63]">
                    <th className="py-2.5 text-start font-semibold">{bi('الفرع', 'Branch')}</th>
                    <th className="py-2.5 text-start font-semibold">{bi('الحالة', 'Status')}</th>
                    <th className="py-2.5 text-start font-semibold">{bi('وقت الإرسال', 'Submitted At')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E3DC]">
                  {filteredMissingRows.map((row) => (
                    <tr key={row.branch.branchId} className="hover:bg-[#F6F5F2]/70">
                      <td className="py-3 font-medium text-[#161513]">
                        {row.report ? (
                          <Link
                            to={`/reports/${row.report.reportId}`}
                            className="hover:text-[#111111] hover:underline"
                          >
                            {row.branch.branchName}
                          </Link>
                        ) : (
                          row.branch.branchName
                        )}
                      </td>
                      <td className="py-3">
                        <ReportStatusText status={row.status} />
                      </td>
                      <td className="py-3 font-mono text-[#6E6A63] tabular-nums">
                        {row.report ? formatRiyadhTimeOnly(row.report.submittedAt, lang) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E6E3DC] pt-3 text-[11px]">
            <span className="text-[#6E6A63]">
              {featureSettings.dailyMissingAlertEnabled
                ? bi(
                    `التنبيه التلقائي للأدمن مفعّل يومياً الساعة ${formatAlertHourArabic(featureSettings.dailyMissingAlertHour)}`,
                    `Auto admin alert enabled daily at ${formatAlertHourArabic(featureSettings.dailyMissingAlertHour)}`,
                  )
                : bi('التنبيه التلقائي اليومي موقوف من الإعدادات', 'Daily auto alert is disabled in Settings')}
            </span>
            <div className="flex items-center gap-2">
              {missingCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleRunMissingAlertForCheckDate()}
                  disabled={sendingMissingAlert}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#DFD8CA] bg-[#FAF7F0] px-2.5 py-1 text-[11px] font-semibold text-[#8F7748] transition-colors hover:bg-[#F3ECE0] disabled:opacity-50 whitespace-nowrap"
                >
                  <BellRing className="h-3 w-3" />
                  <span>{sendingMissingAlert ? bi('جاري التنبيه...', 'Sending...') : bi('إرسال تنبيه الآن', 'Send Alert Now')}</span>
                </button>
              )}
              <Link to="/settings" className="font-semibold text-[#111111] hover:underline whitespace-nowrap">
                {bi('ضبط التنبيه', 'Configure Alert')}
              </Link>
            </div>
          </div>
        </div>

        {/* Recent Submitted Reports */}
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 xl:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#161513]">{bi('أحدث التقارير المرسلة', 'Recent Submitted Reports')}</h2>
              <p className="mt-0.5 text-xs text-[#6E6A63]">
                {bi('اضغط على أي تقرير لعرض التفاصيل أو التعديل', 'Click any report to view details or edit')}
              </p>
            </div>
            <Link
              to="/reports"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#111111] hover:underline whitespace-nowrap"
            >
              <span>{bi('عرض كافة التقارير', 'View All Reports')}</span>
              <ActionArrow className="h-3.5 w-3.5" />
            </Link>
          </div>

          {filteredReports.length === 0 ? (
            <div className="rounded-xl bg-[#F6F5F2] py-10 text-center text-xs text-[#6E6A63]">
              {bi('لم يتم إرسال أي تقارير خلال الفترة المحددة.', 'No reports submitted during the selected period.')}
            </div>
          ) : (
            <>
              {/* Mobile cards */}
              <div className="divide-y divide-[#E6E3DC] sm:hidden">
                {filteredReports.slice(0, 8).map((rep) => (
                  <Link
                    key={rep.reportId}
                    to={`/reports/${rep.reportId}`}
                    className="block py-3.5 transition-colors active:bg-[#F6F5F2]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[#161513]">{rep.branchName}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#6E6A63] tabular-nums">{rep.reportDate}</p>
                      </div>
                      <ReportStatusText status={rep.status} />
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs">
                      <span className="text-[#6E6A63]">{bi('إجمالي المبيعات', 'Total Sales')}</span>
                      <span className="font-mono font-bold text-[#111111] tabular-nums" dir="ltr">
                        {formatSARFromHalalas(rep.totalSalesHalalas, true, lang)}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full text-start text-xs">
                  <thead>
                    <tr className="border-b border-[#E6E3DC] text-[#6E6A63]">
                      <th className="py-2.5 text-start font-semibold">{bi('التاريخ', 'Date')}</th>
                      <th className="py-2.5 text-start font-semibold">{bi('الفرع', 'Branch')}</th>
                      <th className="py-2.5 text-start font-semibold">{bi('إجمالي المبيعات', 'Total Sales')}</th>
                      <th className="py-2.5 text-start font-semibold">{bi('المطلوب للإيداع', 'Expected Dep.')}</th>
                      <th className="py-2.5 text-start font-semibold">{bi('المرحّل للتالي', 'Next Carry')}</th>
                      <th className="py-2.5 text-start font-semibold">{bi('الحالة', 'Status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E3DC]">
                    {filteredReports.slice(0, 8).map((rep) => {
                      const entry = ledgerMap.get(rep.reportId);
                      const reqDep = entry?.requiredDepositHalalas ?? rep.cashHalalas - rep.expensesHalalas;
                      const carried = entry?.carriedOverBalanceHalalas ?? reqDep - rep.depositHalalas;
                      return (
                        <tr key={rep.reportId} className="transition-colors hover:bg-[#F6F5F2]">
                          <td className="py-3 font-mono text-[#6E6A63] tabular-nums">{rep.reportDate}</td>
                          <td className="py-3 font-medium text-[#161513]">
                            <Link to={`/reports/${rep.reportId}`} className="hover:text-[#111111] hover:underline">
                              {rep.branchName}
                            </Link>
                          </td>
                          <td className="py-3 font-mono font-semibold text-[#111111] tabular-nums" dir="ltr">
                            {formatSARFromHalalas(rep.totalSalesHalalas, true, lang)}
                          </td>
                          <td className="py-3 font-mono text-[#161513] tabular-nums" dir="ltr">
                            {formatSARFromHalalas(reqDep, true, lang)}
                          </td>
                          <td
                            className={`py-3 font-mono tabular-nums ${
                              carried > 0
                                ? 'font-semibold text-[#8F7748]'
                                : carried < 0
                                  ? 'font-semibold text-[#B91C1C]'
                                  : 'text-[#15803D]'
                            }`}
                            dir="ltr"
                          >
                            {formatSARFromHalalas(carried, true, lang)}
                          </td>
                          <td className="py-3">
                            <ReportStatusText status={rep.status} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
