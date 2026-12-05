import React, { useEffect, useState } from 'react';
import { BellRing, BriefcaseBusiness, Globe, ReceiptText, Save, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import {
  DEFAULT_FEATURE_SETTINGS,
  FeatureSettings,
  fetchFeatureSettings,
  MissingAlertTargetDay,
  readLocalFeatureSettings,
  saveFeatureSettings,
} from '../services/featureSettingsService';
import { parseArabicError } from '../services/firestoreError';
import {
  checkAndNotifyMissingBranchReports,
  formatAlertHourArabic,
} from '../services/missingReportAlertService';
import {
  DEFAULT_SYSTEM_SETTINGS,
  fetchSystemSettings,
  saveSystemSettings,
} from '../services/settingsService';
import { SystemSettings } from '../types/erizq';
import { formatArabicDate, formatRiyadhDateTime, getWeekdays } from '../utils/finance';

const ALERT_HOURS = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 23];

export function SettingsPage() {
  const { profile } = useAuth();
  const { notify } = useToast();
  const { lang, setLang, bi } = useLanguage();

  const [existing, setExisting] = useState<SystemSettings | null>(null);
  const [existingFeatureSettings, setExistingFeatureSettings] = useState<FeatureSettings>(() =>
    readLocalFeatureSettings(),
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [checkingMissing, setCheckingMissing] = useState(false);

  const [applicationName, setApplicationName] = useState(DEFAULT_SYSTEM_SETTINGS.applicationName);
  const [timezone, setTimezone] = useState(DEFAULT_SYSTEM_SETTINGS.timezone);
  const [currency, setCurrency] = useState(DEFAULT_SYSTEM_SETTINGS.currency);
  const [allowBackdatedReports, setAllowBackdatedReports] = useState(
    DEFAULT_SYSTEM_SETTINGS.allowBackdatedReports,
  );
  const [maxBackdateDays, setMaxBackdateDays] = useState(DEFAULT_SYSTEM_SETTINGS.maxBackdateDays);
  const [requireNotesOnDepositDiff, setRequireNotesOnDepositDiff] = useState(
    DEFAULT_SYSTEM_SETTINGS.requireNotesOnDepositDiff,
  );
  const [thresholdRiyals, setThresholdRiyals] = useState(
    DEFAULT_SYSTEM_SETTINGS.depositDiffThresholdHalalas / 100,
  );
  const [defaultOperatingDays, setDefaultOperatingDays] = useState<number[]>(
    DEFAULT_SYSTEM_SETTINGS.defaultOperatingDays,
  );

  // Optional VAT 15% & Daily 7:00 AM Missing Branch Alert settings
  const [vatEnabled, setVatEnabled] = useState(DEFAULT_FEATURE_SETTINGS.vatEnabled);
  const [vatInclusive, setVatInclusive] = useState(DEFAULT_FEATURE_SETTINGS.vatInclusive);
  const [vatIncludeExpensesEstimate, setVatIncludeExpensesEstimate] = useState(
    DEFAULT_FEATURE_SETTINGS.vatIncludeExpensesEstimate,
  );
  const [vatTaxNumber, setVatTaxNumber] = useState(DEFAULT_FEATURE_SETTINGS.vatTaxNumber);
  const [dailyMissingAlertEnabled, setDailyMissingAlertEnabled] = useState(
    DEFAULT_FEATURE_SETTINGS.dailyMissingAlertEnabled,
  );
  const [dailyMissingAlertHour, setDailyMissingAlertHour] = useState(
    DEFAULT_FEATURE_SETTINGS.dailyMissingAlertHour,
  );
  const [dailyMissingAlertTarget, setDailyMissingAlertTarget] = useState<MissingAlertTargetDay>(
    DEFAULT_FEATURE_SETTINGS.dailyMissingAlertTarget,
  );
  const [reportAnalystEnabled, setReportAnalystEnabled] = useState(
    DEFAULT_FEATURE_SETTINGS.reportAnalystEnabled,
  );

  const weekdays = getWeekdays(lang);

  useEffect(() => {
    Promise.all([fetchSystemSettings(), fetchFeatureSettings(profile)])
      .then(([docData, featData]) => {
        if (docData) {
          setExisting(docData);
          setApplicationName(docData.applicationName);
          setTimezone(docData.timezone);
          setCurrency(docData.currency);
          setAllowBackdatedReports(docData.allowBackdatedReports);
          setMaxBackdateDays(docData.maxBackdateDays);
          setRequireNotesOnDepositDiff(docData.requireNotesOnDepositDiff);
          setThresholdRiyals(docData.depositDiffThresholdHalalas / 100);
          setDefaultOperatingDays(docData.defaultOperatingDays || [0, 1, 2, 3, 4, 5, 6]);
        }
        if (featData) {
          setExistingFeatureSettings(featData);
          setVatEnabled(featData.vatEnabled);
          setVatInclusive(featData.vatInclusive);
          setVatIncludeExpensesEstimate(featData.vatIncludeExpensesEstimate);
          setVatTaxNumber(featData.vatTaxNumber);
          setDailyMissingAlertEnabled(featData.dailyMissingAlertEnabled);
          setDailyMissingAlertHour(featData.dailyMissingAlertHour);
          setDailyMissingAlertTarget(featData.dailyMissingAlertTarget);
          setReportAnalystEnabled(featData.reportAnalystEnabled);
        }
      })
      .catch((err) =>
        notify(
          'error',
          bi('تعذر تحميل إعدادات النظام', 'Failed to load system settings'),
          parseArabicError(err),
        ),
      )
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  const toggleDay = (day: number) => {
    setDefaultOperatingDays((prev) =>
      prev.includes(day) ? (prev.length > 1 ? prev.filter((d) => d !== day) : prev) : [...prev, day].sort(),
    );
  };

  const buildFeatureDraft = (): FeatureSettings => ({
    vatEnabled,
    vatRatePercent: 15,
    vatInclusive,
    vatIncludeExpensesEstimate,
    vatTaxNumber: vatTaxNumber.replace(/[^\d]/g, '').slice(0, 15),
    dailyMissingAlertEnabled,
    dailyMissingAlertHour,
    dailyMissingAlertTarget,
    reportAnalystEnabled,
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || saving) return;

    setSaving(true);
    try {
      const nextFeature = buildFeatureDraft();
      await Promise.all([
        saveSystemSettings(
          {
            applicationName,
            timezone,
            currency,
            allowBackdatedReports,
            maxBackdateDays: Number(maxBackdateDays) || 0,
            requireNotesOnDepositDiff,
            depositDiffThresholdHalalas: Math.max(0, Math.round(Number(thresholdRiyals || 0) * 100)),
            defaultOperatingDays,
          },
          existing,
          profile,
        ),
        saveFeatureSettings(nextFeature, existingFeatureSettings, profile),
      ]);

      const refreshed = await fetchSystemSettings();
      if (refreshed) setExisting(refreshed);
      setExistingFeatureSettings(nextFeature);
      notify(
        'success',
        bi(
          'تم حفظ إعدادات النظام وتوثيقها في سجل التدقيق',
          'System settings saved and logged in the audit trail',
        ),
      );
    } catch (err) {
      notify(
        'error',
        bi('تعذر حفظ الإعدادات', 'Failed to save settings'),
        parseArabicError(err),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCheckMissingNow = async () => {
    if (!profile || checkingMissing) return;
    setCheckingMissing(true);
    try {
      const res = await checkAndNotifyMissingBranchReports(profile, buildFeatureDraft(), {
        force: true,
      });
      const dateStr = formatArabicDate(res.checkedDate, lang);
      if (res.missingBranches.length === 0) {
        notify(
          'success',
          bi('جميع الفروع النشطة أرسلت تقاريرها', 'All active branches submitted their reports'),
          bi(
            `لا توجد تقارير مفقودة لتاريخ ${dateStr}.`,
            `No missing reports for ${dateStr}.`,
          ),
        );
      } else if (res.createdCount > 0) {
        notify(
          'warning',
          bi(
            `تم رصد ${res.missingBranches.length} فرع لم يرسل تقريره`,
            `${res.missingBranches.length} branch(es) have not submitted`,
          ),
          bi(
            `تم إرسال ${res.createdCount} تنبيه جديد للأدمن عن تاريخ ${dateStr}.`,
            `${res.createdCount} new admin alert(s) sent for ${dateStr}.`,
          ),
        );
      } else {
        notify(
          'info',
          bi(
            `تم إرسال التنبيهات مسبقاً (${res.missingBranches.length} فرع)`,
            `Alerts already sent (${res.missingBranches.length} branch(es))`,
          ),
          bi(
            `الفروع غير المرسلة لتاريخ ${dateStr}: ${res.missingBranches.map((b) => b.branchName).join('، ')}.`,
            `Pending branches for ${dateStr}: ${res.missingBranches.map((b) => b.branchName).join(', ')}.`,
          ),
        );
      }
    } catch (err) {
      notify(
        'error',
        bi('تعذر فحص الفروع المتأخرة', 'Failed to check missing branches'),
        parseArabicError(err),
      );
    } finally {
      setCheckingMissing(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-[#E6E3DC] bg-white p-10 text-center text-sm text-[#6E6A63]">
        {bi('جاري تحميل إعدادات النظام...', 'Loading system settings...')}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* System Interface Language Card */}
      <section className="rounded-xl border border-[#E6E3DC] bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FAF7F0] text-[#8F7748]">
              <Globe className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#161513]">
                {bi('لغة واجهة النظام', 'System Interface Language')}
              </h2>
              <p className="mt-0.5 text-xs text-[#6E6A63]">
                {bi(
                  'تغيير لغة النظام بالكامل (الواجهة، القوائم، التحليلات، والتصدير) بين العربية والإنجليزية فوراً.',
                  'Switch the entire application (interface, navigation, analytics, and exports) between Arabic and English instantly.',
                )}
              </p>
            </div>
          </div>

          <div
            className="inline-flex shrink-0 items-center rounded-xl border border-[#E6E3DC] bg-[#F6F5F2] p-1"
            role="group"
            aria-label={bi('اختيار لغة النظام', 'Select system language')}
          >
            <button
              type="button"
              onClick={() => setLang('ar')}
              className={`rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
                lang === 'ar'
                  ? 'bg-[#111111] text-[#EAE6DF] shadow-sm'
                  : 'text-[#6E6A63] hover:text-[#161513]'
              }`}
            >
              العربية (AR)
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
                lang === 'en'
                  ? 'bg-[#111111] text-[#EAE6DF] shadow-sm'
                  : 'text-[#6E6A63] hover:text-[#161513]'
              }`}
            >
              English (EN)
            </button>
          </div>
        </div>
      </section>

      <form onSubmit={handleSave} className="space-y-6 rounded-xl border border-[#E6E3DC] bg-white p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4 border-b border-[#E6E3DC] pb-4">
          <div>
            <h2 className="text-base font-bold text-[#161513]">
              {bi('إعدادات وضوابط نظام ERIZQ', 'ERIZQ System Settings & Controls')}
            </h2>
            <p className="mt-1 text-xs text-[#6E6A63]">
              {bi(
                'تتحكم هذه القواعد في صلاحية التواريخ السابقة، إلزامية الملاحظات، المزايا الاختيارية، وتنبيهات الإدارة.',
                'Control backdated report rules, required deposit notes, optional modules, and admin alerts.',
              )}
            </p>
          </div>
          {existing?.updatedAt && (
            <span className="font-mono text-[11px] text-[#6E6A63]">
              {bi('آخر تحديث:', 'Updated:')} {formatRiyadhDateTime(existing.updatedAt, lang)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
              {bi('اسم النظام', 'Application Name')}
            </label>
            <input
              type="text"
              required
              value={applicationName}
              onChange={(e) => setApplicationName(e.target.value)}
              className="w-full rounded-lg border border-[#E6E3DC] px-3.5 py-2.5 text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
              {bi('العملة المعتمدة', 'Default Currency')}
            </label>
            <input
              type="text"
              dir="ltr"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="w-full rounded-lg border border-[#E6E3DC] bg-[#F6F5F2] px-3.5 py-2.5 text-left font-mono text-sm text-[#161513]"
              readOnly
            />
          </div>
        </div>

        {/* Section 1: Daily Report Rules */}
        <div className="space-y-4 border-t border-[#E6E3DC] pt-5">
          <h3 className="text-sm font-bold text-[#161513]">
            {bi('قواعد إرسال التقارير اليومية', 'Daily Report Submission Rules')}
          </h3>

          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={allowBackdatedReports}
              onChange={(e) => setAllowBackdatedReports(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-[#E6E3DC] accent-[#111111]"
            />
            <div>
              <span className="block text-xs font-semibold text-[#161513]">
                {bi(
                  'السماح للفروع باختيار تواريخ سابقة عند الإرسال',
                  'Allow branches to select past dates when submitting',
                )}
              </span>
              <span className="block text-xs text-[#6E6A63]">
                {bi(
                  'في حال التعطيل، يُقصر الإرسال للفروع على تاريخ اليوم الحالي فقط.',
                  "When disabled, branches can only submit reports for today's date.",
                )}
              </span>
            </div>
          </label>

          {allowBackdatedReports && (
            <div className="max-w-xs ps-7">
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                {bi('الحد الأقصى للأيام السابقة المسموح بها', 'Maximum Backdate Days Allowed')}
              </label>
              <input
                type="number"
                min={0}
                max={90}
                value={maxBackdateDays}
                onChange={(e) => setMaxBackdateDays(Number(e.target.value))}
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2 font-mono text-sm text-[#161513]"
              />
            </div>
          )}

          <label className="flex cursor-pointer items-start gap-3 pt-2">
            <input
              type="checkbox"
              checked={requireNotesOnDepositDiff}
              onChange={(e) => setRequireNotesOnDepositDiff(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-[#E6E3DC] accent-[#111111]"
            />
            <div>
              <span className="block text-xs font-semibold text-[#161513]">
                {bi(
                  'إلزامية إدخال ملاحظات عند وجود فرق في الإيداع البنكي',
                  'Require notes when bank deposit variance exceeds threshold',
                )}
              </span>
              <span className="block text-xs text-[#6E6A63]">
                {bi(
                  'يطلب النظام توضيحاً كتابياً إذا تجاوز الفرق بين الكاش والإيداع الحد المحدد أدناه.',
                  'Prompts for a written note when the cash-to-deposit difference exceeds the threshold below.',
                )}
              </span>
            </div>
          </label>

          {requireNotesOnDepositDiff && (
            <div className="max-w-xs ps-7">
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                {bi('حد فرق الإيداع الموجب للتوضيح (ر.س)', 'Deposit Variance Threshold (SAR)')}
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                dir="ltr"
                value={thresholdRiyals}
                onChange={(e) => setThresholdRiyals(Number(e.target.value))}
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2 text-left font-mono text-sm text-[#161513]"
              />
            </div>
          )}

          <div className="pt-2">
            <label className="mb-2 block text-xs font-semibold text-[#161513]">
              {bi('أيام التشغيل الافتراضية للفروع الجديدة', 'Default Operating Days for New Branches')}
            </label>
            <div className="flex flex-wrap gap-2">
              {weekdays.map((w) => {
                const selected = defaultOperatingDays.includes(w.day);
                return (
                  <button
                    key={w.day}
                    type="button"
                    onClick={() => toggleDay(w.day)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      selected
                        ? 'border-[#111111] bg-[#111111] text-white'
                        : 'border-[#E6E3DC] bg-white text-[#6E6A63] hover:bg-[#F6F5F2]'
                    }`}
                  >
                    {w.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Section 2: Optional VAT 15% Report Module */}
        <div className="space-y-4 border-t border-[#E6E3DC] pt-5">
          <div className="flex items-center gap-2">
            <ReceiptText className="h-4 w-4 text-[#8F7748]" />
            <h3 className="text-sm font-bold text-[#161513]">
              {bi(
                'تقرير ضريبة القيمة المضافة (VAT 15%) — ميزة اختيارية',
                'VAT Report (15%) — Optional Module',
              )}
            </h3>
          </div>

          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={vatEnabled}
              onChange={(e) => setVatEnabled(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-[#E6E3DC] accent-[#111111]"
            />
            <div>
              <span className="block text-xs font-semibold text-[#161513]">
                {bi(
                  'تفعيل تقرير ضريبة القيمة المضافة (الشهري والربع سنوي)',
                  'Enable Monthly & Quarterly VAT Report',
                )}
              </span>
              <span className="block text-xs text-[#6E6A63]">
                {bi(
                  'يمكنك إيقاف هذه الميزة في أي وقت لإخفاء صفحة الضريبة من القائمة الجانبية بالكامل.',
                  'You can turn this off anytime to completely hide the VAT page from the sidebar.',
                )}
              </span>
            </div>
          </label>

          {vatEnabled && (
            <div className="space-y-4 ps-7">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                    {bi('طريقة احتساب الضريبة (15%)', 'VAT Calculation Basis (15%)')}
                  </label>
                  <select
                    value={vatInclusive ? 'inclusive' : 'exclusive'}
                    onChange={(e) => setVatInclusive(e.target.value === 'inclusive')}
                    className="w-full rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
                  >
                    <option value="inclusive">
                      {bi(
                        'المبيعات المسجلة شاملة للضريبة 15% (افتراضي)',
                        'Recorded sales include 15% VAT (Default)',
                      )}
                    </option>
                    <option value="exclusive">
                      {bi(
                        'إضافة الضريبة 15% فوق المبيعات المسجلة',
                        'Add 15% VAT on top of recorded sales',
                      )}
                    </option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                    {bi(
                      'الرقم الضريبي للمنشأة (اختياري — 15 رقماً)',
                      'VAT Registration Number (Optional — 15 digits)',
                    )}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={15}
                    dir="ltr"
                    placeholder="300000000000003"
                    value={vatTaxNumber}
                    onChange={(e) => setVatTaxNumber(e.target.value.replace(/[^\d]/g, '').slice(0, 15))}
                    className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2 text-left font-mono text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={vatIncludeExpensesEstimate}
                  onChange={(e) => setVatIncludeExpensesEstimate(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-[#E6E3DC] accent-[#111111]"
                />
                <div>
                  <span className="block text-xs font-semibold text-[#161513]">
                    {bi(
                      'تضمين تقدير ضريبة المصروفات (Input VAT) في الملخص',
                      'Include estimated Expenses Input VAT in summary',
                    )}
                  </span>
                  <span className="block text-xs text-[#6E6A63]">
                    {bi(
                      'يعرض صافي الضريبة التقديري بعد خصم ضريبة القيمة المضافة المقدّرة على المصروفات المسجلة.',
                      'Shows estimated net VAT payable after deducting estimated VAT on recorded expenses.',
                    )}
                  </span>
                </div>
              </label>
            </div>
          )}
        </div>

        {/* Section 3: Admin-Only Daily 7:00 AM Missing Branch Report Alert */}
        <div className="space-y-4 border-t border-[#E6E3DC] pt-5">
          <div className="flex items-center gap-2">
            <BellRing className="h-4 w-4 text-[#8F7748]" />
            <h3 className="text-sm font-bold text-[#161513]">
              {bi(
                'التنبيه اليومي للفروع المتأخرة عن إرسال التقرير (للأدمن فقط)',
                'Daily Missing Branch Report Alert (Admin Only)',
              )}
            </h3>
          </div>

          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={dailyMissingAlertEnabled}
              onChange={(e) => setDailyMissingAlertEnabled(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-[#E6E3DC] accent-[#111111]"
            />
            <div>
              <span className="block text-xs font-semibold text-[#161513]">
                {bi(
                  'إرسال تنبيه يومي تلقائي للأدمن مع الصوت عند عدم إضافة أي فرع لتقريره',
                  'Send automatic daily alert with sound to Admin when any branch misses its report',
                )}
              </span>
              <span className="block text-xs text-[#6E6A63]">
                {bi(
                  'يظهر هذا التنبيه حصرياً لحساب الإدارة العامة ولا يظهر للفروع، ويذكر اسم كل فرع متأخر.',
                  'Visible exclusively to the Admin account (never shown to branches), naming each overdue branch.',
                )}
              </span>
            </div>
          </label>

          {dailyMissingAlertEnabled && (
            <div className="space-y-4 ps-7">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                    {bi('وقت التنبيه اليومي (توقيت الرياض)', 'Daily Alert Time (Riyadh Time)')}
                  </label>
                  <select
                    value={dailyMissingAlertHour}
                    onChange={(e) => setDailyMissingAlertHour(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
                  >
                    {ALERT_HOURS.map((h) => (
                      <option key={h} value={h}>
                        {formatAlertHourArabic(h, lang)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                    {bi('تقرير اليوم المستهدف للفحص', 'Target Report Day to Check')}
                  </label>
                  <select
                    value={dailyMissingAlertTarget}
                    onChange={(e) => setDailyMissingAlertTarget(e.target.value as MissingAlertTargetDay)}
                    className="w-full rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
                  >
                    <option value="yesterday">
                      {bi(
                        'تقرير الأمس (الأنسب لتنبيه 7:00 صباحاً)',
                        "Yesterday's report (Recommended for 07:00 AM alert)",
                      )}
                    </option>
                    <option value="today">{bi('تقرير نفس اليوم', "Today's report")}</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#FAF8F4] px-4 py-3 text-xs">
                <span className="text-[#6E6A63]">
                  {bi(
                    'فحص فوري للفروع المتأخرة وإرسال تنبيه صوتي لحساب الأدمن الآن',
                    'Run an instant check for overdue branches and notify Admin with sound now',
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCheckMissingNow()}
                  disabled={checkingMissing}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DFD8CA] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111111] transition-colors hover:bg-[#F6F5F2] disabled:opacity-50 whitespace-nowrap"
                >
                  <BellRing className="h-3.5 w-3.5 text-[#8F7748]" />
                  <span>
                    {checkingMissing
                      ? bi('جاري الفحص...', 'Checking...')
                      : bi('فحص الفروع المتأخرة الآن', 'Check Missing Branches Now')}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Section 4: Optional Report Analyst */}
        <div className="space-y-4 border-t border-[#E6E3DC] pt-5">
          <div className="flex items-center gap-2">
            <BriefcaseBusiness className="h-4 w-4 text-[#8F7748]" />
            <h3 className="text-sm font-bold text-[#161513]">
              {bi(
                'موظف تحليل التقارير — ميزة اختيارية (للأدمن فقط)',
                'Report Analyst — Optional Feature (Admin Only)',
              )}
            </h3>
          </div>

          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={reportAnalystEnabled}
              onChange={(e) => setReportAnalystEnabled(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-[#E6E3DC] accent-[#111111]"
            />
            <div>
              <span className="block text-xs font-semibold text-[#161513]">
                {bi(
                  'تفعيل صفحة "موظف تحليل التقارير" في القائمة الجانبية',
                  'Enable "Report Analyst" page in the sidebar',
                )}
              </span>
              <span className="block text-xs text-[#6E6A63]">
                {bi(
                  'يتيح لك سؤال النظام بالعربي أو الإنجليزي لتحليل المبيعات والمصروفات والكاش المرحّل والأهداف للقراءة فقط دون تعديل أي تقارير.',
                  'Ask in Arabic or English to analyze sales, expenses, cash carryover, and targets in strict read-only mode.',
                )}
              </span>
            </div>
          </label>
        </div>

        <div className="flex items-center justify-end border-t border-[#E6E3DC] pt-5">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#111111] px-6 py-2.5 text-xs font-semibold text-white hover:bg-[#262421] disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>
              {saving
                ? bi('جاري الحفظ...', 'Saving...')
                : bi('حفظ الإعدادات', 'Save Settings')}
            </span>
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#111111]" />
          <div className="text-xs leading-relaxed text-[#6E6A63]">
            <p className="font-bold text-[#161513]">
              {bi('الحماية وقواعد الأمان المطبّقة في ERIZQ', 'Security & Data Integrity in ERIZQ')}
            </p>
            <p className="mt-1">
              {bi(
                'يتم التحقق من كافة الحسابات المالية بالهللة (وحدة صحيحة) داخل قواعد Cloud Firestore الأمنية وعلى خادم Firebase Admin SDK، مع منع التكرار بمفتاح فريد لكل فرع وتاريخ وسجل تدقيق غير قابل للتعديل.',
                'All financial figures are validated in integer halalas via Cloud Firestore security rules and Firebase Admin SDK, with unique branch-date keys preventing duplicate reports and an immutable audit log.',
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
