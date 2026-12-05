import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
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
  AUDIT_ACTION_LABELS,
  calculateFinancialsFromHalalas,
  computeCashDepositBreakdown,
  formatArabicDate,
  formatRiyadhDateTime,
  formatSARFromHalalas,
  getCarryoverBeforeDate,
  parseMoneyToHalalas,
} from '../utils/finance';

export function ReportDetail() {
  const { reportId } = useParams<{ reportId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { profile } = useAuth();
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
      notify('error', 'تعذر تحميل التقرير', parseArabicError(err));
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

  if (loading) {
    return (
      <div className="rounded-xl border border-[#E6E3DC] bg-white p-10 text-center text-sm text-[#6E6A63]">
        جاري تحميل تفاصيل التقرير المالي...
      </div>
    );
  }

  if (!report) {
    return (
      <div className="rounded-xl border border-[#E6E3DC] bg-white p-10 text-center">
        <p className="text-base font-bold text-[#161513]">التقرير غير موجود أو لا تملك صلاحية عرضه</p>
        <Link
          to="/reports"
          className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#111111] hover:underline"
        >
          <ArrowRight className="h-4 w-4" />
          <span>العودة إلى قائمة التقارير</span>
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
      notify('warning', 'سبب التعديل مطلوب', 'يرجى كتابة سبب واضح للتعديل ليتم حفظه في سجل التدقيق.');
      return;
    }

    const cash = Number(cashStr);
    const card = Number(cardStr);
    const expenses = expStr.trim() === '' ? 0 : Number(expStr);
    const deposit = depStr.trim() === '' ? 0 : Number(depStr);
    if ([cash, card, expenses, deposit].some((v) => !Number.isFinite(v) || v < 0)) {
      notify('error', 'قيم مالية غير صالحة', 'تأكد من إدخال قيم موجبة أو صفر فقط.');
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
        notify('success', 'تم تعديل واعتماد التقرير بنجاح', 'تم حفظ القيم الأصلية وتوثيق التعديل في سجل التدقيق.');
      } else if (canBranchDirectEdit) {
        await branchEditReport(
          report,
          {
            cash,
            card,
            expenses,
            deposit,
            notes: notesStr,
            reason: reasonStr.trim() || 'تعديل بيانات التقرير اليومي من قِبل الفرع',
          },
          profile,
        );
        notify('success', 'تم تعديل التقرير وحفظه بنجاح', 'تم تحديث القيم المالية والاحتفاظ بالقيم الأصلية للمراجعة.');
      } else if (canBranchRequestAmend) {
        await requestReportAmendment(
          report,
          { cash, card, expenses, deposit, notes: notesStr, reason: reasonStr },
          profile,
        );
        notify('success', 'تم إرسال طلب التعديل للإدارة', 'سيتم إشعار مدير النظام لمراجعة الطلب واعتماده.');
      }
      setEditOpen(false);
      setReasonStr('');
      await loadReport();
    } catch (err) {
      notify('error', 'فشل حفظ التعديل', parseArabicError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApprovePending = async () => {
    if (!profile || busy) return;
    setBusy(true);
    try {
      await approvePendingAmendment(report, profile);
      notify('success', 'تم اعتماد طلب التعديل وتحديث الأرقام المالية');
      await loadReport();
    } catch (err) {
      notify('error', 'تعذر اعتماد التعديل', parseArabicError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRejectPending = async () => {
    if (!profile || busy) return;
    setBusy(true);
    try {
      await rejectPendingAmendment(report, rejectReason || 'تم رفض طلب التعديل بعد المراجعة', profile);
      notify('info', 'تم رفض طلب التعديل وإشعار الفرع');
      setRejectReason('');
      await loadReport();
    } catch (err) {
      notify('error', 'تعذر رفض الطلب', parseArabicError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApproveSubmitted = async () => {
    if (!profile || busy) return;
    setBusy(true);
    try {
      await approveSubmittedReport(report, profile);
      notify('success', 'تم اعتماد التقرير اليومي بنجاح');
      await loadReport();
    } catch (err) {
      notify('error', 'تعذر اعتماد التقرير', parseArabicError(err));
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
        'تم حذف التقرير بنجاح',
        `تم حذف تقرير ${report.branchName} بتاريخ ${report.reportDate} وتوثيق العملية في سجل التدقيق.`,
      );
      setDeleteOpen(false);
      navigate('/reports', { replace: true });
    } catch (err) {
      notify('error', 'تعذر حذف التقرير', parseArabicError(err));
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
            <ArrowRight className="h-3.5 w-3.5" />
            <span>العودة إلى التقارير اليومية</span>
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-bold text-[#161513]">
              {report.branchName} · {formatArabicDate(report.reportDate)}
            </h2>
            <ReportStatusText status={report.status} />
          </div>
          <p className="mt-1 font-mono text-xs text-[#6E6A63]">
            {report.reportId} · {formatRiyadhDateTime(report.submittedAt)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              printReportsAsPdf({
                title: `تقرير مبيعات ${report.branchName} — ${report.reportDate}`,
                dateRangeLabel: report.reportDate,
                branchLabel: report.branchName,
                reports: [report],
                allReports: branchHistory.length > 0 ? branchHistory : [report],
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-3.5 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>طباعة التقرير</span>
          </button>

          {isAdmin && report.status === 'submitted' && (
            <button
              type="button"
              disabled={busy}
              onClick={handleApproveSubmitted}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#157347] disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>اعتماد التقرير</span>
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
                  ? 'تعديل معتمد للتقرير'
                  : canBranchDirectEdit
                    ? 'تعديل التقرير'
                    : 'طلب تعديل التقرير'}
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
              <span>حذف التقرير</span>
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
              <h3 className="text-sm font-bold text-[#161513]">طلب تعديل بانتظار اعتماد مدير النظام</h3>
              <p className="mt-1 text-xs text-[#6E6A63]">
                مقدم الطلب: <strong>{report.pendingAmendment.requestedByName || 'مدير الفرع'}</strong> · السبب:{' '}
                <strong className="text-[#161513]">{report.pendingAmendment.reason || report.amendmentReason}</strong>
              </p>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-[#E6E3DC] text-[#6E6A63]">
                      <th className="py-2 font-semibold">البند المالي</th>
                      <th className="py-2 font-semibold">القيمة الحالية</th>
                      <th className="py-2 font-semibold">القيمة المطلوبة بعد التعديل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E3DC]">
                    {[
                      { label: 'الكاش', cur: report.cashHalalas, req: report.pendingAmendment.cashHalalas },
                      { label: 'الشبكة', cur: report.cardHalalas, req: report.pendingAmendment.cardHalalas },
                      { label: 'إجمالي المبيعات', cur: report.totalSalesHalalas, req: report.pendingAmendment.totalSalesHalalas },
                      { label: 'المصروفات', cur: report.expensesHalalas, req: report.pendingAmendment.expensesHalalas },
                      { label: 'صافي المبيعات', cur: report.netSalesHalalas, req: report.pendingAmendment.netSalesHalalas },
                      { label: 'كاش اليوم السابق (مرحّل)', cur: currentDepositCalc.previousCashBalanceHalalas, req: currentDepositCalc.previousCashBalanceHalalas },
                      {
                        label: 'الإيداع المطلوب (السابق + الكاش − المصروف)',
                        cur: currentDepositCalc.requiredDepositHalalas,
                        req: pendingDepositCalc?.requiredDepositHalalas ?? currentDepositCalc.requiredDepositHalalas,
                      },
                      { label: 'الإيداع الفعلي', cur: report.depositHalalas, req: report.pendingAmendment.depositHalalas },
                      {
                        label: 'الرصيد المرحّل لليوم التالي',
                        cur: currentDepositCalc.carriedOverBalanceHalalas,
                        req: pendingDepositCalc?.carriedOverBalanceHalalas ?? currentDepositCalc.carriedOverBalanceHalalas,
                      },
                    ].map((row) => (
                      <tr key={row.label}>
                        <td className="py-2.5 font-medium text-[#161513]">{row.label}</td>
                        <td className="py-2.5 font-mono text-[#6E6A63] tabular-nums" dir="ltr">
                          {formatSARFromHalalas(row.cur)}
                        </td>
                        <td
                          className={`py-2.5 font-mono font-semibold tabular-nums ${
                            row.cur !== row.req ? 'text-[#B45309]' : 'text-[#161513]'
                          }`}
                          dir="ltr"
                        >
                          {formatSARFromHalalas(row.req)}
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
                    placeholder="سبب الرفض (في حال عدم الموافقة)..."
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
                      <span>رفض الطلب</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleApprovePending}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#157347] disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>اعتماد وتطبيق التعديل</span>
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
                ? 'نموذج التعديل الإداري المعتمد'
                : canBranchDirectEdit
                  ? 'تعديل بيانات التقرير اليومي'
                  : 'رفع طلب تعديل تقرير معتمد إلى الإدارة'}
            </h3>
            <p className="mt-0.5 text-xs text-[#6E6A63]">
              يتم الاحتفاظ بالقيم الأصلية للتقرير بشكل دائم وتوثيق كافة التعديلات في سجل التدقيق.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: 'الكاش (ر.س)', value: cashStr, set: setCashStr, isDeposit: false, optional: false },
              { label: 'الشبكة (ر.س)', value: cardStr, set: setCardStr, isDeposit: false, optional: false },
              { label: 'المصروفات (ر.س)', value: expStr, set: setExpStr, isDeposit: false, optional: true },
              { label: 'مبلغ الإيداع (أي مبلغ)', value: depStr, set: setDepStr, isDeposit: true, optional: true },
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
                      تعبئة سريعة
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
                  placeholder={f.isDeposit ? 'أي مبلغ أو 0' : '0.00'}
                  className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2 text-left font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-lg bg-[#F6F5F2] p-4 text-xs sm:grid-cols-4">
            <div>
              <span className="text-[#6E6A63]">إجمالي المبيعات الجديد:</span>
              <p className="mt-1 font-mono text-sm font-bold text-[#111111]" dir="ltr">
                {formatSARFromHalalas(previewCalc.totalSalesHalalas)}
              </p>
            </div>
            <div>
              <span className="text-[#6E6A63]">صافي المبيعات الجديد:</span>
              <p className="mt-1 font-mono text-sm font-bold text-[#15803D]" dir="ltr">
                {formatSARFromHalalas(previewCalc.netSalesHalalas)}
              </p>
            </div>
            <div>
              <span className="text-[#6E6A63]">الإيداع المطلوب:</span>
              <p className="mt-1 font-mono text-sm font-bold text-[#161513]" dir="ltr">
                {formatSARFromHalalas(previewDepositCalc.requiredDepositHalalas)}
              </p>
            </div>
            <div>
              <span className="text-[#6E6A63]">الرصيد المرحّل للتالي:</span>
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
                {formatSARFromHalalas(previewDepositCalc.carriedOverBalanceHalalas)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                {canBranchDirectEdit ? 'سبب التعديل (اختياري)' : 'سبب التعديل (إلزامي)'}
              </label>
              <input
                type="text"
                required={!canBranchDirectEdit}
                maxLength={500}
                value={reasonStr}
                onChange={(e) => setReasonStr(e.target.value)}
                placeholder="مثال: تصحيح مبلغ الشبكة أو الإيداع البنكي..."
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">ملاحظات التقرير</label>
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
              إلغاء
            </button>
            <button
              type="submit"
              disabled={busy}
              className={`rounded-lg px-5 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                canBranchDirectEdit ? 'bg-[#8F7748] hover:bg-[#7A643B]' : 'bg-[#111111] hover:bg-[#262421]'
              }`}
            >
              {busy
                ? 'جاري الحفظ...'
                : isAdmin
                  ? 'حفظ واعتماد التعديل'
                  : canBranchDirectEdit
                    ? 'حفظ التعديل'
                    : 'إرسال طلب التعديل'}
            </button>
          </div>
        </form>
      )}

      {/* Current Financial Values + Original Values Comparison */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#E6E3DC] pb-3">
            <h3 className="text-sm font-bold text-[#161513]">التفاصيل المالية الحالية</h3>
            <span className="font-mono text-xs text-[#6E6A63]">الإصدار v{report.amendmentVersion + 1}</span>
          </div>

          <div className="mt-4 divide-y divide-[#E6E3DC]">
            {[
              { label: 'مبيعات الكاش', val: report.cashHalalas, orig: report.originalValues.cashHalalas },
              { label: 'مبيعات الشبكة', val: report.cardHalalas, orig: report.originalValues.cardHalalas },
              { label: 'إجمالي المبيعات (كاش + شبكة)', val: report.totalSalesHalalas, orig: report.originalValues.totalSalesHalalas, bold: true },
              { label: 'المصروفات', val: report.expensesHalalas, orig: report.originalValues.expensesHalalas },
              { label: 'صافي المبيعات (إجمالي − مصروفات)', val: report.netSalesHalalas, orig: report.originalValues.netSalesHalalas, bold: true, green: true },
              {
                label: carryoverInfo.previousReportDate
                  ? `كاش اليوم السابق (مرحّل من ${carryoverInfo.previousReportDate})`
                  : 'كاش اليوم السابق (مرحّل)',
                val: currentDepositCalc.previousCashBalanceHalalas,
                orig: currentDepositCalc.previousCashBalanceHalalas,
              },
              {
                label: 'الإيداع المطلوب (السابق + الكاش − المصروفات)',
                val: currentDepositCalc.requiredDepositHalalas,
                orig: currentDepositCalc.requiredDepositHalalas,
                bold: true,
              },
              { label: 'الإيداع البنكي الفعلي', val: report.depositHalalas, orig: report.originalValues.depositHalalas },
              {
                label: 'الرصيد المرحّل لليوم التالي (المطلوب − الإيداع)',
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
                <div className="text-left">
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
                    {formatSARFromHalalas(row.val)}
                  </span>
                  {report.amendmentVersion > 0 && row.orig !== row.val && (
                    <span className="mr-2 block font-mono text-[11px] text-[#6E6A63] line-through" dir="ltr">
                      الأصل: {formatSARFromHalalas(row.orig)}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {report.notes && (
            <div className="mt-5 rounded-lg bg-[#F6F5F2] p-4">
              <p className="text-xs font-semibold text-[#161513]">ملاحظات التقرير</p>
              <p className="mt-1 text-xs leading-relaxed text-[#6E6A63]">{report.notes}</p>
            </div>
          )}

          {report.amendmentReason && (
            <div className="mt-3 rounded-lg border border-[#C6B697]/35 bg-[#C6B697]/8 p-4">
              <p className="text-xs font-semibold text-[#161513]">آخر سبب تعديل مسجّل</p>
              <p className="mt-1 text-xs leading-relaxed text-[#6E6A63]">{report.amendmentReason}</p>
            </div>
          )}
        </div>

        {/* Original Values & Audit History */}
        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-[#E6E3DC] bg-white p-6">
            <h3 className="border-b border-[#E6E3DC] pb-3 text-sm font-bold text-[#161513]">
              القيم الأصلية عند أول إرسال (غير قابلة للحذف)
            </h3>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
              {[
                { label: 'الكاش الأصلي', val: report.originalValues.cashHalalas },
                { label: 'الشبكة الأصلية', val: report.originalValues.cardHalalas },
                { label: 'المصروفات الأصلية', val: report.originalValues.expensesHalalas },
                { label: 'الإيداع الأصلي', val: report.originalValues.depositHalalas },
                { label: 'إجمالي المبيعات الأصلي', val: report.originalValues.totalSalesHalalas },
                { label: 'صافي المبيعات الأصلي', val: report.originalValues.netSalesHalalas },
              ].map((item) => (
                <div key={item.label} className="rounded-lg bg-[#F6F5F2] p-3">
                  <dt className="text-[#6E6A63]">{item.label}</dt>
                  <dd className="mt-1 font-mono font-semibold text-[#161513] tabular-nums" dir="ltr">
                    {formatSARFromHalalas(item.val)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {isAdmin && (
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-6">
              <div className="flex items-center gap-2 border-b border-[#E6E3DC] pb-3">
                <History className="h-4 w-4 text-[#111111]" />
                <h3 className="text-sm font-bold text-[#161513]">سجل التعديلات لهذا التقرير</h3>
              </div>
              {history.length === 0 ? (
                <p className="mt-4 text-xs text-[#6E6A63]">لا توجد أحداث تدقيق مسجلة بعد.</p>
              ) : (
                <div className="mt-4 space-y-3">
                  {history.map((log) => (
                    <div key={log.auditId} className="rounded-lg border border-[#E6E3DC] p-3.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#111111]">
                          {AUDIT_ACTION_LABELS[log.action] || log.action}
                        </span>
                        <span className="font-mono text-[10px] text-[#6E6A63]">
                          {formatRiyadhDateTime(log.timestamp)}
                        </span>
                      </div>
                      <p className="mt-1 text-[#6E6A63]">بواسطة: {log.actorName}</p>
                      {log.reason && <p className="mt-1 text-[#161513]">السبب: {log.reason}</p>}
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
        title="تأكيد حذف التقرير اليومي"
        description={`هل أنت متأكد من حذف تقرير فرع "${report.branchName}" بتاريخ ${report.reportDate} بإجمالي مبيعات ${formatSARFromHalalas(report.totalSalesHalalas)}؟ لا يمكن التراجع عن هذا الإجراء بعد الحذف، وسيتم توثيقه في سجل التدقيق.`}
        confirmLabel="حذف التقرير نهائياً"
        loading={busy}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!busy) setDeleteOpen(false);
        }}
      />
    </div>
  );
}
