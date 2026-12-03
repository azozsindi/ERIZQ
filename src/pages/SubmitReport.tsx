import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  FilePlus2,
  Info,
  Send,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { fetchBranchesForUser } from '../services/branchService';
import { parseArabicError } from '../services/firestoreError';
import { checkDuplicateReport, submitDailyReport } from '../services/reportService';
import { DEFAULT_SYSTEM_SETTINGS, fetchSystemSettings } from '../services/settingsService';
import { Branch, DailyReport, SystemSettings } from '../types/erizq';
import {
  calculateFinancialsFromHalalas,
  formatArabicDate,
  formatRiyadhDateTime,
  formatSARFromHalalas,
  getRiyadhTodayIso,
  parseMoneyToHalalas,
  shiftIsoDate,
} from '../utils/finance';

export function SubmitReport() {
  const { profile, assignedBranch } = useAuth();
  const { notify } = useToast();
  const [searchParams] = useSearchParams();

  const todayIso = getRiyadhTodayIso();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [settings, setSettings] = useState<Omit<SystemSettings, 'updatedAt'>>(DEFAULT_SYSTEM_SETTINGS);
  const [loadingInit, setLoadingInit] = useState(true);

  const [reportDate, setReportDate] = useState(todayIso);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [cashInput, setCashInput] = useState('');
  const [cardInput, setCardInput] = useState('');
  const [expensesInput, setExpensesInput] = useState('');
  const [depositInput, setDepositInput] = useState('');
  const [notes, setNotes] = useState('');

  const [duplicateExists, setDuplicateExists] = useState(false);
  const [checkingDuplicate, setCheckingDuplicate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedReport, setSubmittedReport] = useState<DailyReport | null>(null);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    const init = async () => {
      setLoadingInit(true);
      try {
        const [brList, sys] = await Promise.all([
          fetchBranchesForUser(profile),
          fetchSystemSettings().catch(() => null),
        ]);
        if (!active) return;

        const activeBranches = brList.filter((b) => b.status === 'active');
        setBranches(activeBranches);
        if (sys) setSettings(sys);

        if (profile.role === 'admin') {
          const urlBranch = searchParams.get('branch');
          if (urlBranch && activeBranches.some((b) => b.branchId === urlBranch)) {
            setSelectedBranchId(urlBranch);
          } else if (activeBranches.length > 0) {
            setSelectedBranchId(activeBranches[0].branchId);
          }
        } else if (profile.branchId) {
          setSelectedBranchId(profile.branchId);
        }
      } catch (err) {
        if (active) notify('error', 'تعذر تحميل بيانات الفروع', parseArabicError(err));
      } finally {
        if (active) setLoadingInit(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  const activeBranch = useMemo(() => {
    if (profile?.role !== 'admin') {
      return assignedBranch || branches.find((b) => b.branchId === profile?.branchId) || null;
    }
    return branches.find((b) => b.branchId === selectedBranchId) || null;
  }, [profile, assignedBranch, branches, selectedBranchId]);

  // Proactive duplicate report check whenever branch or date changes
  useEffect(() => {
    if (!activeBranch || !reportDate) {
      setDuplicateExists(false);
      return;
    }
    let active = true;
    setCheckingDuplicate(true);
    checkDuplicateReport(activeBranch.branchId, reportDate)
      .then((exists) => {
        if (active) setDuplicateExists(exists);
      })
      .finally(() => {
        if (active) setCheckingDuplicate(false);
      });
    return () => {
      active = false;
    };
  }, [activeBranch, reportDate]);

  const minAllowedDate = useMemo(() => {
    if (profile?.role === 'admin') return '2020-01-01';
    if (!settings.allowBackdatedReports) return todayIso;
    return shiftIsoDate(todayIso, -Math.max(0, settings.maxBackdateDays));
  }, [profile?.role, settings, todayIso]);

  const calc = useMemo(() => {
    return calculateFinancialsFromHalalas(
      parseMoneyToHalalas(cashInput),
      parseMoneyToHalalas(cardInput),
      parseMoneyToHalalas(expensesInput),
      parseMoneyToHalalas(depositInput),
    );
  }, [cashInput, cardInput, expensesInput, depositInput]);

  const validateNumericText = (val: string, label: string): number => {
    const trimmed = val.trim();
    if (!trimmed) {
      throw new Error(`حقل ${label} مطلوب. أدخل 0 إذا لم توجد قيمة.`);
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || Number.isNaN(parsed)) {
      throw new Error(`قيمة غير رقمية في حقل ${label}.`);
    }
    if (parsed < 0) {
      throw new Error(`لا يُسمح بالقيم السالبة في حقل ${label}.`);
    }
    return parsed;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || submitting) return;
    setFormError(null);

    if (!activeBranch) {
      setFormError('لم يتم تحديد فرع نشط لهذا الحساب. يرجى مراجعة مدير النظام.');
      return;
    }
    if (activeBranch.status !== 'active') {
      setFormError('هذا الفرع موقوف حالياً ولا يمكن إرسال تقارير جديدة له.');
      return;
    }
    if (duplicateExists) {
      setFormError('تم إرسال تقرير هذا الفرع لهذا اليوم مسبقاً.');
      return;
    }
    if (reportDate > todayIso) {
      setFormError('لا يمكن إرسال تقرير لتاريخ مستقبلي.');
      return;
    }
    if (reportDate < minAllowedDate) {
      setFormError(`التاريخ المختار أقدم من الحد المسموح به (${minAllowedDate}).`);
      return;
    }

    let cash: number;
    let card: number;
    let expenses: number;
    let deposit: number;

    try {
      cash = validateNumericText(cashInput, 'مبيعات الكاش');
      card = validateNumericText(cardInput, 'مبيعات الشبكة');
      expenses = validateNumericText(expensesInput, 'المصروفات');
      deposit = validateNumericText(depositInput, 'الإيداع');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'يرجى التحقق من القيم المدخلة.');
      return;
    }

    if (
      settings.requireNotesOnDepositDiff &&
      Math.abs(calc.depositDifferenceHalalas) > settings.depositDiffThresholdHalalas &&
      !notes.trim()
    ) {
      setFormError(
        `يوجد فرق إيداع يتجاوز ${formatSARFromHalalas(settings.depositDiffThresholdHalalas)}؛ يرجى توضيح السبب في خانة الملاحظات.`,
      );
      return;
    }

    setSubmitting(true);
    try {
      const saved = await submitDailyReport(
        {
          reportDate,
          branch: activeBranch,
          cash,
          card,
          expenses,
          deposit,
          notes,
        },
        profile,
      );
      setSubmittedReport(saved);
      setDuplicateExists(true);
      notify('success', 'تم إرسال تقرير المبيعات اليومي بنجاح', `رقم التقرير: ${saved.reportId}`);
    } catch (err) {
      const msg = parseArabicError(err);
      setFormError(msg);
      if (msg.includes('مسبقاً')) {
        setDuplicateExists(true);
      }
      notify('error', 'تعذر إرسال التقرير', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const resetForAnother = () => {
    setSubmittedReport(null);
    setCashInput('');
    setCardInput('');
    setExpensesInput('');
    setDepositInput('');
    setNotes('');
    setFormError(null);
  };

  if (loadingInit) {
    return (
      <div className="mx-auto max-w-4xl rounded-xl border border-[#E2E8E4] bg-white p-10 text-center text-sm text-[#64746C]">
        جاري تحميل نموذج التقرير اليومي...
      </div>
    );
  }

  // Confirmation Receipt Screen
  if (submittedReport) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-[#E2E8E4] bg-white p-6 sm:p-8">
        <div className="flex items-start gap-4 border-b border-[#E2E8E4] pb-6">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#198754]/10 text-[#198754]">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#123D2C]">تم استلام وحفظ التقرير اليومي بنجاح</h2>
            <p className="mt-1 text-xs text-[#64746C]">
              تم توثيق التقرير في قاعدة البيانات المركزية وسجل التدقيق المالي.
            </p>
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <div className="rounded-lg bg-[#F5F7F5] p-3.5">
            <dt className="text-xs text-[#64746C]">رقم التقرير المرجعي</dt>
            <dd className="mt-1 font-mono text-xs font-semibold text-[#1E2923]" dir="ltr">
              {submittedReport.reportId}
            </dd>
          </div>
          <div className="rounded-lg bg-[#F5F7F5] p-3.5">
            <dt className="text-xs text-[#64746C]">الفرع</dt>
            <dd className="mt-1 font-semibold text-[#1E2923]">{submittedReport.branchName}</dd>
          </div>
          <div className="rounded-lg bg-[#F5F7F5] p-3.5">
            <dt className="text-xs text-[#64746C]">تاريخ التقرير</dt>
            <dd className="mt-1 font-medium text-[#1E2923]">{formatArabicDate(submittedReport.reportDate)}</dd>
          </div>
          <div className="rounded-lg bg-[#F5F7F5] p-3.5">
            <dt className="text-xs text-[#64746C]">وقت الإرسال (الرياض)</dt>
            <dd className="mt-1 font-mono text-xs text-[#1E2923]">{formatRiyadhDateTime(submittedReport.submittedAt)}</dd>
          </div>
        </dl>

        <div className="mt-6 divide-y divide-[#E2E8E4] rounded-xl border border-[#E2E8E4]">
          {[
            { label: 'مبيعات الكاش', value: formatSARFromHalalas(submittedReport.cashHalalas) },
            { label: 'مبيعات الشبكة', value: formatSARFromHalalas(submittedReport.cardHalalas) },
            { label: 'إجمالي المبيعات', value: formatSARFromHalalas(submittedReport.totalSalesHalalas), strong: true },
            { label: 'المصروفات', value: formatSARFromHalalas(submittedReport.expensesHalalas) },
            { label: 'صافي المبيعات', value: formatSARFromHalalas(submittedReport.netSalesHalalas), strong: true, green: true },
            { label: 'الإيداع', value: formatSARFromHalalas(submittedReport.depositHalalas) },
            {
              label: 'فرق الإيداع',
              value: formatSARFromHalalas(submittedReport.depositDifferenceHalalas),
              warn: submittedReport.depositDifferenceHalalas !== 0,
            },
          ].map((row) => (
            <div key={row.label} className="flex items-center justify-between px-4 py-3 text-sm">
              <span className={row.strong ? 'font-bold text-[#1E2923]' : 'text-[#64746C]'}>{row.label}</span>
              <span
                dir="ltr"
                className={`font-mono tabular-nums ${
                  row.warn
                    ? 'font-bold text-[#DC3545]'
                    : row.green
                      ? 'font-bold text-[#198754]'
                      : row.strong
                        ? 'font-bold text-[#123D2C]'
                        : 'text-[#1E2923]'
                }`}
              >
                {row.value}
              </span>
            </div>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
          {profile?.role !== 'employee' && (
            <Link
              to={`/reports/${submittedReport.reportId}`}
              className="rounded-lg border border-[#E2E8E4] bg-white px-4 py-2.5 text-xs font-semibold text-[#1E2923] hover:bg-[#F5F7F5]"
            >
              عرض التقرير الكامل
            </Link>
          )}
          <button
            type="button"
            onClick={resetForAnother}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#123D2C] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1D5B40]"
          >
            <FilePlus2 className="h-4 w-4" />
            <span>إدخال تقرير آخر</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {!activeBranch && (
        <div className="flex items-start gap-3 rounded-xl border border-[#DC3545]/30 bg-white p-5 text-sm text-[#A61E2B]">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-bold">لا يوجد فرع نشط مرتبط بهذا الحساب</p>
            <p className="mt-1 text-xs leading-relaxed">
              {profile?.role === 'admin'
                ? 'يرجى إضافة فرع واحد على الأقل من صفحة إدارة الفروع قبل إرسال التقارير اليومية.'
                : 'يرجى التواصل مع مدير النظام لتعيين الفرع المخصص لحسابك.'}
            </p>
            {profile?.role === 'admin' && (
              <Link
                to="/branches"
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#123D2C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D5B40]"
              >
                <Building2 className="h-3.5 w-3.5" />
                <span>الذهاب إلى إدارة الفروع</span>
              </Link>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Form Column */}
        <form
          onSubmit={handleSubmit}
          className="space-y-6 rounded-xl border border-[#E2E8E4] bg-white p-5 sm:p-7 lg:col-span-7"
        >
          <div className="border-b border-[#E2E8E4] pb-4">
            <h2 className="text-base font-bold text-[#1E2923]">بيانات المبيعات اليومية للفرع</h2>
            <p className="mt-1 text-xs text-[#64746C]">
              أدخل المبالغ بالريال السعودي بدقة. يتم احتساب الإجماليات والتحقق منها تلقائياً عبر الخادم.
            </p>
          </div>

          {duplicateExists && (
            <div className="flex items-start gap-3 rounded-lg border border-[#D69E2E]/45 bg-[#D69E2E]/10 p-4 text-xs font-medium text-[#8C5A0B]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-bold">تم إرسال تقرير هذا الفرع لهذا اليوم مسبقاً.</p>
                <p className="mt-1 font-normal">
                  يسمح النظام بتقرير واحد فقط لكل فرع في اليوم الواحد. لإجراء أي تصحيح، يرجى طلب تعديل عبر إدارة
                  التقارير.
                </p>
              </div>
            </div>
          )}

          {formError && !duplicateExists && (
            <div className="flex items-start gap-2.5 rounded-lg border border-[#DC3545]/30 bg-[#DC3545]/5 p-3.5 text-xs text-[#A61E2B]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Branch & Date */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="rep-branch" className="mb-1.5 block text-xs font-semibold text-[#1E2923]">
                الفرع
              </label>
              {profile?.role === 'admin' ? (
                <select
                  id="rep-branch"
                  value={selectedBranchId}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8E4] bg-white px-3.5 py-2.5 text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
                >
                  {branches.map((b) => (
                    <option key={b.branchId} value={b.branchId}>
                      {b.branchName} ({b.branchCode})
                    </option>
                  ))}
                </select>
              ) : (
                <div className="flex items-center gap-2 rounded-lg border border-[#E2E8E4] bg-[#F5F7F5] px-3.5 py-2.5 text-sm font-semibold text-[#123D2C]">
                  <Building2 className="h-4 w-4 shrink-0 text-[#64746C]" />
                  <span>{activeBranch?.branchName || profile?.branchName || 'غير محدد'}</span>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="rep-date" className="mb-1.5 block text-xs font-semibold text-[#1E2923]">
                تاريخ التقرير (توقيت الرياض)
              </label>
              <div className="relative">
                <Calendar className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64746C]" />
                <input
                  id="rep-date"
                  type="date"
                  value={reportDate}
                  min={minAllowedDate}
                  max={todayIso}
                  disabled={profile?.role === 'employee' && !settings.allowBackdatedReports}
                  onChange={(e) => setReportDate(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8E4] bg-white py-2.5 pl-3 pr-10 font-mono text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none disabled:bg-[#F5F7F5]"
                />
              </div>
            </div>
          </div>

          {/* 4 Core Financial Inputs */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[
              {
                id: 'inp-cash',
                label: 'مبيعات الكاش (ر.س)',
                value: cashInput,
                setter: setCashInput,
                placeholder: '0.00',
              },
              {
                id: 'inp-card',
                label: 'مبيعات الشبكة (ر.س)',
                value: cardInput,
                setter: setCardInput,
                placeholder: '0.00',
              },
              {
                id: 'inp-expenses',
                label: 'المصروفات (ر.س)',
                value: expensesInput,
                setter: setExpensesInput,
                placeholder: '0.00',
              },
              {
                id: 'inp-deposit',
                label: 'الإيداع البنكي (ر.س)',
                value: depositInput,
                setter: setDepositInput,
                placeholder: '0.00',
              },
            ].map((field) => (
              <div key={field.id}>
                <label htmlFor={field.id} className="mb-1.5 block text-xs font-semibold text-[#1E2923]">
                  {field.label}
                </label>
                <div className="relative">
                  <input
                    id={field.id}
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    dir="ltr"
                    required
                    value={field.value}
                    onChange={(e) => field.setter(e.target.value)}
                    placeholder={field.placeholder}
                    className="w-full rounded-lg border border-[#E2E8E4] bg-white py-2.5 pl-14 pr-3.5 text-left font-mono text-base font-medium text-[#1E2923] tabular-nums transition-colors placeholder:text-[#9AA59F] focus:border-[#123D2C] focus:outline-none"
                  />
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-[#64746C]">
                    SAR
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Notes */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="rep-notes" className="text-xs font-semibold text-[#1E2923]">
                ملاحظات التقرير
                {settings.requireNotesOnDepositDiff &&
                  Math.abs(calc.depositDifferenceHalalas) > settings.depositDiffThresholdHalalas && (
                    <span className="mr-1.5 text-[#DC3545]">(إلزامي لوجود فرق إيداع)</span>
                  )}
              </label>
              <span className="font-mono text-[11px] text-[#64746C]">{notes.length} / 1000</span>
            </div>
            <textarea
              id="rep-notes"
              rows={3}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="أي ملاحظات تشغيلية أو توضيح للمصروفات أو فروقات الإيداع..."
              className="w-full rounded-lg border border-[#E2E8E4] bg-white p-3.5 text-sm text-[#1E2923] placeholder:text-[#9AA59F] focus:border-[#123D2C] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between border-t border-[#E2E8E4] pt-4">
            <span className="text-xs text-[#64746C]">
              الموظف المسؤول: <strong className="text-[#1E2923]">{profile?.fullName}</strong>
            </span>
            <button
              type="submit"
              disabled={submitting || duplicateExists || checkingDuplicate || !activeBranch}
              className="inline-flex items-center gap-2 rounded-lg bg-[#123D2C] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1D5B40] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              <span>{submitting ? 'جاري التحقق والحفظ...' : 'إرسال التقرير اليومي'}</span>
            </button>
          </div>
        </form>

        {/* Live Automatic Calculation Summary Column */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-xl border border-[#E2E8E4] bg-[#123D2C] p-6 text-white">
            <p className="text-xs font-medium text-[#C5A45A]">الملخص المالي التلقائي (مباشر)</p>
            <h3 className="mt-1 text-base font-bold text-white">
              {activeBranch?.branchName || 'اختر الفرع'} · {reportDate}
            </h3>

            <div className="mt-6 space-y-4 border-t border-white/12 pt-5">
              <div className="flex items-baseline justify-between">
                <div>
                  <p className="text-xs text-[#CFE0D8]">إجمالي المبيعات</p>
                  <p className="text-[11px] text-[#9EB8AC]">الكاش + الشبكة</p>
                </div>
                <p className="font-mono text-xl font-bold text-white tabular-nums" dir="ltr">
                  {formatSARFromHalalas(calc.totalSalesHalalas)}
                </p>
              </div>

              <div className="flex items-baseline justify-between border-t border-white/10 pt-4">
                <div>
                  <p className="text-xs text-[#CFE0D8]">صافي المبيعات</p>
                  <p className="text-[11px] text-[#9EB8AC]">إجمالي المبيعات − المصروفات</p>
                </div>
                <p className="font-mono text-xl font-bold text-[#C5A45A] tabular-nums" dir="ltr">
                  {formatSARFromHalalas(calc.netSalesHalalas)}
                </p>
              </div>

              <div className="flex items-baseline justify-between border-t border-white/10 pt-4">
                <div>
                  <p className="text-xs text-[#CFE0D8]">فرق الإيداع</p>
                  <p className="text-[11px] text-[#9EB8AC]">مبيعات الكاش − الإيداع</p>
                </div>
                <p
                  className={`font-mono text-xl font-bold tabular-nums ${
                    calc.depositDifferenceHalalas === 0 ? 'text-[#86EFAC]' : 'text-[#FCA5A5]'
                  }`}
                  dir="ltr"
                >
                  {formatSARFromHalalas(calc.depositDifferenceHalalas)}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E8E4] bg-white p-5">
            <div className="flex items-start gap-2.5">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#123D2C]" />
              <div className="space-y-2 text-xs leading-relaxed text-[#64746C]">
                <p className="font-semibold text-[#1E2923]">ضوابط الإرسال المالي في ERIZQ</p>
                <p>يُحفظ كل مبلغ بالهللة كعدد صحيح لمنع أي أخطاء تقريب عشرية، ويُعاد التحقق من المعادلات على الخادم قبل الاعتماد.</p>
                <p>بعد الإرسال، لا يمكن للموظف تعديل التقرير مباشرة؛ يتطلب أي تعديل اعتماد مدير النظام مع الاحتفاظ بالقيم الأصلية في سجل التدقيق.</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
