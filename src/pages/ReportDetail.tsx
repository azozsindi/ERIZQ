import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Edit3,
  History,
  Printer,
  Trash2,
  XCircle,
} from 'lucide-react';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { ReportStatusText } from '../components/common/StatusLabel';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { fetchAuditLogsForReport } from '../services/auditService';
import { printReportsAsPdf } from '../services/exportService';
import { parseArabicError } from '../services/firestoreError';
import {
  adminAmendReport,
  approvePendingAmendment,
  approveSubmittedReport,
  branchEditReport,
  deleteDailyReport,
  fetchBranchReportsForCarryover,
  fetchReportById,
  rejectPendingAmendment,
  requestReportAmendment,
} from '../services/reportService';
import { AuditLog, DailyReport } from '../types/erizq';
import {
  calculateFinancialsFromHalalas,
  computeCashDepositBreakdown,
  formatArabicDate,
  formatRiyadhDateTime,
  formatSARFromHalalas,
  getAuditActionLabel,
  getCarryoverBeforeDate,
  getCurrencyUnit,
  parseMoneyToHalalas,
} from '../utils/finance';

export function ReportDetail() {
  const { reportId } = useParams<{ reportId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { profile } = useAuth();
  const { lang, isAr, bi } = useLanguage();
  const { notify } = useToast();

  const [report, setReport] = useState<DailyReport | null>(null);
  const [branchHistory, setBranchHistory] = useState<DailyReport[]>([]);
  const [history, setHistory] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  // Amendment editor state
  const [editOpen, setEditOpen] = useState(searchParams.get('edit') === '1');
  const [cashStr, setCashStr] = useState('');
  const [cardStr, setCardStr] = useState('');
  const [expStr, setExpStr] = useState('');
  const [depStr, setDepStr] = useState('');
  const [notesStr, setNotesStr] = useState('');
  const [reasonStr, setReasonStr] = useState('');
  const [rejectReason, setRejectReason] = useState('');

  const currencyUnit = getCurrencyUnit(lang);

  const loadReport = async () => {
    if (!reportId) return;
    setLoading(true);
    try {
      const rep = await fetchReportById(reportId);
      setReport(rep);
      if (rep) {
        setCashStr(String(rep.cash));
        setCardStr(String(rep.card));
        setExpStr(String(rep.expenses));
        setDepStr(String(rep.deposit));
        setNotesStr(rep.notes);
        const [bReports, logs] = await Promise.all([
          fetchBranchReportsForCarryover(rep.branchId),
          profile?.role === 'admin' ? fetchAuditLogsForReport(rep.reportId) : Promise.resolve([]),
        ]);
        setBranchHistory(bReports);
        if (profile?.role === 'admin') {
          setHistory(logs);
        }
      }
    } catch (err) {
      notify('error', bi('تعذر تحميل التقرير', 'Failed to load report'), parseArabicError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportId, profile?.uid]);

  const previewCalc = useMemo(
    () =>
      calculateFinancialsFromHalalas(
        parseMoneyToHalalas(cashStr),
        parseMoneyToHalalas(cardStr),
        parseMoneyToHalalas(expStr),
        parseMoneyToHalalas(depStr),
      ),
    [cashStr, cardStr, expStr, depStr],
  );

  const carryoverInfo = useMemo(() => {
    if (!report) return { previousCashBalanceHalalas: 0, previousReportDate: null };
    return getCarryoverBeforeDate(branchHistory, report.reportDate);
  }, [branchHistory, report]);

  const currentDepositCalc = useMemo(() => {
    if (!report) {
      return { previousCashBalanceHalalas: 0, requiredDepositHalalas: 0, carriedOverBalanceHalalas: 0 };
    }
    return computeCashDepositBreakdown(
      carryoverInfo.previousCashBalanceHalalas,
      report.cashHalalas,
      report.expensesHalalas,
      report.depositHalalas,
    );
  }, [carryoverInfo.previousCashBalanceHalalas, report]);

  const previewDepositCalc = useMemo(
    () =>
      computeCashDepositBreakdown(
        carryoverInfo.previousCashBalanceHalalas,
        previewCalc.cashHalalas,
        previewCalc.expensesHalalas,
        previewCalc.depositHalalas,
      ),
    [
      carryoverInfo.previousCashBalanceHalalas,
      previewCalc.cashHalalas,
      previewCalc.expensesHalalas,
      previewCalc.depositHalalas,
    ],
  );

  const pendingDepositCalc = useMemo(() => {
    if (!report?.pendingAmendment) return null;
    return computeCashDepositBreakdown(
      carryoverInfo.previousCashBalanceHalalas,
      report.pendingAmendment.cashHalalas,
      report.pendingAmendment.expensesHalalas,
      report.pendingAmendment.depositHalalas,
    );
  }, [carryoverInfo.previousCashBalanceHalalas, report]);

  const BackArrow = isAr ? ArrowRight : ArrowLeft;

  if (loading) {
    return (
      <div className="rounded-xl border border-[#E6E3DC] bg-white p-10 text-center text-sm text-[#6E6A63]">
        {bi('جاري تحميل تفاصيل التقرير المالي...', 'Loading financial report details...')}
      </div>
    );
  }

  if (!report) {
    return (
      <div className="rounded-xl border border-[#E6E3DC] bg-white p-10 text-center">
        <p className="text-base font-bold text-[#161513]">
          {bi('التقرير غير موجود أو لا تملك صلاحية عرضه', 'Report not found or you lack permission to view it')}
        </p>
        <Link
          to="/reports"
          className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#111111] hover:underline"
        >
          <BackArrow className="h-4 w-4" />
          <span>{bi('العودة إلى قائمة التقارير', 'Back to Reports List')}</span>
        </Link>
      </div>
    );
  }

  const isAdmin = profile?.role === 'admin';
  const isBranchUser = profile?.role === 'branch' || profile?.role === 'employee';
  const canBranchDirectEdit =
    isBranchUser && (report.status === 'submitted' || report.status === 'needs_amendment');
  const canBranchRequestAmend = isBranchUser && report.status === 'approved';
  const canOpenEditor = isAdmin || canBranchDirectEdit || canBranchRequestAmend;

  const handleAmendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || busy) return;
    if ((isAdmin || canBranchRequestAmend) && !reasonStr.trim()) {
      notify(
        'warning',
        bi('سبب التعديل مطلوب', 'Amendment reason is required'),
        bi(
          'يرجى كتابة سبب واضح للتعديل ليتم حفظه في سجل التدقيق.',
          'Please provide a clear reason so it can be recorded in the audit log.',
        ),
      );
      return;
    }

    const cash = Number(cashStr);
    const card = Number(cardStr);
    const expenses = expStr.trim() === '' ? 0 : Number(expStr);
    const deposit = depStr.trim() === '' ? 0 : Number(depStr);
    if ([cash, card, expenses, deposit].some((v) => !Number.isFinite(v) || v < 0)) {
      notify(
        'error',
        bi('قيم مالية غير صالحة', 'Invalid financial values'),
        bi('تأكد من إدخال قيم موجبة أو صفر فقط.', 'Ensure only non-negative numbers or zero are entered.'),
      );
      return;
    }

    setBusy(true);
    try {
      if (isAdmin) {
        await adminAmendReport(
          report,
          { cash, card, expenses, deposit, notes: notesStr, reason: reasonStr },
          profile,
        );
        notify(
          'success',
          bi('تم تعديل واعتماد التقرير بنجاح', 'Report amended & approved'),
          bi(
            'تم حفظ القيم الأصلية وتوثيق التعديل في سجل التدقيق.',
            'Original values preserved and amendment logged in audit trail.',
          ),
        );
      } else if (canBranchDirectEdit) {
        await branchEditReport(
          report,
          {
            cash,
            card,
            expenses,
            deposit,
            notes: notesStr,
            reason: reasonStr.trim() || bi('تعديل بيانات التقرير اليومي من قِبل الفرع', 'Daily report updated by branch'),
          },
          profile,
        );
        notify(
          'success',
          bi('تم تعديل التقرير وحفظه بنجاح', 'Report updated and saved'),
          bi(
            'تم تحديث القيم المالية والاحتفاظ بالقيم الأصلية للمراجعة.',
            'Financial values updated while preserving original values for audit.',
          ),
        );
      } else if (canBranchRequestAmend) {
        await requestReportAmendment(
          report,
          { cash, card, expenses, deposit, notes: notesStr, reason: reasonStr },
          profile,
        );
        notify(
          'success',
          bi('تم إرسال طلب التعديل للإدارة', 'Amendment request submitted to Admin'),
          bi(
            'سيتم إشعار مدير النظام لمراجعة الطلب واعتماده.',
            'The system administrator will be notified to review and approve.',
          ),
        );
      }
      setEditOpen(false);
      setReasonStr('');
      await loadReport();
    } catch (err) {
      notify('error', bi('فشل حفظ التعديل', 'Failed to save amendment'), parseArabicError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApprovePending = async () => {
    if (!profile || busy) return;
    setBusy(true);
    try {
      await approvePendingAmendment(report, profile);
      notify('success', bi('تم اعتماد طلب التعديل وتحديث الأرقام المالية', 'Amendment approved and figures updated'));
      await loadReport();
    } catch (err) {
      notify('error', bi('تعذر اعتماد التعديل', 'Failed to approve amendment'), parseArabicError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRejectPending = async () => {
    if (!profile || busy) return;
    setBusy(true);
    try {
      await rejectPendingAmendment(
        report,
        rejectReason || bi('تم رفض طلب التعديل بعد المراجعة', 'Amendment request rejected after review'),
        profile,
      );
      notify('info', bi('تم رفض طلب التعديل وإشعار الفرع', 'Amendment rejected and branch notified'));
      setRejectReason('');
      await loadReport();
    } catch (err) {
      notify('error', bi('تعذر رفض الطلب', 'Failed to reject request'), parseArabicError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApproveSubmitted = async () => {
    if (!profile || busy) return;
    setBusy(true);
    try {
      await approveSubmittedReport(report, profile);
      notify('success', bi('تم اعتماد التقرير اليومي بنجاح', 'Daily report approved successfully'));
      await loadReport();
    } catch (err) {
      notify('error', bi('تعذر اعتماد التقرير', 'Failed to approve report'), parseArabicError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!profile || busy) return;
    setBusy(true);
    try {
      await deleteDailyReport(report, profile);
      notify(
        'success',
        bi('تم حذف التقرير بنجاح', 'Report deleted successfully'),
        bi(
          `تم حذف تقرير ${report.branchName} بتاريخ ${report.reportDate} وتوثيق العملية في سجل التدقيق.`,
          `Deleted report for ${report.branchName} on ${report.reportDate} and logged in audit trail.`,
        ),
      );
      setDeleteOpen(false);
      navigate('/reports', { replace: true });
    } catch (err) {
      notify('error', bi('تعذر حذف التقرير', 'Failed to delete report'), parseArabicError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col gap-4 rounded-xl border border-[#E6E3DC] bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            to="/reports"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#6E6A63] hover:text-[#111111]"
          >
            <BackArrow className="h-3.5 w-3.5" />
            <span>{bi('العودة إلى التقارير اليومية', 'Back to Daily Reports')}</span>
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-bold text-[#161513]">
              {report.branchName} · {formatArabicDate(report.reportDate, lang)}
            </h2>
            <ReportStatusText status={report.status} />
          </div>
          <p className="mt-1 font-mono text-xs text-[#6E6A63]">
            {report.reportId} · {formatRiyadhDateTime(report.submittedAt, lang)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              printReportsAsPdf({
                title: bi(
                  `تقرير مبيعات ${report.branchName} — ${report.reportDate}`,
                  `Sales Report: ${report.branchName} — ${report.reportDate}`,
                ),
                dateRangeLabel: report.reportDate,
                branchLabel: report.branchName,
                reports: [report],
                allReports: branchHistory.length > 0 ? branchHistory : [report],
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-3.5 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{bi('طباعة التقرير', 'Print Report')}</span>
          </button>

          {isAdmin && report.status === 'submitted' && (
            <button
              type="button"
              disabled={busy}
              onClick={handleApproveSubmitted}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#157347] disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{bi('اعتماد التقرير', 'Approve Report')}</span>
            </button>
          )}

          {canOpenEditor && (
            <button
              type="button"
              onClick={() => setEditOpen((o) => !o)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition-colors ${
                canBranchDirectEdit ? 'bg-[#8F7748] hover:bg-[#7A643B]' : 'bg-[#111111] hover:bg-[#262421]'
              }`}
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>
                {isAdmin
                  ? bi('تعديل معتمد للتقرير', 'Admin Amend Report')
                  : canBranchDirectEdit
                    ? bi('تعديل التقرير', 'Edit Report')
                    : bi('طلب تعديل التقرير', 'Request Amendment')}
              </span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setDeleteOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#B91C1C]/35 bg-white px-3.5 py-2 text-xs font-semibold text-[#B91C1C] hover:bg-[#B91C1C]/5 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{bi('حذف التقرير', 'Delete Report')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Pending Amendment Approval Panel (Admin Review) */}
      {report.status === 'pending_approval' && report.pendingAmendment && (
        <section className="rounded-xl border border-[#D69E2E]/50 bg-white p-6">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" />
            <div className="flex-1">
              <h3 className="text-sm font-bold text-[#161513]">
                {bi('طلب تعديل بانتظار اعتماد مدير النظام', 'Amendment Request Pending Admin Approval')}
              </h3>
              <p className="mt-1 text-xs text-[#6E6A63]">
                {bi('مقدم الطلب:', 'Requested by:')}{' '}
                <strong>{report.pendingAmendment.requestedByName || bi('حساب الفرع', 'Branch Account')}</strong> ·{' '}
                {bi('السبب:', 'Reason:')}{' '}
                <strong className="text-[#161513]">{report.pendingAmendment.reason || report.amendmentReason}</strong>
              </p>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-start text-xs">
                  <thead>
                    <tr className="border-b border-[#E6E3DC] text-[#6E6A63]">
                      <th className="py-2 text-start font-semibold">{bi('البند المالي', 'Line Item')}</th>
                      <th className="py-2 text-start font-semibold">{bi('القيمة الحالية', 'Current Value')}</th>
                      <th className="py-2 text-start font-semibold">
                        {bi('القيمة المطلوبة بعد التعديل', 'Requested Value')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E3DC]">
                    {[
                      { label: bi('الكاش', 'Cash'), cur: report.cashHalalas, req: report.pendingAmendment.cashHalalas },
                      { label: bi('الشبكة', 'Card'), cur: report.cardHalalas, req: report.pendingAmendment.cardHalalas },
                      {
                        label: bi('إجمالي المبيعات', 'Total Sales'),
                        cur: report.totalSalesHalalas,
                        req: report.pendingAmendment.totalSalesHalalas,
                      },
                      {
                        label: bi('المصروفات', 'Expenses'),
                        cur: report.expensesHalalas,
                        req: report.pendingAmendment.expensesHalalas,
                      },
                      {
                        label: bi('صافي المبيعات', 'Net Sales'),
                        cur: report.netSalesHalalas,
                        req: report.pendingAmendment.netSalesHalalas,
                      },
                      {
                        label: bi('كاش اليوم السابق (مرحّل)', 'Previous Day Cash (Carryover)'),
                        cur: currentDepositCalc.previousCashBalanceHalalas,
                        req: currentDepositCalc.previousCashBalanceHalalas,
                      },
                      {
                        label: bi('الإيداع المطلوب (السابق + الكاش − المصروف)', 'Expected Deposit (Prev + Cash − Exp)'),
                        cur: currentDepositCalc.requiredDepositHalalas,
                        req: pendingDepositCalc?.requiredDepositHalalas ?? currentDepositCalc.requiredDepositHalalas,
                      },
                      {
                        label: bi('الإيداع الفعلي', 'Actual Deposit'),
                        cur: report.depositHalalas,
                        req: report.pendingAmendment.depositHalalas,
                      },
                      {
                        label: bi('الرصيد المرحّل لليوم التالي', 'Carryover to Next Day'),
                        cur: currentDepositCalc.carriedOverBalanceHalalas,
                        req: pendingDepositCalc?.carriedOverBalanceHalalas ?? currentDepositCalc.carriedOverBalanceHalalas,
                      },
                    ].map((row) => (
                      <tr key={row.label}>
                        <td className="py-2.5 font-medium text-[#161513]">{row.label}</td>
                        <td className="py-2.5 font-mono text-[#6E6A63] tabular-nums" dir="ltr">
                          {formatSARFromHalalas(row.cur, true, lang)}
                        </td>
                        <td
                          className={`py-2.5 font-mono font-semibold tabular-nums ${
                            row.cur !== row.req ? 'text-[#B45309]' : 'text-[#161513]'
                          }`}
                          dir="ltr"
                        >
                          {formatSARFromHalalas(row.req, true, lang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {isAdmin && (
                <div className="mt-5 flex flex-col gap-3 border-t border-[#E6E3DC] pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <input
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder={bi('سبب الرفض (في حال عدم الموافقة)...', 'Rejection reason (if declining)...')}
                    className="flex-1 rounded-lg border border-[#E6E3DC] px-3 py-2 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleRejectPending}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#B91C1C]/40 bg-white px-4 py-2 text-xs font-semibold text-[#B91C1C] hover:bg-[#B91C1C]/5 disabled:opacity-50"
                    >
                      <XCircle className="h-4 w-4" />
                      <span>{bi('رفض الطلب', 'Reject Request')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleApprovePending}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#157347] disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{bi('اعتماد وتطبيق التعديل', 'Approve & Apply')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Amendment Form Drawer/Panel */}
      {editOpen && canOpenEditor && (
        <form onSubmit={handleAmendSubmit} className="space-y-5 rounded-xl border border-[#8F7748]/40 bg-white p-6">
          <div>
            <h3 className="text-sm font-bold text-[#111111]">
              {isAdmin
                ? bi('نموذج التعديل الإداري المعتمد', 'Official Admin Amendment Form')
                : canBranchDirectEdit
                  ? bi('تعديل بيانات التقرير اليومي', 'Edit Daily Report Figures')
                  : bi('رفع طلب تعديل تقرير معتمد إلى الإدارة', 'Submit Amendment Request for Approved Report')}
            </h3>
            <p className="mt-0.5 text-xs text-[#6E6A63]">
              {bi(
                'يتم الاحتفاظ بالقيم الأصلية للتقرير بشكل دائم وتوثيق كافة التعديلات في سجل التدقيق.',
                'Original values are permanently preserved and all amendments are logged in the audit trail.',
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: bi(`الكاش (${currencyUnit})`, `Cash (${currencyUnit})`), value: cashStr, set: setCashStr, isDeposit: false, optional: false },
              { label: bi(`الشبكة (${currencyUnit})`, `Card (${currencyUnit})`), value: cardStr, set: setCardStr, isDeposit: false, optional: false },
              { label: bi(`المصروفات (${currencyUnit})`, `Expenses (${currencyUnit})`), value: expStr, set: setExpStr, isDeposit: false, optional: true },
              { label: bi('مبلغ الإيداع (أي مبلغ)', 'Deposit (Any Amount)'), value: depStr, set: setDepStr, isDeposit: true, optional: true },
            ].map((f) => (
              <div key={f.label}>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-[#161513]">{f.label}</label>
                  {f.isDeposit && previewDepositCalc.requiredDepositHalalas > 0 && (
                    <button
                      type="button"
                      onClick={() => setDepStr((previewDepositCalc.requiredDepositHalalas / 100).toFixed(2))}
                      className="text-[11px] font-semibold text-[#8F7748] hover:underline"
                    >
                      {bi('تعبئة سريعة', 'Quick Fill')}
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  dir="ltr"
                  required={!f.optional}
                  value={f.value}
                  onChange={(e) => f.set(e.target.value)}
                  placeholder={f.isDeposit ? bi('أي مبلغ أو 0', 'Any amount or 0') : '0.00'}
                  className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2 text-left font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-lg bg-[#F6F5F2] p-4 text-xs sm:grid-cols-4">
            <div>
              <span className="text-[#6E6A63]">{bi('إجمالي المبيعات الجديد:', 'New Total Sales:')}</span>
              <p className="mt-1 font-mono text-sm font-bold text-[#111111]" dir="ltr">
                {formatSARFromHalalas(previewCalc.totalSalesHalalas, true, lang)}
              </p>
            </div>
            <div>
              <span className="text-[#6E6A63]">{bi('صافي المبيعات الجديد:', 'New Net Sales:')}</span>
              <p className="mt-1 font-mono text-sm font-bold text-[#15803D]" dir="ltr">
                {formatSARFromHalalas(previewCalc.netSalesHalalas, true, lang)}
              </p>
            </div>
            <div>
              <span className="text-[#6E6A63]">{bi('الإيداع المطلوب:', 'Expected Deposit:')}</span>
              <p className="mt-1 font-mono text-sm font-bold text-[#161513]" dir="ltr">
                {formatSARFromHalalas(previewDepositCalc.requiredDepositHalalas, true, lang)}
              </p>
            </div>
            <div>
              <span className="text-[#6E6A63]">{bi('الرصيد المرحّل للتالي:', 'Next Carryover:')}</span>
              <p
                className={`mt-1 font-mono text-sm font-bold ${
                  previewDepositCalc.carriedOverBalanceHalalas === 0
                    ? 'text-[#15803D]'
                    : previewDepositCalc.carriedOverBalanceHalalas > 0
                      ? 'text-[#8F7748]'
                      : 'text-[#B91C1C]'
                }`}
                dir="ltr"
              >
                {formatSARFromHalalas(previewDepositCalc.carriedOverBalanceHalalas, true, lang)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                {canBranchDirectEdit
                  ? bi('سبب التعديل (اختياري)', 'Amendment Reason (Optional)')
                  : bi('سبب التعديل (إلزامي)', 'Amendment Reason (Required)')}
              </label>
              <input
                type="text"
                required={!canBranchDirectEdit}
                maxLength={500}
                value={reasonStr}
                onChange={(e) => setReasonStr(e.target.value)}
                placeholder={bi(
                  'مثال: تصحيح مبلغ الشبكة أو الإيداع البنكي...',
                  'Example: Correcting POS card amount or bank deposit...',
                )}
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                {bi('ملاحظات التقرير', 'Report Notes')}
              </label>
              <input
                type="text"
                maxLength={1000}
                value={notesStr}
                onChange={(e) => setNotesStr(e.target.value)}
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className="rounded-lg border border-[#E6E3DC] px-4 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2]"
            >
              {bi('إلغاء', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className={`rounded-lg px-5 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                canBranchDirectEdit ? 'bg-[#8F7748] hover:bg-[#7A643B]' : 'bg-[#111111] hover:bg-[#262421]'
              }`}
            >
              {busy
                ? bi('جاري الحفظ...', 'Saving...')
                : isAdmin
                  ? bi('حفظ واعتماد التعديل', 'Save & Approve Amendment')
                  : canBranchDirectEdit
                    ? bi('حفظ التعديل', 'Save Changes')
                    : bi('إرسال طلب التعديل', 'Submit Amendment Request')}
            </button>
          </div>
        </form>
      )}

      {/* Current Financial Values + Original Values Comparison */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#E6E3DC] pb-3">
            <h3 className="text-sm font-bold text-[#161513]">
              {bi('التفاصيل المالية الحالية', 'Current Financial Breakdown')}
            </h3>
            <span className="font-mono text-xs text-[#6E6A63]">
              {bi(`الإصدار v${report.amendmentVersion + 1}`, `Version v${report.amendmentVersion + 1}`)}
            </span>
          </div>

          <div className="mt-4 divide-y divide-[#E6E3DC]">
            {[
              { label: bi('مبيعات الكاش', 'Cash Sales'), val: report.cashHalalas, orig: report.originalValues.cashHalalas },
              { label: bi('مبيعات الشبكة', 'Card Sales'), val: report.cardHalalas, orig: report.originalValues.cardHalalas },
              {
                label: bi('إجمالي المبيعات (كاش + شبكة)', 'Total Sales (Cash + Card)'),
                val: report.totalSalesHalalas,
                orig: report.originalValues.totalSalesHalalas,
                bold: true,
              },
              { label: bi('المصروفات', 'Expenses'), val: report.expensesHalalas, orig: report.originalValues.expensesHalalas },
              {
                label: bi('صافي المبيعات (إجمالي − مصروفات)', 'Net Sales (Total − Expenses)'),
                val: report.netSalesHalalas,
                orig: report.originalValues.netSalesHalalas,
                bold: true,
                green: true,
              },
              {
                label: carryoverInfo.previousReportDate
                  ? bi(
                      `كاش اليوم السابق (مرحّل من ${carryoverInfo.previousReportDate})`,
                      `Previous Day Cash (Carried from ${carryoverInfo.previousReportDate})`,
                    )
                  : bi('كاش اليوم السابق (مرحّل)', 'Previous Day Cash (Carryover)'),
                val: currentDepositCalc.previousCashBalanceHalalas,
                orig: currentDepositCalc.previousCashBalanceHalalas,
              },
              {
                label: bi('الإيداع المطلوب (السابق + الكاش − المصروفات)', 'Expected Deposit (Prev + Cash − Expenses)'),
                val: currentDepositCalc.requiredDepositHalalas,
                orig: currentDepositCalc.requiredDepositHalalas,
                bold: true,
              },
              {
                label: bi('الإيداع البنكي الفعلي', 'Actual Bank Deposit'),
                val: report.depositHalalas,
                orig: report.originalValues.depositHalalas,
              },
              {
                label: bi('الرصيد المرحّل لليوم التالي (المطلوب − الإيداع)', 'Carryover to Next Day (Expected − Deposit)'),
                val: currentDepositCalc.carriedOverBalanceHalalas,
                orig: currentDepositCalc.carriedOverBalanceHalalas,
                bold: true,
                amber: currentDepositCalc.carriedOverBalanceHalalas > 0,
                warn: currentDepositCalc.carriedOverBalanceHalalas < 0,
                green: currentDepositCalc.carriedOverBalanceHalalas === 0,
              },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between py-3 text-sm">
                <span className={row.bold ? 'font-bold text-[#161513]' : 'text-[#6E6A63]'}>{row.label}</span>
                <div className="text-end">
                  <span
                    dir="ltr"
                    className={`font-mono tabular-nums ${
                      row.warn
                        ? 'font-bold text-[#B91C1C]'
                        : row.amber
                          ? 'font-bold text-[#8F7748]'
                          : row.green
                            ? 'font-bold text-[#15803D]'
                            : row.bold
                              ? 'font-bold text-[#111111]'
                              : 'text-[#161513]'
                    }`}
                  >
                    {formatSARFromHalalas(row.val, true, lang)}
                  </span>
                  {report.amendmentVersion > 0 && row.orig !== row.val && (
                    <span className="ms-2 block font-mono text-[11px] text-[#6E6A63] line-through" dir="ltr">
                      {bi('الأصل:', 'Original:')} {formatSARFromHalalas(row.orig, true, lang)}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {report.notes && (
            <div className="mt-5 rounded-lg bg-[#F6F5F2] p-4">
              <p className="text-xs font-semibold text-[#161513]">{bi('ملاحظات التقرير', 'Report Notes')}</p>
              <p className="mt-1 text-xs leading-relaxed text-[#6E6A63]">{report.notes}</p>
            </div>
          )}

          {report.amendmentReason && (
            <div className="mt-3 rounded-lg border border-[#C6B697]/35 bg-[#C6B697]/8 p-4">
              <p className="text-xs font-semibold text-[#161513]">
                {bi('آخر سبب تعديل مسجّل', 'Latest Recorded Amendment Reason')}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#6E6A63]">{report.amendmentReason}</p>
            </div>
          )}
        </div>

        {/* Original Values & Audit History */}
        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-[#E6E3DC] bg-white p-6">
            <h3 className="border-b border-[#E6E3DC] pb-3 text-sm font-bold text-[#161513]">
              {bi('القيم الأصلية عند أول إرسال (غير قابلة للحذف)', 'Original Submitted Values (Immutable)')}
            </h3>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
              {[
                { label: bi('الكاش الأصلي', 'Original Cash'), val: report.originalValues.cashHalalas },
                { label: bi('الشبكة الأصلية', 'Original Card'), val: report.originalValues.cardHalalas },
                { label: bi('المصروفات الأصلية', 'Original Expenses'), val: report.originalValues.expensesHalalas },
                { label: bi('الإيداع الأصلي', 'Original Deposit'), val: report.originalValues.depositHalalas },
                { label: bi('إجمالي المبيعات الأصلي', 'Original Total Sales'), val: report.originalValues.totalSalesHalalas },
                { label: bi('صافي المبيعات الأصلي', 'Original Net Sales'), val: report.originalValues.netSalesHalalas },
              ].map((item) => (
                <div key={item.label} className="rounded-lg bg-[#F6F5F2] p-3">
                  <dt className="text-[#6E6A63]">{item.label}</dt>
                  <dd className="mt-1 font-mono font-semibold text-[#161513] tabular-nums" dir="ltr">
                    {formatSARFromHalalas(item.val, true, lang)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {isAdmin && (
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-6">
              <div className="flex items-center gap-2 border-b border-[#E6E3DC] pb-3">
                <History className="h-4 w-4 text-[#111111]" />
                <h3 className="text-sm font-bold text-[#161513]">
                  {bi('سجل التعديلات لهذا التقرير', 'Report Audit History')}
                </h3>
              </div>
              {history.length === 0 ? (
                <p className="mt-4 text-xs text-[#6E6A63]">
                  {bi('لا توجد أحداث تدقيق مسجلة بعد.', 'No audit events recorded yet.')}
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {history.map((log) => (
                    <div key={log.auditId} className="rounded-lg border border-[#E6E3DC] p-3.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#111111]">
                          {getAuditActionLabel(log.action, lang)}
                        </span>
                        <span className="font-mono text-[10px] text-[#6E6A63]">
                          {formatRiyadhDateTime(log.timestamp, lang)}
                        </span>
                      </div>
                      <p className="mt-1 text-[#6E6A63]">
                        {bi('بواسطة:', 'By:')} {log.actorName}
                      </p>
                      {log.reason && (
                        <p className="mt-1 text-[#161513]">
                          {bi('السبب:', 'Reason:')} {log.reason}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        variant="danger"
        title={bi('تأكيد حذف التقرير اليومي', 'Confirm Daily Report Deletion')}
        description={bi(
          `هل أنت متأكد من حذف تقرير فرع "${report.branchName}" بتاريخ ${report.reportDate} بإجمالي مبيعات ${formatSARFromHalalas(report.totalSalesHalalas, true, lang)}؟ لا يمكن التراجع عن هذا الإجراء بعد الحذف، وسيتم توثيقه في سجل التدقيق.`,
          `Are you sure you want to delete the report for "${report.branchName}" on ${report.reportDate} with total sales ${formatSARFromHalalas(report.totalSalesHalalas, true, lang)}? This cannot be undone and will be logged in the audit trail.`,
        )}
        confirmLabel={bi('حذف التقرير نهائياً', 'Permanently Delete Report')}
        loading={busy}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!busy) setDeleteOpen(false);
        }}
      />
    </div>
  );
}
