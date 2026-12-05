import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { fetchBranchesForUser } from '../services/branchService';
import { parseArabicError } from '../services/firestoreError';
import {
  checkDuplicateReport,
  fetchBranchReportsForCarryover,
  submitDailyReport,
} from '../services/reportService';
import { DEFAULT_SYSTEM_SETTINGS, fetchSystemSettings } from '../services/settingsService';
import { Branch, DailyReport, SystemSettings } from '../types/erizq';
import {
  calculateFinancialsFromHalalas,
  computeCashDepositBreakdown,
  formatArabicDate,
  formatRiyadhDateTime,
  formatSARFromHalalas,
  getCarryoverBeforeDate,
  getCurrencyUnit,
  getRiyadhTodayIso,
  parseMoneyToHalalas,
  shiftIsoDate,
} from '../utils/finance';

export function SubmitReport() {
  const { profile, assignedBranch } = useAuth();
  const { lang, bi } = useLanguage();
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

  const [branchHistory, setBranchHistory] = useState<DailyReport[]>([]);
  const [loadingCarryover, setLoadingCarryover] = useState(false);

  const [duplicateExists, setDuplicateExists] = useState(false);
  const [checkingDuplicate, setCheckingDuplicate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedReport, setSubmittedReport] = useState<DailyReport | null>(null);
  const [submittedCarrySnapshot, setSubmittedCarrySnapshot] = useState<{
    previousCashBalanceHalalas: number;
    requiredDepositHalalas: number;
    carriedOverBalanceHalalas: number;
  } | null>(null);

  const formRef = useRef<HTMLFormElement>(null);
  const cashInputRef = useRef<HTMLInputElement>(null);
  const cardInputRef = useRef<HTMLInputElement>(null);
  const expensesInputRef = useRef<HTMLInputElement>(null);
  const depositInputRef = useRef<HTMLInputElement>(null);
  const notesInputRef = useRef<HTMLTextAreaElement>(null);

  const currencyUnit = getCurrencyUnit(lang);

  const focusNextOnEnter = (
    e: React.KeyboardEvent,
    nextRef: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>,
  ) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    const target = nextRef.current;
    if (target) {
      target.focus();
      if (target instanceof HTMLInputElement && target.value) {
        target.select();
      }
    }
  };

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
        if (active) {
          notify('error', bi('تعذر تحميل بيانات الفروع', 'Failed to load branches'), parseArabicError(err));
        }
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

  // Load branch history to compute exact carried-over cash from previous days
  useEffect(() => {
    if (!activeBranch?.branchId) {
      setBranchHistory([]);
      return;
    }
    let active = true;
    setLoadingCarryover(true);
    fetchBranchReportsForCarryover(activeBranch.branchId)
      .then((list) => {
        if (active) setBranchHistory(list);
      })
      .finally(() => {
        if (active) setLoadingCarryover(false);
      });
    return () => {
      active = false;
    };
  }, [activeBranch?.branchId]);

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

  const carryoverInfo = useMemo(
    () => getCarryoverBeforeDate(branchHistory, reportDate),
    [branchHistory, reportDate],
  );

  const depositCalc = useMemo(
    () =>
      computeCashDepositBreakdown(
        carryoverInfo.previousCashBalanceHalalas,
        calc.cashHalalas,
        calc.expensesHalalas,
        calc.depositHalalas,
      ),
    [carryoverInfo.previousCashBalanceHalalas, calc.cashHalalas, calc.expensesHalalas, calc.depositHalalas],
  );

  const validateNumericText = (val: string, label: string, allowEmptyAsZero = false): number => {
    const trimmed = val.trim();
    if (!trimmed) {
      if (allowEmptyAsZero) return 0;
      throw new Error(
        bi(`حقل ${label} مطلوب. أدخل 0 إذا لم توجد قيمة.`, `${label} is required. Enter 0 if none.`),
      );
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || Number.isNaN(parsed)) {
      throw new Error(bi(`قيمة غير رقمية في حقل ${label}.`, `Invalid numeric value in ${label}.`));
    }
    if (parsed < 0) {
      throw new Error(
        bi(`لا يُسمح بالقيم السالبة في حقل ${label}.`, `Negative values are not allowed in ${label}.`),
      );
    }
    return parsed;
  };

  const handleFillRequiredDeposit = () => {
    if (depositCalc.requiredDepositHalalas <= 0) {
      setDepositInput('0');
      return;
    }
    setDepositInput((depositCalc.requiredDepositHalalas / 100).toFixed(2));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || submitting) return;
    setFormError(null);

    if (!activeBranch) {
      setFormError(
        bi(
          'لم يتم تحديد فرع نشط لهذا الحساب. يرجى مراجعة مدير النظام.',
          'No active branch is linked to this account. Please contact the system administrator.',
        ),
      );
      return;
    }
    if (activeBranch.status !== 'active') {
      setFormError(
        bi(
          'هذا الفرع موقوف حالياً ولا يمكن إرسال تقارير جديدة له.',
          'This branch is currently inactive and cannot submit new reports.',
        ),
      );
      return;
    }
    if (duplicateExists) {
      setFormError(
        bi(
          'تم إرسال تقرير هذا الفرع لهذا اليوم مسبقاً.',
          'A report for this branch on this date has already been submitted.',
        ),
      );
      return;
    }
    if (reportDate > todayIso) {
      setFormError(bi('لا يمكن إرسال تقرير لتاريخ مستقبلي.', 'Cannot submit a report for a future date.'));
      return;
    }
    if (reportDate < minAllowedDate) {
      setFormError(
        bi(
          `التاريخ المختار أقدم من الحد المسموح به (${minAllowedDate}).`,
          `Selected date is older than the allowed limit (${minAllowedDate}).`,
        ),
      );
      return;
    }

    let cash: number;
    let card: number;
    let expenses: number;
    let deposit: number;

    try {
      cash = validateNumericText(cashInput, bi('مبيعات الكاش', 'Cash Sales'));
      card = validateNumericText(cardInput, bi('مبيعات الشبكة', 'Card Sales'));
      expenses = validateNumericText(expensesInput, bi('المصروفات', 'Expenses'), true);
      deposit = validateNumericText(depositInput, bi('مبلغ الإيداع', 'Deposit Amount'), true);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : bi('يرجى التحقق من القيم المدخلة.', 'Please check the entered values.'),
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
      setSubmittedCarrySnapshot(depositCalc);
      setBranchHistory((prev) =>
        [...prev.filter((r) => r.reportId !== saved.reportId), saved].sort((a, b) =>
          a.reportDate.localeCompare(b.reportDate),
        ),
      );
      setSubmittedReport(saved);
      setDuplicateExists(true);
      notify(
        'success',
        bi('تم إرسال تقرير المبيعات اليومي بنجاح', 'Daily sales report submitted successfully'),
        bi(`رقم التقرير: ${saved.reportId}`, `Report ID: ${saved.reportId}`),
      );
    } catch (err) {
      const msg = parseArabicError(err);
      setFormError(msg);
      if (msg.includes('مسبقاً')) {
        setDuplicateExists(true);
      }
      notify('error', bi('تعذر إرسال التقرير', 'Failed to submit report'), msg);
    } finally {
      setSubmitting(false);
    }
  };

  const resetForAnother = () => {
    setSubmittedReport(null);
    setSubmittedCarrySnapshot(null);
    setCashInput('');
    setCardInput('');
    setExpensesInput('');
    setDepositInput('');
    setNotes('');
    setFormError(null);
  };

  if (loadingInit) {
    return (
      <div className="mx-auto max-w-4xl rounded-xl border border-[#E6E3DC] bg-white p-10 text-center text-sm text-[#6E6A63]">
        {bi('جاري تحميل نموذج التقرير اليومي...', 'Loading daily report form...')}
      </div>
    );
  }

  // Confirmation Receipt Screen
  if (submittedReport) {
    const receiptCarry =
      submittedCarrySnapshot ||
      computeCashDepositBreakdown(
        0,
        submittedReport.cashHalalas,
        submittedReport.expensesHalalas,
        submittedReport.depositHalalas,
      );

    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-[#E6E3DC] bg-white p-6 sm:p-8">
        <div className="flex items-start gap-4 border-b border-[#E6E3DC] pb-6">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#15803D]/10 text-[#15803D]">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#111111]">
              {bi('تم استلام وحفظ التقرير اليومي بنجاح', 'Daily Report Received & Saved')}
            </h2>
            <p className="mt-1 text-xs text-[#6E6A63]">
              {bi(
                'تم توثيق التقرير في قاعدة البيانات المركزية وسجل التدقيق المالي.',
                'The report has been recorded in the central database and financial audit log.',
              )}
            </p>
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <div className="rounded-lg bg-[#F6F5F2] p-3.5">
            <dt className="text-xs text-[#6E6A63]">{bi('رقم التقرير المرجعي', 'Reference Report ID')}</dt>
            <dd className="mt-1 font-mono text-xs font-semibold text-[#161513]" dir="ltr">
              {submittedReport.reportId}
            </dd>
          </div>
          <div className="rounded-lg bg-[#F6F5F2] p-3.5">
            <dt className="text-xs text-[#6E6A63]">{bi('الفرع', 'Branch')}</dt>
            <dd className="mt-1 font-semibold text-[#161513]">{submittedReport.branchName}</dd>
          </div>
          <div className="rounded-lg bg-[#F6F5F2] p-3.5">
            <dt className="text-xs text-[#6E6A63]">{bi('تاريخ التقرير', 'Report Date')}</dt>
            <dd className="mt-1 font-medium text-[#161513]">
              {formatArabicDate(submittedReport.reportDate, lang)}
            </dd>
          </div>
          <div className="rounded-lg bg-[#F6F5F2] p-3.5">
            <dt className="text-xs text-[#6E6A63]">{bi('وقت الإرسال', 'Submitted At')}</dt>
            <dd className="mt-1 font-mono text-xs text-[#161513]">
              {formatRiyadhDateTime(submittedReport.submittedAt, lang)}
            </dd>
          </div>
        </dl>

        <div className="mt-6 divide-y divide-[#E6E3DC] rounded-xl border border-[#E6E3DC]">
          {[
            { label: bi('مبيعات الكاش', 'Cash Sales'), value: formatSARFromHalalas(submittedReport.cashHalalas, true, lang) },
            { label: bi('مبيعات الشبكة', 'Card Sales'), value: formatSARFromHalalas(submittedReport.cardHalalas, true, lang) },
            {
              label: bi('إجمالي المبيعات', 'Total Sales'),
              value: formatSARFromHalalas(submittedReport.totalSalesHalalas, true, lang),
              strong: true,
            },
            { label: bi('المصروفات', 'Expenses'), value: formatSARFromHalalas(submittedReport.expensesHalalas, true, lang) },
            {
              label: bi('صافي المبيعات', 'Net Sales'),
              value: formatSARFromHalalas(submittedReport.netSalesHalalas, true, lang),
              strong: true,
              green: true,
            },
            {
              label: bi('كاش اليوم السابق (مرحّل)', 'Previous Day Cash (Carryover)'),
              value: formatSARFromHalalas(receiptCarry.previousCashBalanceHalalas, true, lang),
            },
            {
              label: bi('الإيداع المطلوب (السابق + الكاش − المصروف)', 'Expected Deposit (Prev + Cash − Exp)'),
              value: formatSARFromHalalas(receiptCarry.requiredDepositHalalas, true, lang),
              strong: true,
            },
            { label: bi('الإيداع الفعلي', 'Actual Deposit'), value: formatSARFromHalalas(submittedReport.depositHalalas, true, lang) },
            {
              label: bi('الرصيد المرحّل لليوم التالي', 'Carryover to Next Day'),
              value: formatSARFromHalalas(receiptCarry.carriedOverBalanceHalalas, true, lang),
              amber: receiptCarry.carriedOverBalanceHalalas > 0,
              warn: receiptCarry.carriedOverBalanceHalalas < 0,
              green: receiptCarry.carriedOverBalanceHalalas === 0,
              strong: true,
            },
          ].map((row) => (
            <div key={row.label} className="flex items-center justify-between px-4 py-3 text-sm">
              <span className={row.strong ? 'font-bold text-[#161513]' : 'text-[#6E6A63]'}>{row.label}</span>
              <span
                dir="ltr"
                className={`font-mono tabular-nums ${
                  row.warn
                    ? 'font-bold text-[#B91C1C]'
                    : row.amber
                      ? 'font-bold text-[#8F7748]'
                      : row.green
                        ? 'font-bold text-[#15803D]'
                        : row.strong
                          ? 'font-bold text-[#111111]'
                          : 'text-[#161513]'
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
              className="rounded-lg border border-[#E6E3DC] bg-white px-4 py-2.5 text-xs font-semibold text-[#161513] hover:bg-[#F6F5F2]"
            >
              {bi('عرض التقرير الكامل', 'View Full Report')}
            </Link>
          )}
          <button
            type="button"
            onClick={resetForAnother}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#262421]"
          >
            <FilePlus2 className="h-4 w-4" />
            <span>{bi('إدخال تقرير آخر', 'Submit Another Report')}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {!activeBranch && (
        <div className="flex items-start gap-3 rounded-xl border border-[#B91C1C]/30 bg-white p-5 text-sm text-[#A61E2B]">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-bold">
              {bi('لا يوجد فرع نشط مرتبط بهذا الحساب', 'No Active Branch Linked to This Account')}
            </p>
            <p className="mt-1 text-xs leading-relaxed">
              {profile?.role === 'admin'
                ? bi(
                    'يرجى إضافة فرع واحد على الأقل من صفحة إدارة الفروع قبل إرسال التقارير اليومية.',
                    'Please add at least one active branch in Branch Management before submitting daily reports.',
                  )
                : bi(
                    'يرجى التواصل مع مدير النظام لتعيين الفرع المخصص لحسابك.',
                    'Please contact the system administrator to assign your branch.',
                  )}
            </p>
            {profile?.role === 'admin' && (
              <Link
                to="/branches"
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#262421]"
              >
                <Building2 className="h-3.5 w-3.5" />
                <span>{bi('الذهاب إلى إدارة الفروع', 'Go to Branch Management')}</span>
              </Link>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Form Column */}
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          className="space-y-6 rounded-xl border border-[#E6E3DC] bg-white p-5 sm:p-7 lg:col-span-7"
        >
          <div className="border-b border-[#E6E3DC] pb-4">
            <h2 className="text-base font-bold text-[#161513]">
              {bi('بيانات المبيعات اليومية للفرع', 'Daily Branch Sales Entry')}
            </h2>
            <p className="mt-1 text-xs text-[#6E6A63]">
              {bi(
                'أدخل المبيعات والمصروفات بالريال السعودي، ويمكنك إدخال أي مبلغ إيداع فعلي (أو 0) بحرية تامة دون اشتراط رقم محدد.',
                'Enter sales and expenses in Saudi Riyals (SAR). You may enter any actual deposit amount (or 0) freely without restrictions.',
              )}
            </p>
          </div>

          {duplicateExists && (
            <div className="flex items-start gap-3 rounded-lg border border-[#D69E2E]/45 bg-[#D69E2E]/10 p-4 text-xs font-medium text-[#8C5A0B]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-bold">
                  {bi('تم إرسال تقرير هذا الفرع لهذا اليوم مسبقاً.', 'A report for this branch on this date already exists.')}
                </p>
                <p className="mt-1 font-normal">
                  {bi(
                    'يسمح النظام بتقرير واحد فقط لكل فرع في اليوم الواحد. لإجراء أي تصحيح، يرجى تعديل التقرير من سجل التقارير.',
                    'Only one report per branch per day is allowed. To make corrections, edit the existing report from Daily Reports.',
                  )}
                </p>
              </div>
            </div>
          )}

          {formError && !duplicateExists && (
            <div className="flex items-start gap-2.5 rounded-lg border border-[#B91C1C]/30 bg-[#B91C1C]/5 p-3.5 text-xs text-[#A61E2B]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Branch & Date */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="rep-branch" className="mb-1.5 block text-xs font-semibold text-[#161513]">
                {bi('الفرع', 'Branch')}
              </label>
              {profile?.role === 'admin' ? (
                <select
                  id="rep-branch"
                  value={selectedBranchId}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  className="w-full rounded-lg border border-[#E6E3DC] bg-white px-3.5 py-2.5 text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
                >
                  {branches.map((b) => (
                    <option key={b.branchId} value={b.branchId}>
                      {b.branchName} ({b.branchCode})
                    </option>
                  ))}
                </select>
              ) : (
                <div className="flex items-center gap-2 rounded-lg border border-[#E6E3DC] bg-[#F6F5F2] px-3.5 py-2.5 text-sm font-semibold text-[#111111]">
                  <Building2 className="h-4 w-4 shrink-0 text-[#6E6A63]" />
                  <span>{activeBranch?.branchName || profile?.branchName || bi('غير محدد', 'Unassigned')}</span>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="rep-date" className="mb-1.5 block text-xs font-semibold text-[#161513]">
                {bi('تاريخ التقرير', 'Report Date')}
              </label>
              <div className="relative">
                <Calendar className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
                <input
                  id="rep-date"
                  type="date"
                  value={reportDate}
                  min={minAllowedDate}
                  max={todayIso}
                  disabled={profile?.role === 'employee' && !settings.allowBackdatedReports}
                  onChange={(e) => setReportDate(e.target.value)}
                  onKeyDown={(e) => focusNextOnEnter(e, cashInputRef)}
                  className="w-full rounded-lg border border-[#E6E3DC] bg-white py-2.5 pe-3 ps-10 font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none disabled:bg-[#F6F5F2]"
                />
              </div>
            </div>
          </div>

          {/* Automatic Previous Day Cash Carry-Over Strip */}
          {activeBranch && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C6B697]/50 bg-[#FAF7F0] px-4 py-3 text-xs">
              <div>
                <p className="font-semibold text-[#161513]">
                  {bi('كاش اليوم السابق (الرصيد المرحّل تلقائياً)', 'Previous Day Cash (Auto Carryover)')}
                </p>
                <p className="mt-0.5 text-[11px] text-[#6E6A63]">
                  {loadingCarryover
                    ? bi('جاري احتساب الرصيد المرحّل من السجلات السابقة...', 'Calculating carryover from previous records...')
                    : carryoverInfo.previousReportDate
                      ? bi(
                          `مرحّل من آخر تقرير سابق بتاريخ ${carryoverInfo.previousReportDate}`,
                          `Carried over from last report on ${carryoverInfo.previousReportDate}`,
                        )
                      : bi('لا يوجد رصيد مرحّل من أيام سابقة', 'No carried-over cash from previous days')}
                </p>
              </div>
              <span
                dir="ltr"
                className={`font-mono text-base font-bold tabular-nums ${
                  carryoverInfo.previousCashBalanceHalalas > 0
                    ? 'text-[#8F7748]'
                    : carryoverInfo.previousCashBalanceHalalas < 0
                      ? 'text-[#B91C1C]'
                      : 'text-[#161513]'
                }`}
              >
                {loadingCarryover ? '...' : formatSARFromHalalas(carryoverInfo.previousCashBalanceHalalas, true, lang)}
              </span>
            </div>
          )}

          {/* 4 Core Financial Inputs */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[
              {
                id: 'inp-cash',
                label: bi(`مبيعات الكاش (${currencyUnit})`, `Cash Sales (${currencyUnit})`),
                value: cashInput,
                setter: setCashInput,
                placeholder: '0.00',
                isDeposit: false,
                optional: false,
                inputRef: cashInputRef,
                nextRef: cardInputRef,
              },
              {
                id: 'inp-card',
                label: bi(`مبيعات الشبكة (${currencyUnit})`, `Card / POS Sales (${currencyUnit})`),
                value: cardInput,
                setter: setCardInput,
                placeholder: '0.00',
                isDeposit: false,
                optional: false,
                inputRef: cardInputRef,
                nextRef: expensesInputRef,
              },
              {
                id: 'inp-expenses',
                label: bi(`المصروفات (${currencyUnit})`, `Expenses (${currencyUnit})`),
                value: expensesInput,
                setter: setExpensesInput,
                placeholder: '0.00',
                isDeposit: false,
                optional: true,
                inputRef: expensesInputRef,
                nextRef: depositInputRef,
              },
              {
                id: 'inp-deposit',
                label: bi(`مبلغ الإيداع (${currencyUnit})`, `Deposit Amount (${currencyUnit})`),
                value: depositInput,
                setter: setDepositInput,
                placeholder: bi('أي مبلغ أو 0.00', 'Any amount or 0.00'),
                isDeposit: true,
                optional: true,
                inputRef: depositInputRef,
                nextRef: notesInputRef,
              },
            ].map((field) => (
              <div key={field.id}>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label htmlFor={field.id} className="block text-xs font-semibold text-[#161513]">
                    {field.label}
                  </label>
                  {field.isDeposit && depositCalc.requiredDepositHalalas > 0 && (
                    <button
                      type="button"
                      onClick={handleFillRequiredDeposit}
                      className="text-[11px] font-semibold text-[#8F7748] hover:underline"
                    >
                      {bi(
                        `تعبئة سريعة (${formatSARFromHalalas(depositCalc.requiredDepositHalalas, false, lang)})`,
                        `Quick Fill (${formatSARFromHalalas(depositCalc.requiredDepositHalalas, false, lang)})`,
                      )}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    ref={field.inputRef}
                    id={field.id}
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    dir="ltr"
                    required={!field.optional}
                    value={field.value}
                    onChange={(e) => field.setter(e.target.value)}
                    onKeyDown={(e) => focusNextOnEnter(e, field.nextRef)}
                    placeholder={field.placeholder}
                    className="min-h-[48px] w-full rounded-xl border border-[#E6E3DC] bg-white py-3 pl-14 pr-3.5 text-left font-mono text-base font-medium text-[#161513] tabular-nums transition-colors placeholder:text-[#A8A298] focus:border-[#111111] focus:outline-none"
                  />
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-[#6E6A63]">
                    SAR
                  </span>
                </div>
                {field.isDeposit && (
                  <p className="mt-1 text-[11px] text-[#6E6A63]">
                    {bi('يمكنك إدخال أي مبلغ تم إيداعه (أو تركه فارغاً / ', 'You may enter any deposited amount (or leave empty / ')}
                    <span className="font-mono font-semibold text-[#161513]">0</span>
                    {bi(') دون التقيد بمبلغ اليوم أو الأيام السابقة.', ') without matching today or prior cash balances.')}
                  </p>
                )}
              </div>
            ))}
          </div>

          {/* Notes */}
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor="rep-notes" className="text-xs font-semibold text-[#161513]">
                {bi('ملاحظات التقرير (اختياري)', 'Report Notes (Optional)')}
              </label>
              <span className="text-[11px] text-[#6E6A63]">
                {bi('Enter للإرسال · Shift+Enter لسطر جديد', 'Enter to submit · Shift+Enter for new line')} ·{' '}
                <span className="font-mono">{notes.length} / 1000</span>
              </span>
            </div>
            <textarea
              ref={notesInputRef}
              id="rep-notes"
              rows={3}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (!submitting && !duplicateExists && !checkingDuplicate && activeBranch) {
                    formRef.current?.requestSubmit();
                  }
                }
              }}
              placeholder={bi(
                'أي ملاحظات تشغيلية أو توضيح للمصروفات أو الإيداع (اختياري)...',
                'Any operational notes or details for expenses or deposit (optional)...',
              )}
              className="w-full rounded-xl border border-[#E6E3DC] bg-white p-3.5 text-sm text-[#161513] placeholder:text-[#A8A298] focus:border-[#111111] focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-3 border-t border-[#E6E3DC] pt-4 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs text-[#6E6A63]">
              {bi('الحساب المرسِل:', 'Submitting Account:')}{' '}
              <strong className="text-[#161513]">{profile?.fullName}</strong>
            </span>
            <button
              type="submit"
              disabled={submitting || duplicateExists || checkingDuplicate || !activeBranch}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#111111] px-6 py-3 text-sm font-semibold text-[#EAE6DF] transition-colors hover:bg-[#262421] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              <Send className="h-4 w-4 text-[#C6B697]" />
              <span>
                {submitting
                  ? bi('جاري التحقق والحفظ...', 'Validating & Saving...')
                  : bi('إرسال التقرير اليومي', 'Submit Daily Report')}
              </span>
            </button>
          </div>
        </form>

        {/* Live Automatic Calculation Summary Column */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-[#262421] bg-[#111111] p-5 text-[#EAE6DF] sm:p-6">
            <p className="text-xs font-medium text-[#C6B697]">
              {bi('الملخص المالي التلقائي (مباشر)', 'Live Financial Summary')}
            </p>
            <h3 className="mt-1 text-base font-bold text-[#EAE6DF]">
              {activeBranch?.branchName || bi('اختر الفرع', 'Select Branch')} · {reportDate}
            </h3>

            <div className="mt-5 space-y-4 border-t border-white/12 pt-5">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <p className="text-xs text-[#DDD7CD]">{bi('إجمالي المبيعات', 'Total Sales')}</p>
                  <p className="text-[11px] text-[#9E988E]">{bi('الكاش + الشبكة', 'Cash + Card')}</p>
                </div>
                <p className="font-mono text-lg font-bold text-[#EAE6DF] tabular-nums sm:text-xl" dir="ltr">
                  {formatSARFromHalalas(calc.totalSalesHalalas, true, lang)}
                </p>
              </div>

              <div className="flex items-baseline justify-between gap-2 border-t border-white/10 pt-4">
                <div>
                  <p className="text-xs text-[#DDD7CD]">{bi('صافي المبيعات', 'Net Sales')}</p>
                  <p className="text-[11px] text-[#9E988E]">
                    {bi('إجمالي المبيعات − المصروفات', 'Total Sales − Expenses')}
                  </p>
                </div>
                <p className="font-mono text-lg font-bold text-[#C6B697] tabular-nums sm:text-xl" dir="ltr">
                  {formatSARFromHalalas(calc.netSalesHalalas, true, lang)}
                </p>
              </div>

              <div className="flex items-baseline justify-between gap-2 border-t border-white/10 pt-4">
                <div>
                  <p className="text-xs text-[#DDD7CD]">
                    {bi('كاش اليوم السابق (مرحّل)', 'Previous Day Cash (Carryover)')}
                  </p>
                  <p className="text-[11px] text-[#9E988E]">
                    {bi('الرصيد المتبقي من التقارير السابقة', 'Remaining balance from prior reports')}
                  </p>
                </div>
                <p className="font-mono text-base font-semibold text-[#EAE6DF] tabular-nums" dir="ltr">
                  {formatSARFromHalalas(depositCalc.previousCashBalanceHalalas, true, lang)}
                </p>
              </div>

              <div className="flex items-baseline justify-between gap-2 border-t border-white/10 pt-4">
                <div>
                  <p className="text-xs text-[#DDD7CD]">
                    {bi('إجمالي النقد المتاح (للمرجع)', 'Total Available Cash (Reference)')}
                  </p>
                  <p className="text-[11px] text-[#9E988E]">
                    {bi('كاش السابق + الكاش اليومي − المصروفات', 'Prior Cash + Today Cash − Expenses')}
                  </p>
                </div>
                <p className="font-mono text-lg font-bold text-[#EAE6DF] tabular-nums sm:text-xl" dir="ltr">
                  {formatSARFromHalalas(depositCalc.requiredDepositHalalas, true, lang)}
                </p>
              </div>

              <div className="flex items-baseline justify-between gap-2 border-t border-white/10 pt-4">
                <div>
                  <p className="text-xs text-[#DDD7CD]">{bi('الإيداع المُدخل اليوم', 'Deposit Entered Today')}</p>
                  <p className="text-[11px] text-[#9E988E]">
                    {bi('يُقبل أي مبلغ إيداع بحرية دون قيود', 'Any deposit amount is accepted freely')}
                  </p>
                </div>
                <p className="font-mono text-base font-semibold text-[#EAE6DF] tabular-nums" dir="ltr">
                  {formatSARFromHalalas(calc.depositHalalas, true, lang)}
                </p>
              </div>

              <div className="flex items-baseline justify-between gap-2 border-t border-white/10 pt-4">
                <div>
                  <p className="text-xs text-[#DDD7CD]">
                    {bi('الرصيد النقدي المرحّل للتالي', 'Cash Carryover to Next Day')}
                  </p>
                  <p className="text-[11px] text-[#9E988E]">
                    {depositCalc.carriedOverBalanceHalalas === 0
                      ? bi('الرصيد النقدي مطابق تماماً', 'Cash balance fully matched')
                      : depositCalc.carriedOverBalanceHalalas > 0
                        ? bi('المتبقي النقدي المرحّل لليوم التالي', 'Remaining cash carried over to next day')
                        : bi('إيداع إضافي مسجّل على الحساب', 'Excess deposit recorded on account')}
                  </p>
                </div>
                <p
                  className={`font-mono text-lg font-bold tabular-nums sm:text-xl ${
                    depositCalc.carriedOverBalanceHalalas === 0
                      ? 'text-[#86EFAC]'
                      : 'text-[#C6B697]'
                  }`}
                  dir="ltr"
                >
                  {formatSARFromHalalas(depositCalc.carriedOverBalanceHalalas, true, lang)}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
            <div className="flex items-start gap-2.5">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#111111]" />
              <div className="space-y-2 text-xs leading-relaxed text-[#6E6A63]">
                <p className="font-semibold text-[#161513]">
                  {bi('مرونة تسجيل الإيداع البنكي', 'Flexible Bank Deposit Entry')}
                </p>
                <p>
                  {bi('يمكن للفرع إدخال ', 'Branches can enter ')}
                  <strong>{bi('أي مبلغ إيداع', 'any deposit amount')}</strong>
                  {bi(
                    ' تم إيداعه فعلياً (أو 0 في حال عدم الإيداع) دون اشتراط مطابقة كاش اليوم أو الأيام السابقة.',
                    ' actually deposited (or 0 if none) without having to match today or prior cash.',
                  )}
                </p>
                <p>
                  {bi(
                    'يحتسب النظام الرصيد النقدي المرحّل تلقائياً كمرجع محاسبي للإدارة فقط دون تقييد الإرسال.',
                    'The system automatically tracks carried-over cash as an accounting reference for management only, without blocking submission.',
                  )}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
