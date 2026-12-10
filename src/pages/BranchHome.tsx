import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpLeft,
  ArrowUpRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  FilePlus2,
  FileText,
  RefreshCw,
} from 'lucide-react';
import { ReportStatusText } from '../components/common/StatusLabel';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { fetchBranchesForUser } from '../services/branchService';
import { parseArabicError } from '../services/firestoreError';
import { fetchReportsForUser } from '../services/reportService';
import { Branch, DailyReport } from '../types/erizq';
import {
  computeBranchCashLedger,
  formatArabicDate,
  formatRiyadhTimeOnly,
  formatSARFromHalalas,
  getRiyadhMonthIso,
  getRiyadhTodayIso,
} from '../utils/finance';

export function BranchHome() {
  const { profile, assignedBranch } = useAuth();
  const { lang, isAr, bi } = useLanguage();
  const { notify } = useToast();

  const todayIso = getRiyadhTodayIso();
  const currentMonthIso = getRiyadhMonthIso();

  const [branch, setBranch] = useState<Branch | null>(assignedBranch);
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [loading, setLoading] = useState(true);

  const loadBranchWorkspace = async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const [brList, repList] = await Promise.all([
        fetchBranchesForUser(profile),
        fetchReportsForUser(profile, { maxResults: 120 }),
      ]);
      setBranch(brList[0] || assignedBranch || null);
      setReports(repList);
    } catch (err) {
      notify('error', bi('تعذر تحميل بيانات الفرع', 'Failed to load branch data'), parseArabicError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBranchWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  const todayReport = useMemo(
    () => reports.find((r) => r.reportDate === todayIso) || null,
    [reports, todayIso],
  );

  const ledgerMap = useMemo(() => computeBranchCashLedger(reports), [reports]);

  const currentCarryoverHalalas = useMemo(() => {
    if (reports.length === 0) return 0;
    const latest = [...reports].sort((a, b) => b.reportDate.localeCompare(a.reportDate))[0];
    return ledgerMap.get(latest.reportId)?.carriedOverBalanceHalalas ?? 0;
  }, [reports, ledgerMap]);

  const monthStats = useMemo(() => {
    const monthReports = reports.filter((r) => r.reportMonth === currentMonthIso);
    return monthReports.reduce(
      (acc, r) => ({
        count: acc.count + 1,
        totalSales: acc.totalSales + r.totalSalesHalalas,
        netSales: acc.netSales + r.netSalesHalalas,
      }),
      { count: 0, totalSales: 0, netSales: 0 },
    );
  }, [reports, currentMonthIso]);

  const activeBranchName = branch?.branchName || profile?.branchName || bi('الفرع', 'Branch');
  const ArrowIcon = isAr ? ArrowUpLeft : ArrowUpRight;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <section className="rounded-2xl border border-[#DFD8CA] bg-white p-5 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#7D6E52]">
              <span className="font-semibold">{bi('بوابة الفرع', 'Branch Portal')}</span>
              <span aria-hidden="true">·</span>
              <span>{formatArabicDate(todayIso, lang)}</span>
              {branch?.branchCode && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono" dir="ltr">
                    {branch.branchCode}
                  </span>
                </>
              )}
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-[#161513] sm:text-3xl [text-wrap:balance]">
              {activeBranchName}
            </h2>
            <p className="text-sm text-[#6E6A63]">
              {bi(
                `أهلاً ${profile?.fullName} — مساحة العمل اليومية الخاصة بهذا الفرع لإرسال ومتابعة تقارير المبيعات.`,
                `Welcome ${profile?.fullName} — your dedicated workspace to submit and track daily sales reports.`,
              )}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadBranchWorkspace()}
              disabled={loading}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E6E3DC] bg-white px-3.5 py-2 text-xs font-medium text-[#161513] transition-colors hover:bg-[#F6F5F2] whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{bi('تحديث', 'Refresh')}</span>
            </button>
            <Link
              to="/submit-report"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#8F7748] px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#7A643B] whitespace-nowrap sm:text-sm"
            >
              <FilePlus2 className="h-4 w-4 shrink-0" />
              <span>
                {todayReport
                  ? bi('إدخال تاريخ سابق', 'Submit Backdated Report')
                  : bi('إرسال تقرير اليوم', "Submit Today's Report")}
              </span>
            </Link>
          </div>
        </div>

        <div className="mt-6 border-t border-[#ECE7DD] pt-6">
          {loading ? (
            <div className="h-20 animate-pulse rounded-xl bg-[#F6F5F2]" />
          ) : todayReport ? (
            <div className="flex flex-col gap-4 rounded-xl border border-[#15803D]/25 bg-[#F4FBF6] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D]" />
                <div>
                  <p className="text-sm font-bold text-[#14532D]">
                    {bi('تم إرسال تقرير مبيعات اليوم بنجاح', "Today's daily sales report has been submitted")}
                  </p>
                  <p className="mt-1 text-xs text-[#166534]">
                    {bi('وقت الإرسال:', 'Submitted at:')}{' '}
                    <span className="font-mono tabular-nums">{formatRiyadhTimeOnly(todayReport.submittedAt, lang)}</span>
                    {' · '}
                    {bi('إجمالي المبيعات:', 'Total Sales:')}{' '}
                    <span className="font-mono font-bold tabular-nums" dir="ltr">
                      {formatSARFromHalalas(todayReport.totalSalesHalalas, true, lang)}
                    </span>
                    {' · '}
                    {bi('صافي المبيعات:', 'Net Sales:')}{' '}
                    <span className="font-mono font-bold tabular-nums" dir="ltr">
                      {formatSARFromHalalas(todayReport.netSalesHalalas, true, lang)}
                    </span>
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Link
                  to={`/reports/${todayReport.reportId}`}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#15803D]/30 bg-white px-3.5 py-2 text-xs font-semibold text-[#15803D] transition-colors hover:bg-[#ECFDF3] whitespace-nowrap"
                >
                  <span>{bi('عرض', 'View')}</span>
                  <ArrowIcon className="h-3.5 w-3.5" />
                </Link>
                {(todayReport.status === 'submitted' || todayReport.status === 'needs_amendment') && (
                  <Link
                    to={`/reports/${todayReport.reportId}?edit=1`}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#8F7748] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#7A643B] whitespace-nowrap"
                  >
                    <span>{bi('تعديل', 'Edit')}</span>
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4 rounded-xl border border-[#C6B697]/60 bg-[#FAF7F0] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="flex items-start gap-3">
                <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#8F7748]" />
                <div>
                  <p className="text-sm font-bold text-[#161513]">
                    {bi('تقرير اليوم غير مرسل بعد', "Today's report has not been submitted yet")}
                  </p>
                  <p className="mt-1 text-xs text-[#6E6A63]">
                    {bi(
                      `يرجى إدخال مبيعات الكاش والشبكة والمصروفات والإيداع البنكي ليوم ${formatArabicDate(todayIso, 'ar')}.`,
                      `Please enter cash, card sales, expenses, and bank deposit for ${formatArabicDate(todayIso, 'en')}.`,
                    )}
                  </p>
                </div>
              </div>
              <Link
                to="/submit-report"
                className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#161513] px-4 py-2 text-xs font-semibold text-[#EAE6DF] transition-colors hover:bg-[#2B2926] whitespace-nowrap"
              >
                <FilePlus2 className="h-3.5 w-3.5 text-[#C6B697]" />
                <span>{bi('ابدأ إدخال التقرير الآن', 'Start Report Now')}</span>
              </Link>
            </div>
          )}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#E6E3DC] bg-white p-5">
          <p className="text-xs font-medium text-[#6E6A63]">
            {bi('مبيعات الفرع هذا الشهر', 'Branch Sales This Month')}
          </p>
          {loading ? (
            <div className="mt-2.5 h-7 w-28 animate-pulse rounded bg-[#F6F5F2]" />
          ) : (
            <p className="mt-2 font-mono text-xl font-bold text-[#161513] tabular-nums" dir="ltr">
              {formatSARFromHalalas(monthStats.totalSales, true, lang)}
            </p>
          )}
          <p className="mt-1.5 text-[11px] text-[#6E6A63]">
            {bi('الكاش + الشبكة خلال الشهر الحالي', 'Cash + Card for the current month')}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E6E3DC] bg-white p-5">
          <p className="text-xs font-medium text-[#6E6A63]">
            {bi('صافي مبيعات الشهر', 'Monthly Net Sales')}
          </p>
          {loading ? (
            <div className="mt-2.5 h-7 w-28 animate-pulse rounded bg-[#F6F5F2]" />
          ) : (
            <p className="mt-2 font-mono text-xl font-bold text-[#15803D] tabular-nums" dir="ltr">
              {formatSARFromHalalas(monthStats.netSales, true, lang)}
            </p>
          )}
          <p className="mt-1.5 text-[11px] text-[#6E6A63]">
            {bi('بعد خصم مصروفات الفرع', 'After deducting branch expenses')}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E6E3DC] bg-white p-5">
          <p className="text-xs font-medium text-[#6E6A63]">
            {bi('الرصيد المرحّل الحالي للإيداع', 'Current Carried-Over Cash')}
          </p>
          {loading ? (
            <div className="mt-2.5 h-7 w-24 animate-pulse rounded bg-[#F6F5F2]" />
          ) : (
            <p
              className={`mt-2 font-mono text-xl font-bold tabular-nums ${
                currentCarryoverHalalas > 0
                  ? 'text-[#8F7748]'
                  : currentCarryoverHalalas < 0
                    ? 'text-[#B91C1C]'
                    : 'text-[#15803D]'
              }`}
              dir="ltr"
            >
              {formatSARFromHalalas(currentCarryoverHalalas, true, lang)}
            </p>
          )}
          <p className="mt-1.5 text-[11px] text-[#6E6A63]">
            {currentCarryoverHalalas === 0
              ? bi(
                  `كامل الرصيد مودع · ${monthStats.count} تقرير هذا الشهر`,
                  `Fully deposited · ${monthStats.count} reports this month`,
                )
              : bi(
                  `يُضاف تلقائياً لكاش التقرير القادم · ${monthStats.count} تقرير هذا الشهر`,
                  `Rolls into next report · ${monthStats.count} reports this month`,
                )}
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-[#E6E3DC] bg-white p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#161513] sm:text-base">
              {bi(`أحدث تقارير ${activeBranchName}`, `Latest Reports — ${activeBranchName}`)}
            </h3>
            <p className="mt-0.5 text-xs text-[#6E6A63]">
              {bi('سجل التقارير اليومية المرسلة من هذا الفرع', 'Daily sales reports submitted by this branch')}
            </p>
          </div>
          <Link
            to="/reports"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#8F7748] hover:underline whitespace-nowrap"
          >
            <span>{bi('السجل الكامل', 'Full Log')}</span>
            <ArrowIcon className="h-3.5 w-3.5" />
          </Link>
        </div>

        {loading ? (
          <div className="space-y-2.5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded-xl bg-[#F6F5F2]" />
            ))}
          </div>
        ) : reports.length === 0 ? (
          <div className="rounded-xl bg-[#F6F5F2] px-4 py-10 text-center">
            <FileText className="mx-auto h-8 w-8 text-[#A8A298]" />
            <p className="mt-3 text-sm font-semibold text-[#161513]">
              {bi('لا توجد تقارير مسجلة لهذا الفرع حتى الآن', 'No reports recorded for this branch yet')}
            </p>
            <p className="mt-1 text-xs text-[#6E6A63]">
              {bi(
                'اضغط على "إرسال تقرير اليوم" لتسجيل أول تقرير مبيعات.',
                'Click "Submit Today\'s Report" to log your first sales report.',
              )}
            </p>
          </div>
        ) : (
          <>
            <div className="divide-y divide-[#ECE7DD] sm:hidden">
              {reports.slice(0, 7).map((rep) => (
                <div key={rep.reportId} className="py-3.5">
                  <Link to={`/reports/${rep.reportId}`} className="block">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-[#161513] tabular-nums">
                        {rep.reportDate}
                      </span>
                      <ReportStatusText status={rep.status} />
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs">
                      <span className="text-[#6E6A63]">{bi('إجمالي المبيعات', 'Total Sales')}</span>
                      <span className="font-mono font-bold text-[#161513] tabular-nums" dir="ltr">
                        {formatSARFromHalalas(rep.totalSalesHalalas, true, lang)}
                      </span>
                    </div>
                  </Link>
                  <div className="mt-2 flex items-center justify-end gap-2">
                    <Link
                      to={`/reports/${rep.reportId}`}
                      className="rounded-lg border border-[#DFD8CA] px-3 py-1 text-[11px] font-medium text-[#161513]"
                    >
                      {bi('عرض', 'View')}
                    </Link>
                    {(rep.status === 'submitted' || rep.status === 'needs_amendment') && (
                      <Link
                        to={`/reports/${rep.reportId}?edit=1`}
                        className="rounded-lg bg-[#8F7748] px-3 py-1 text-[11px] font-semibold text-white"
                      >
                        {bi('تعديل', 'Edit')}
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-[#ECE7DD] text-[#6E6A63]">
                    <th className="py-3 font-semibold">{bi('التاريخ', 'Date')}</th>
                    <th className="py-3 font-semibold">{bi('الكاش', 'Cash')}</th>
                    <th className="py-3 font-semibold">{bi('الشبكة', 'Card')}</th>
                    <th className="py-3 font-semibold">{bi('إجمالي المبيعات', 'Total Sales')}</th>
                    <th className="py-3 font-semibold">{bi('المطلوب للإيداع', 'Required Deposit')}</th>
                    <th className="py-3 font-semibold">{bi('الإيداع', 'Deposit')}</th>
                    <th className="py-3 font-semibold">{bi('المرحّل للتالي', 'Carried Over')}</th>
                    <th className="py-3 font-semibold">{bi('الحالة', 'Status')}</th>
                    <th className="py-3 font-semibold">{bi('إجراء', 'Action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DD]">
                  {reports.slice(0, 7).map((rep) => {
                    const entry = ledgerMap.get(rep.reportId);
                    const reqDep = entry?.requiredDepositHalalas ?? rep.cashHalalas - rep.expensesHalalas;
                    const carried = entry?.carriedOverBalanceHalalas ?? reqDep - rep.depositHalalas;
                    return (
                      <tr key={rep.reportId} className="transition-colors hover:bg-[#FAF7F0]">
                        <td className="py-3.5 font-mono font-medium text-[#161513] tabular-nums">
                          <Link to={`/reports/${rep.reportId}`} className="hover:text-[#8F7748] hover:underline">
                            {rep.reportDate}
                          </Link>
                        </td>
                        <td className="py-3.5 font-mono text-[#6E6A63] tabular-nums" dir="ltr">
                          {formatSARFromHalalas(rep.cashHalalas, true, lang)}
                        </td>
                        <td className="py-3.5 font-mono text-[#6E6A63] tabular-nums" dir="ltr">
                          {formatSARFromHalalas(rep.cardHalalas, true, lang)}
                        </td>
                        <td className="py-3.5 font-mono font-semibold text-[#161513] tabular-nums" dir="ltr">
                          {formatSARFromHalalas(rep.totalSalesHalalas, true, lang)}
                        </td>
                        <td className="py-3.5 font-mono font-semibold text-[#111111] tabular-nums" dir="ltr">
                          {formatSARFromHalalas(reqDep, true, lang)}
                        </td>
                        <td className="py-3.5 font-mono text-[#161513] tabular-nums" dir="ltr">
                          {formatSARFromHalalas(rep.depositHalalas, true, lang)}
                        </td>
                        <td
                          className={`py-3.5 font-mono tabular-nums ${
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
                        <td className="py-3.5">
                          <ReportStatusText status={rep.status} />
                        </td>
                        <td className="py-3.5">
                          <div className="flex items-center gap-2.5 whitespace-nowrap">
                            <Link to={`/reports/${rep.reportId}`} className="font-semibold text-[#161513] hover:underline">
                              {bi('عرض', 'View')}
                            </Link>
                            {(rep.status === 'submitted' || rep.status === 'needs_amendment') && (
                              <Link
                                to={`/reports/${rep.reportId}?edit=1`}
                                className="font-semibold text-[#8F7748] hover:underline"
                              >
                                {bi('تعديل', 'Edit')}
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {branch && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-[#6E6A63]">
          <div className="flex items-center gap-2">
            <Building2 className="h-3.5 w-3.5 text-[#8F7748]" />
            <span>
              {branch.branchName} · {branch.location}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <CalendarDays className="h-3.5 w-3.5 text-[#8F7748]" />
            <span>{bi('العملة المعتمدة: الريال السعودي (SAR)', 'Currency: Saudi Riyal (SAR)')}</span>
          </div>
        </div>
      )}
    </div>
  );
}
