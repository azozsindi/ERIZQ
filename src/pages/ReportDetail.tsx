import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Edit3,
  History,
  Printer,
  XCircle,
} from 'lucide-react';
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
  fetchReportById,
  rejectPendingAmendment,
  requestReportAmendment,
} from '../services/reportService';
import { AuditLog, DailyReport } from '../types/erizq';
import {
  AUDIT_ACTION_LABELS,
  calculateFinancialsFromHalalas,
  formatArabicDate,
  formatRiyadhDateTime,
  formatSARFromHalalas,
  parseMoneyToHalalas,
} from '../utils/finance';

export function ReportDetail() {
  const { reportId } = useParams<{ reportId: string }>();
  const { profile } = useAuth();
  const { notify } = useToast();

  const [report, setReport] = useState<DailyReport | null>(null);
  const [history, setHistory] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Amendment editor state
  const [editOpen, setEditOpen] = useState(false);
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
        if (profile?.role === 'admin') {
          const logs = await fetchAuditLogsForReport(rep.reportId);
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

  if (loading) {
    return (
      <div className="rounded-xl border border-[#E2E8E4] bg-white p-10 text-center text-sm text-[#64746C]">
        جاري تحميل تفاصيل التقرير المالي...
      </div>
    );
  }

  if (!report) {
    return (
      <div className="rounded-xl border border-[#E2E8E4] bg-white p-10 text-center">
        <p className="text-base font-bold text-[#1E2923]">التقرير غير موجود أو لا تملك صلاحية عرضه</p>
        <Link
          to="/reports"
          className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#123D2C] hover:underline"
        >
          <ArrowRight className="h-4 w-4" />
          <span>العودة إلى قائمة التقارير</span>
        </Link>
      </div>
    );
  }

  const isAdmin = profile?.role === 'admin';
  const isBranchManager = profile?.role === 'branch_manager';

  const handleAmendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || busy) return;
    if (!reasonStr.trim()) {
      notify('warning', 'سبب التعديل مطلوب', 'يرجى كتابة سبب واضح للتعديل ليتم حفظه في سجل التدقيق.');
      return;
    }

    const cash = Number(cashStr);
    const card = Number(cardStr);
    const expenses = Number(expStr);
    const deposit = Number(depStr);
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
      } else if (isBranchManager) {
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

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col gap-4 rounded-xl border border-[#E2E8E4] bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            to="/reports"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#64746C] hover:text-[#123D2C]"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            <span>العودة إلى التقارير اليومية</span>
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-bold text-[#1E2923]">
              {report.branchName} · {formatArabicDate(report.reportDate)}
            </h2>
            <ReportStatusText status={report.status} />
          </div>
          <p className="mt-1 font-mono text-xs text-[#64746C]">
            {report.reportId} · أُرسل بواسطة {report.employeeName} · {formatRiyadhDateTime(report.submittedAt)}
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
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8E4] bg-white px-3.5 py-2 text-xs font-medium text-[#1E2923] hover:bg-[#F5F7F5]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>طباعة التقرير</span>
          </button>

          {isAdmin && report.status === 'submitted' && (
            <button
              type="button"
              disabled={busy}
              onClick={handleApproveSubmitted}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#198754] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#157347] disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>اعتماد التقرير</span>
            </button>
          )}

          {(isAdmin || (isBranchManager && report.status !== 'pending_approval')) && (
            <button
              type="button"
              onClick={() => setEditOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#123D2C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D5B40]"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{isAdmin ? 'تعديل معتمد للتقرير' : 'طلب تعديل التقرير'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Pending Amendment Approval Panel (Admin Review) */}
      {report.status === 'pending_approval' && report.pendingAmendment && (
        <section className="rounded-xl border border-[#D69E2E]/50 bg-white p-6">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B7791F]" />
            <div className="flex-1">
              <h3 className="text-sm font-bold text-[#1E2923]">طلب تعديل بانتظار اعتماد مدير النظام</h3>
              <p className="mt-1 text-xs text-[#64746C]">
                مقدم الطلب: <strong>{report.pendingAmendment.requestedByName || 'مدير الفرع'}</strong> · السبب:{' '}
                <strong className="text-[#1E2923]">{report.pendingAmendment.reason || report.amendmentReason}</strong>
              </p>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-[#E2E8E4] text-[#64746C]">
                      <th className="py-2 font-semibold">البند المالي</th>
                      <th className="py-2 font-semibold">القيمة الحالية</th>
                      <th className="py-2 font-semibold">القيمة المطلوبة بعد التعديل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8E4]">
                    {[
                      { label: 'الكاش', cur: report.cashHalalas, req: report.pendingAmendment.cashHalalas },
                      { label: 'الشبكة', cur: report.cardHalalas, req: report.pendingAmendment.cardHalalas },
                      { label: 'إجمالي المبيعات', cur: report.totalSalesHalalas, req: report.pendingAmendment.totalSalesHalalas },
                      { label: 'المصروفات', cur: report.expensesHalalas, req: report.pendingAmendment.expensesHalalas },
                      { label: 'صافي المبيعات', cur: report.netSalesHalalas, req: report.pendingAmendment.netSalesHalalas },
                      { label: 'الإيداع', cur: report.depositHalalas, req: report.pendingAmendment.depositHalalas },
                      { label: 'فرق الإيداع', cur: report.depositDifferenceHalalas, req: report.pendingAmendment.depositDifferenceHalalas },
                    ].map((row) => (
                      <tr key={row.label}>
                        <td className="py-2.5 font-medium text-[#1E2923]">{row.label}</td>
                        <td className="py-2.5 font-mono text-[#64746C] tabular-nums" dir="ltr">
                          {formatSARFromHalalas(row.cur)}
                        </td>
                        <td
                          className={`py-2.5 font-mono font-semibold tabular-nums ${
                            row.cur !== row.req ? 'text-[#B7791F]' : 'text-[#1E2923]'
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
                <div className="mt-5 flex flex-col gap-3 border-t border-[#E2E8E4] pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <input
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="سبب الرفض (في حال عدم الموافقة)..."
                    className="flex-1 rounded-lg border border-[#E2E8E4] px-3 py-2 text-xs text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleRejectPending}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#DC3545]/40 bg-white px-4 py-2 text-xs font-semibold text-[#DC3545] hover:bg-[#DC3545]/5 disabled:opacity-50"
                    >
                      <XCircle className="h-4 w-4" />
                      <span>رفض الطلب</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleApprovePending}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#198754] px-4 py-2 text-xs font-semibold text-white hover:bg-[#157347] disabled:opacity-50"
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
      {editOpen && (
        <form onSubmit={handleAmendSubmit} className="space-y-5 rounded-xl border border-[#123D2C]/30 bg-white p-6">
          <div>
            <h3 className="text-sm font-bold text-[#123D2C]">
              {isAdmin ? 'نموذج التعديل الإداري المعتمد' : 'رفع طلب تعديل تقرير إلى مدير النظام'}
            </h3>
            <p className="mt-0.5 text-xs text-[#64746C]">
              يتم الاحتفاظ بالقيم الأصلية للتقرير بشكل دائم وتوثيق كافة الفروقات في سجل التدقيق.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: 'الكاش (ر.س)', value: cashStr, set: setCashStr },
              { label: 'الشبكة (ر.س)', value: cardStr, set: setCardStr },
              { label: 'المصروفات (ر.س)', value: expStr, set: setExpStr },
              { label: 'الإيداع (ر.س)', value: depStr, set: setDepStr },
            ].map((f) => (
              <div key={f.label}>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">{f.label}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  dir="ltr"
                  required
                  value={f.value}
                  onChange={(e) => f.set(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8E4] px-3 py-2 text-left font-mono text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-lg bg-[#F5F7F5] p-4 text-xs sm:grid-cols-3">
            <div>
              <span className="text-[#64746C]">إجمالي المبيعات الجديد:</span>
              <p className="mt-1 font-mono text-sm font-bold text-[#123D2C]" dir="ltr">
                {formatSARFromHalalas(previewCalc.totalSalesHalalas)}
              </p>
            </div>
            <div>
              <span className="text-[#64746C]">صافي المبيعات الجديد:</span>
              <p className="mt-1 font-mono text-sm font-bold text-[#198754]" dir="ltr">
                {formatSARFromHalalas(previewCalc.netSalesHalalas)}
              </p>
            </div>
            <div>
              <span className="text-[#64746C]">فرق الإيداع الجديد:</span>
              <p className="mt-1 font-mono text-sm font-bold text-[#DC3545]" dir="ltr">
                {formatSARFromHalalas(previewCalc.depositDifferenceHalalas)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">سبب التعديل (إلزامي)</label>
              <input
                type="text"
                required
                maxLength={500}
                value={reasonStr}
                onChange={(e) => setReasonStr(e.target.value)}
                placeholder="مثال: تصحيح إيصال إيداع بنكي بعد المطابقة..."
                className="w-full rounded-lg border border-[#E2E8E4] px-3 py-2 text-xs text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">ملاحظات التقرير</label>
              <input
                type="text"
                maxLength={1000}
                value={notesStr}
                onChange={(e) => setNotesStr(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8E4] px-3 py-2 text-xs text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className="rounded-lg border border-[#E2E8E4] px-4 py-2 text-xs font-medium text-[#1E2923] hover:bg-[#F5F7F5]"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#123D2C] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1D5B40] disabled:opacity-50"
            >
              {busy ? 'جاري الحفظ...' : isAdmin ? 'حفظ واعتماد التعديل' : 'إرسال طلب التعديل'}
            </button>
          </div>
        </form>
      )}

      {/* Current Financial Values + Original Values Comparison */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[#E2E8E4] bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#E2E8E4] pb-3">
            <h3 className="text-sm font-bold text-[#1E2923]">التفاصيل المالية الحالية</h3>
            <span className="font-mono text-xs text-[#64746C]">الإصدار v{report.amendmentVersion + 1}</span>
          </div>

          <div className="mt-4 divide-y divide-[#E2E8E4]">
            {[
              { label: 'مبيعات الكاش', val: report.cashHalalas, orig: report.originalValues.cashHalalas },
              { label: 'مبيعات الشبكة', val: report.cardHalalas, orig: report.originalValues.cardHalalas },
              { label: 'إجمالي المبيعات (كاش + شبكة)', val: report.totalSalesHalalas, orig: report.originalValues.totalSalesHalalas, bold: true },
              { label: 'المصروفات', val: report.expensesHalalas, orig: report.originalValues.expensesHalalas },
              { label: 'صافي المبيعات (إجمالي − مصروفات)', val: report.netSalesHalalas, orig: report.originalValues.netSalesHalalas, bold: true, green: true },
              { label: 'الإيداع البنكي', val: report.depositHalalas, orig: report.originalValues.depositHalalas },
              { label: 'فرق الإيداع (كاش − إيداع)', val: report.depositDifferenceHalalas, orig: report.originalValues.depositDifferenceHalalas, warn: report.depositDifferenceHalalas !== 0 },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between py-3 text-sm">
                <span className={row.bold ? 'font-bold text-[#1E2923]' : 'text-[#64746C]'}>{row.label}</span>
                <div className="text-left">
                  <span
                    dir="ltr"
                    className={`font-mono tabular-nums ${
                      row.warn
                        ? 'font-bold text-[#DC3545]'
                        : row.green
                          ? 'font-bold text-[#198754]'
                          : row.bold
                            ? 'font-bold text-[#123D2C]'
                            : 'text-[#1E2923]'
                    }`}
                  >
                    {formatSARFromHalalas(row.val)}
                  </span>
                  {report.amendmentVersion > 0 && row.orig !== row.val && (
                    <span className="mr-2 block font-mono text-[11px] text-[#64746C] line-through" dir="ltr">
                      الأصل: {formatSARFromHalalas(row.orig)}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {report.notes && (
            <div className="mt-5 rounded-lg bg-[#F5F7F5] p-4">
              <p className="text-xs font-semibold text-[#1E2923]">ملاحظات التقرير</p>
              <p className="mt-1 text-xs leading-relaxed text-[#64746C]">{report.notes}</p>
            </div>
          )}

          {report.amendmentReason && (
            <div className="mt-3 rounded-lg border border-[#C5A45A]/35 bg-[#C5A45A]/8 p-4">
              <p className="text-xs font-semibold text-[#1E2923]">آخر سبب تعديل مسجّل</p>
              <p className="mt-1 text-xs leading-relaxed text-[#64746C]">{report.amendmentReason}</p>
            </div>
          )}
        </div>

        {/* Original Values & Audit History */}
        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-[#E2E8E4] bg-white p-6">
            <h3 className="border-b border-[#E2E8E4] pb-3 text-sm font-bold text-[#1E2923]">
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
                <div key={item.label} className="rounded-lg bg-[#F5F7F5] p-3">
                  <dt className="text-[#64746C]">{item.label}</dt>
                  <dd className="mt-1 font-mono font-semibold text-[#1E2923] tabular-nums" dir="ltr">
                    {formatSARFromHalalas(item.val)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {isAdmin && (
            <div className="rounded-xl border border-[#E2E8E4] bg-white p-6">
              <div className="flex items-center gap-2 border-b border-[#E2E8E4] pb-3">
                <History className="h-4 w-4 text-[#123D2C]" />
                <h3 className="text-sm font-bold text-[#1E2923]">سجل التعديلات لهذا التقرير</h3>
              </div>
              {history.length === 0 ? (
                <p className="mt-4 text-xs text-[#64746C]">لا توجد أحداث تدقيق مسجلة بعد.</p>
              ) : (
                <div className="mt-4 space-y-3">
                  {history.map((log) => (
                    <div key={log.auditId} className="rounded-lg border border-[#E2E8E4] p-3.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#123D2C]">
                          {AUDIT_ACTION_LABELS[log.action] || log.action}
                        </span>
                        <span className="font-mono text-[10px] text-[#64746C]">
                          {formatRiyadhDateTime(log.timestamp)}
                        </span>
                      </div>
                      <p className="mt-1 text-[#64746C]">بواسطة: {log.actorName}</p>
                      {log.reason && <p className="mt-1 text-[#1E2923]">السبب: {log.reason}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
