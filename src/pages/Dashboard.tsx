import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpLeft,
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
        notify('success', 'جميع الفروع النشطة أرسلت تقاريرها', `تاريخ ${formatArabicDate(checkDate)}`);
      } else if (res.createdCount > 0) {
        notify(
          'warning',
          `تم إرسال ${res.createdCount} تنبيه للأدمن`,
          `الفروع المتأخرة: ${res.missingBranches.map((b) => b.branchName).join('، ')}`,
        );
      } else {
        notify(
          'info',
          `تم تسجيل تنبيهات المتأخرين مسبقاً (${res.missingBranches.length} فرع)`,
          `الفروع المتأخرة: ${res.missingBranches.map((b) => b.branchName).join('، ')}`,
        );
      }
    } catch (err) {
      notify('error', 'تعذر إرسال تنبيه الفروع المتأخرة', parseArabicError(err));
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
      notify('error', 'تعذر تحميل بيانات لوحة التحكم', parseArabicError(err));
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
      ? 'جميع الفروع'
      : branches.find((b) => b.branchId === selectedBranchId)?.branchName || 'فرع محدد';

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      await exportReportsToExcel({
        title: 'ملخص لوحة التحكم — تقارير المبيعات اليومية',
        dateRangeLabel: `${startDate} إلى ${endDate}`,
        branchLabel: selectedBranchLabel,
        reports: filteredReports,
        allReports: reports,
      });
      notify('success', 'تم تصدير ملف Excel بنجاح');
    } catch (err) {
      notify('error', 'فشل تصدير ملف Excel', parseArabicError(err));
    } finally {
      setExporting(false);
    }
  };

  const handlePrintPdf = () => {
    printReportsAsPdf({
      title: 'ملخص لوحة التحكم — تقارير المبيعات اليومية',
      dateRangeLabel: `${startDate} إلى ${endDate}`,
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
              الإدارة العامة · عماد رزق
            </p>
            <h2 className="mt-1 text-lg font-bold text-[#EAE6DF] sm:text-xl">
              ملخص الأداء المالي لجميع الفروع
            </h2>
            <p className="mt-1 text-xs text-[#BDB7AC]">
              متابعة فورية لإجمالي المبيعات، الكاش، الشبكة، فوارق الإيداع، ورصد الفروع غير المرسلة يومياً.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              to="/monthly-reports"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-[#EAE6DF] transition-colors hover:bg-white/10 whitespace-nowrap"
            >
              <Target className="h-4 w-4 text-[#C6B697]" />
              <span>الأهداف والإغلاق</span>
            </Link>
            <Link
              to="/branches"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-[#EAE6DF] transition-colors hover:bg-white/10 whitespace-nowrap"
            >
              <Building2 className="h-4 w-4 text-[#C6B697]" />
              <span>إدارة الفروع ({branches.length})</span>
            </Link>
            <Link
              to="/reports"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#C6B697] px-3.5 py-2 text-xs font-bold text-[#111111] transition-colors hover:bg-[#D4C6AA] whitespace-nowrap"
            >
              <span>كافة التقارير</span>
              <ArrowUpLeft className="h-3.5 w-3.5" />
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
                  { id: 'today', label: 'اليوم' },
                  { id: '7d', label: '7 أيام' },
                  { id: '30d', label: '30 يوماً' },
                  { id: 'month', label: 'هذا الشهر' },
                  { id: 'custom', label: 'نطاق مخصص' },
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
                <span className="text-xs text-[#6E6A63]">إلى</span>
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
                <option value="all">جميع الفروع ({branches.length})</option>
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
              <span>تحديث</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exporting || filteredReports.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs font-medium text-[#111111] hover:bg-[#F6F5F2] disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{exporting ? 'جاري التصدير...' : 'تصدير Excel'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={filteredReports.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#262421] disabled:opacity-50 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>طباعة / PDF</span>
            </button>
          </div>
        </div>
      </section>

      {/* Admin Empty-Setup Prompt when no branches exist yet */}
      {!loading && profile?.role === 'admin' && branches.length === 0 && (
        <section className="rounded-xl border border-[#C6B697]/50 bg-white p-6">
          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-bold text-[#111111]">ابدأ بإعداد فروع ERIZQ</h2>
              <p className="mt-1 text-sm text-[#6E6A63]">
                لا توجد فروع مضافة في قاعدة البيانات حتى الآن. أضف فروعك الأولى ليتمكن كل فرع من إرسال تقارير المبيعات
                اليومية.
              </p>
            </div>
            <Link
              to="/branches"
              className="inline-flex items-center gap-2 rounded-lg bg-[#111111] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#262421] whitespace-nowrap"
            >
              <Building2 className="h-4 w-4" />
              <span>إضافة أول فرع</span>
            </Link>
          </div>
        </section>
      )}

      {/* 6 Main KPI Cards — 2 cols on mobile, 3 on tablet, 6 on wide PC */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-6">
        {[
          {
            label: 'إجمالي المبيعات',
            value: formatSARFromHalalas(kpis.totalSales),
            meta: `${filteredReports.length} تقرير`,
            accent: 'text-[#111111]',
          },
          {
            label: 'إجمالي الكاش',
            value: formatSARFromHalalas(kpis.cash),
            meta:
              kpis.totalSales > 0
                ? `${Math.round((kpis.cash / kpis.totalSales) * 100)}% من المبيعات`
                : '0% من المبيعات',
            accent: 'text-[#161513]',
          },
          {
            label: 'إجمالي الشبكة',
            value: formatSARFromHalalas(kpis.card),
            meta:
              kpis.totalSales > 0
                ? `${Math.round((kpis.card / kpis.totalSales) * 100)}% من المبيعات`
                : '0% من المبيعات',
            accent: 'text-[#262421]',
          },
          {
            label: 'إجمالي المصروفات',
            value: formatSARFromHalalas(kpis.expenses),
            meta:
              kpis.totalSales > 0
                ? `${((kpis.expenses / kpis.totalSales) * 100).toFixed(1)}% من المبيعات`
                : '—',
            accent: 'text-[#B45309]',
          },
          {
            label: 'إجمالي الإيداعات',
            value: formatSARFromHalalas(kpis.deposit),
            meta: 'مجموع الإيداعات الفعلية',
            accent: 'text-[#161513]',
          },
          {
            label: 'الرصيد المرحّل للإيداع',
            value: formatSARFromHalalas(totalCarriedOverBalance),
            meta:
              totalCarriedOverBalance === 0
                ? 'كامل الأرصدة النقدية مودعة'
                : totalCarriedOverBalance > 0
                  ? 'متبقي نقدي مرحّل للإيداع'
                  : 'إيداع زائد عن المطلوب',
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
              <h2 className="text-sm font-bold text-[#161513]">تقدم هدف المبيعات للشهر الحالي</h2>
              <span className="text-xs text-[#6E6A63]">
                · متبقي {currentMonthTargetSummary.progress.remainingDays} يوماً
              </span>
            </div>
            <Link
              to="/monthly-reports"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#111111] hover:underline whitespace-nowrap"
            >
              <span>تفاصيل الأهداف والإغلاق الشهري</span>
              <ArrowUpLeft className="h-3.5 w-3.5" />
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
                المحقق:{' '}
                <strong className="font-mono text-[#111111] tabular-nums" dir="ltr">
                  {formatSARFromHalalas(currentMonthTargetSummary.actualHalalas)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                الهدف:{' '}
                <strong className="font-mono text-[#111111] tabular-nums" dir="ltr">
                  {formatSARFromHalalas(currentMonthTargetSummary.targetHalalas)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {currentMonthTargetSummary.remainingHalalas > 0 ? (
                  <>
                    المتبقي:{' '}
                    <strong className="font-mono text-[#8F7748] tabular-nums" dir="ltr">
                      {formatSARFromHalalas(currentMonthTargetSummary.remainingHalalas)}
                    </strong>
                  </>
                ) : (
                  <strong className="text-[#15803D]">تم تحقيق الهدف الشهري</strong>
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
                  تقارير بانتظار اعتماد التعديل ({pendingApprovalReports.length})
                </h2>
                <p className="mt-0.5 text-xs text-[#6E6A63]">
                  توجد طلبات تعديل مرفوعة من مديري الفروع وتحتاج إلى مراجعة واعتماد الإدارة.
                </p>
              </div>
            </div>
            <Link
              to="/reports?status=pending_approval"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#262421] whitespace-nowrap"
            >
              <span>مراجعة الطلبات</span>
              <ArrowUpLeft className="h-3.5 w-3.5" />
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
              <h2 className="text-sm font-bold text-[#161513]">اتجاه المبيعات اليومية وصافي المبيعات</h2>
              <p className="mt-0.5 text-xs text-[#6E6A63]">
                الفترة من {startDate} إلى {endDate} (بالريال السعودي)
              </p>
            </div>
          </div>

          {dailyTrendData.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center rounded-lg bg-[#F6F5F2] text-center">
              <p className="text-sm font-medium text-[#161513]">لا توجد بيانات مبيعات ضمن الفترة المختارة</p>
              <p className="mt-1 text-xs text-[#6E6A63]">ستظهر الرسوم البيانية فور إرسال التقارير اليومية من الفروع.</p>
              <Link
                to="/submit-report"
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#262421]"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                <span>إضافة تقرير يومي</span>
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
                    formatter={(value: unknown) => [`${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س`]}
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #E6E3DC',
                      fontSize: '12px',
                      direction: 'rtl',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Area
                    type="monotone"
                    dataKey="totalSales"
                    name="إجمالي المبيعات"
                    stroke="#111111"
                    strokeWidth={2}
                    fill="url(#erizqTotalFill)"
                  />
                  <Area
                    type="monotone"
                    dataKey="netSales"
                    name="صافي المبيعات"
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
              {profile?.role === 'admin' ? 'أداء الفروع (إجمالي مقابل صافي المبيعات)' : 'مقارنة الكاش مقابل الشبكة'}
            </h2>
            <p className="mt-0.5 text-xs text-[#6E6A63]">مشتق مباشرة من سجلات Cloud Firestore</p>
          </div>

          {(profile?.role === 'admin' ? branchPerformanceData : dailyTrendData).length === 0 ? (
            <div className="flex h-64 items-center justify-center rounded-lg bg-[#F6F5F2] text-xs text-[#6E6A63]">
              لا توجد بيانات للمقارنة في الفترة المحددة.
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
                      formatter={(value: unknown) => [`${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س`]}
                      contentStyle={{ borderRadius: '8px', border: '1px solid #E6E3DC', fontSize: '12px' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="totalSales" name="إجمالي المبيعات" fill="#111111" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="netSales" name="صافي المبيعات" fill="#C6B697" radius={[4, 4, 0, 0]} />
                  </BarChart>
                ) : (
                  <BarChart data={dailyTrendData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E6E3DC" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#6E6A63' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#6E6A63' }} />
                    <Tooltip
                      formatter={(value: unknown) => [`${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س`]}
                      contentStyle={{ borderRadius: '8px', border: '1px solid #E6E3DC', fontSize: '12px' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="cash" name="الكاش" fill="#111111" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="card" name="الشبكة" fill="#C6B697" radius={[4, 4, 0, 0]} />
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
              <h2 className="text-sm font-bold text-[#161513]">رصد التقارير المفقودة للفروع</h2>
              <p className="mt-0.5 text-xs text-[#6E6A63]">
                {formatArabicDate(checkDate)} · غير المرسلة: {missingCount}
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
                { id: 'all', label: `الكل (${missingDetectionRows.length})` },
                { id: 'missing', label: `لم يتم الإرسال (${missingCount})` },
                { id: 'submitted', label: 'تم الإرسال' },
                { id: 'pending_approval', label: 'بانتظار الاعتماد' },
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
                  ? 'لا توجد فروع نشطة حالياً.'
                  : 'لا توجد فروع مطابقة لحالة التصفية في هذا التاريخ.'}
              </div>
            ) : (
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#E6E3DC] text-[#6E6A63]">
                    <th className="py-2.5 font-semibold">الفرع</th>
                    <th className="py-2.5 font-semibold">الحالة</th>
                    <th className="py-2.5 font-semibold">وقت الإرسال</th>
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
                        {row.report ? formatRiyadhTimeOnly(row.report.submittedAt) : '—'}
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
                ? `التنبيه التلقائي للأدمن مفعّل يومياً الساعة ${formatAlertHourArabic(featureSettings.dailyMissingAlertHour)}`
                : 'التنبيه التلقائي اليومي موقوف من الإعدادات'}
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
                  <span>{sendingMissingAlert ? 'جاري التنبيه...' : 'إرسال تنبيه الآن'}</span>
                </button>
              )}
              <Link to="/settings" className="font-semibold text-[#111111] hover:underline whitespace-nowrap">
                ضبط التنبيه
              </Link>
            </div>
          </div>
        </div>

        {/* Recent Submitted Reports */}
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 xl:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#161513]">أحدث التقارير المرسلة</h2>
              <p className="mt-0.5 text-xs text-[#6E6A63]">اضغط على أي تقرير لعرض التفاصيل أو التعديل</p>
            </div>
            <Link
              to="/reports"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#111111] hover:underline whitespace-nowrap"
            >
              <span>عرض كافة التقارير</span>
              <ArrowUpLeft className="h-3.5 w-3.5" />
            </Link>
          </div>

          {filteredReports.length === 0 ? (
            <div className="rounded-xl bg-[#F6F5F2] py-10 text-center text-xs text-[#6E6A63]">
              لم يتم إرسال أي تقارير خلال الفترة المحددة.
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
                      <span className="text-[#6E6A63]">إجمالي المبيعات</span>
                      <span className="font-mono font-bold text-[#111111] tabular-nums" dir="ltr">
                        {formatSARFromHalalas(rep.totalSalesHalalas)}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-[#E6E3DC] text-[#6E6A63]">
                      <th className="py-2.5 font-semibold">التاريخ</th>
                      <th className="py-2.5 font-semibold">الفرع</th>
                      <th className="py-2.5 font-semibold">إجمالي المبيعات</th>
                      <th className="py-2.5 font-semibold">المطلوب للإيداع</th>
                      <th className="py-2.5 font-semibold">المرحّل للتالي</th>
                      <th className="py-2.5 font-semibold">الحالة</th>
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
                          {formatSARFromHalalas(rep.totalSalesHalalas)}
                        </td>
                        <td className="py-3 font-mono text-[#161513] tabular-nums" dir="ltr">
                          {formatSARFromHalalas(reqDep)}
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
                          {formatSARFromHalalas(carried)}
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
