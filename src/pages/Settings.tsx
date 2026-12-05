import React, { useEffect, useState } from 'react';
import { BellRing, ReceiptText, Save, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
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
import { ARABIC_WEEKDAYS, formatArabicDate, formatRiyadhDateTime } from '../utils/finance';

const ALERT_HOURS = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 23];

export function SettingsPage() {
  const { profile } = useAuth();
  const { notify } = useToast();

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
        }
      })
      .catch((err) => notify('error', 'تعذر تحميل إعدادات النظام', parseArabicError(err)))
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
      notify('success', 'تم حفظ إعدادات النظام وتوثيقها في سجل التدقيق');
    } catch (err) {
      notify('error', 'تعذر حفظ الإعدادات', parseArabicError(err));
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
      if (res.missingBranches.length === 0) {
        notify(
          'success',
          'جميع الفروع النشطة أرسلت تقاريرها',
          `لا توجد تقارير مفقودة لتاريخ ${formatArabicDate(res.checkedDate)}.`,
        );
      } else if (res.createdCount > 0) {
        notify(
          'warning',
          `تم رصد ${res.missingBranches.length} فرع لم يرسل تقريره`,
          `تم إرسال ${res.createdCount} تنبيه جديد للأدمن عن تاريخ ${formatArabicDate(res.checkedDate)}.`,
        );
      } else {
        notify(
          'info',
          `تم إرسال التنبيهات مسبقاً (${res.missingBranches.length} فرع)`,
          `الفروع غير المرسلة لتاريخ ${formatArabicDate(res.checkedDate)}: ${res.missingBranches.map((b) => b.branchName).join('، ')}.`,
        );
      }
    } catch (err) {
      notify('error', 'تعذر فحص الفروع المتأخرة', parseArabicError(err));
    } finally {
      setCheckingMissing(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-[#E6E3DC] bg-white p-10 text-center text-sm text-[#6E6A63]">
        جاري تحميل إعدادات النظام...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <form onSubmit={handleSave} className="space-y-6 rounded-xl border border-[#E6E3DC] bg-white p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4 border-b border-[#E6E3DC] pb-4">
          <div>
            <h2 className="text-base font-bold text-[#161513]">إعدادات وضوابط نظام ERIZQ</h2>
            <p className="mt-1 text-xs text-[#6E6A63]">
              تتحكم هذه القواعد في صلاحية التواريخ السابقة، إلزامية الملاحظات، المزايا الاختيارية، وتنبيهات الإدارة.
            </p>
          </div>
          {existing?.updatedAt && (
            <span className="font-mono text-[11px] text-[#6E6A63]">
              آخر تحديث: {formatRiyadhDateTime(existing.updatedAt)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#161513]">اسم النظام</label>
            <input
              type="text"
              required
              value={applicationName}
              onChange={(e) => setApplicationName(e.target.value)}
              className="w-full rounded-lg border border-[#E6E3DC] px-3.5 py-2.5 text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#161513]">العملة المعتمدة</label>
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
          <h3 className="text-sm font-bold text-[#161513]">قواعد إرسال التقارير اليومية</h3>

          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={allowBackdatedReports}
              onChange={(e) => setAllowBackdatedReports(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-[#E6E3DC] accent-[#111111]"
            />
            <div>
              <span className="block text-xs font-semibold text-[#161513]">
                السماح للفروع باختيار تواريخ سابقة عند الإرسال
              </span>
              <span className="block text-xs text-[#6E6A63]">
                في حال التعطيل، يُقصر الإرسال للفروع على تاريخ اليوم الحالي فقط.
              </span>
            </div>
          </label>

          {allowBackdatedReports && (
            <div className="max-w-xs pr-7">
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                الحد الأقصى للأيام السابقة المسموح بها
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
                إلزامية إدخال ملاحظات عند وجود فرق في الإيداع البنكي
              </span>
              <span className="block text-xs text-[#6E6A63]">
                يطلب النظام توضيحاً كتابياً إذا تجاوز الفرق بين الكاش والإيداع الحد المحدد أدناه.
              </span>
            </div>
          </label>

          {requireNotesOnDepositDiff && (
            <div className="max-w-xs pr-7">
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                حد فرق الإيداع الموجب للتوضيح (ر.س)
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
              أيام التشغيل الافتراضية للفروع الجديدة
            </label>
            <div className="flex flex-wrap gap-2">
              {ARABIC_WEEKDAYS.map((w) => {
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
              تقرير ضريبة القيمة المضافة (VAT 15%) — ميزة اختيارية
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
                تفعيل تقرير ضريبة القيمة المضافة (الشهري والربع سنوي)
              </span>
              <span className="block text-xs text-[#6E6A63]">
                يمكنك إيقاف هذه الميزة في أي وقت لإخفاء صفحة الضريبة من القائمة الجانبية بالكامل.
              </span>
            </div>
          </label>

          {vatEnabled && (
            <div className="space-y-4 pr-7">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                    طريقة احتساب الضريبة (15%)
                  </label>
                  <select
                    value={vatInclusive ? 'inclusive' : 'exclusive'}
                    onChange={(e) => setVatInclusive(e.target.value === 'inclusive')}
                    className="w-full rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
                  >
                    <option value="inclusive">المبيعات المسجلة شاملة للضريبة 15% (افتراضي)</option>
                    <option value="exclusive">إضافة الضريبة 15% فوق المبيعات المسجلة</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                    الرقم الضريبي للمنشأة (اختياري — 15 رقماً)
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
                    تضمين تقدير ضريبة المصروفات (Input VAT) في الملخص
                  </span>
                  <span className="block text-xs text-[#6E6A63]">
                    يعرض صافي الضريبة التقديري بعد خصم ضريبة القيمة المضافة المقدّرة على المصروفات المسجلة.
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
              التنبيه اليومي للفروع المتأخرة عن إرسال التقرير (للأدمن فقط)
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
                إرسال تنبيه يومي تلقائي للأدمن مع الصوت عند عدم إضافة أي فرع لتقريره
              </span>
              <span className="block text-xs text-[#6E6A63]">
                يظهر هذا التنبيه حصرياً لحساب الإدارة العامة ولا يظهر للفروع، ويذكر اسم كل فرع متأخر.
              </span>
            </div>
          </label>

          {dailyMissingAlertEnabled && (
            <div className="space-y-4 pr-7">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                    وقت التنبيه اليومي (توقيت الرياض)
                  </label>
                  <select
                    value={dailyMissingAlertHour}
                    onChange={(e) => setDailyMissingAlertHour(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
                  >
                    {ALERT_HOURS.map((h) => (
                      <option key={h} value={h}>
                        {formatAlertHourArabic(h)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                    تقرير اليوم المستهدف للفحص
                  </label>
                  <select
                    value={dailyMissingAlertTarget}
                    onChange={(e) => setDailyMissingAlertTarget(e.target.value as MissingAlertTargetDay)}
                    className="w-full rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
                  >
                    <option value="yesterday">تقرير الأمس (الأنسب لتنبيه 7:00 صباحاً)</option>
                    <option value="today">تقرير نفس اليوم</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#FAF8F4] px-4 py-3 text-xs">
                <span className="text-[#6E6A63]">
                  فحص فوري للفروع المتأخرة وإرسال تنبيه صوتي لحساب الأدمن الآن
                </span>
                <button
                  type="button"
                  onClick={() => void handleCheckMissingNow()}
                  disabled={checkingMissing}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DFD8CA] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111111] transition-colors hover:bg-[#F6F5F2] disabled:opacity-50 whitespace-nowrap"
                >
                  <BellRing className="h-3.5 w-3.5 text-[#8F7748]" />
                  <span>{checkingMissing ? 'جاري الفحص...' : 'فحص الفروع المتأخرة الآن'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end border-t border-[#E6E3DC] pt-5">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#111111] px-6 py-2.5 text-xs font-semibold text-white hover:bg-[#262421] disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? 'جاري الحفظ...' : 'حفظ الإعدادات'}</span>
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#111111]" />
          <div className="text-xs leading-relaxed text-[#6E6A63]">
            <p className="font-bold text-[#161513]">الحماية وقواعد الأمان المطبّقة في ERIZQ</p>
            <p className="mt-1">
              يتم التحقق من كافة الحسابات المالية بالهللة (وحدة صحيحة) داخل قواعد Cloud Firestore الأمنية وعلى خادم
              Firebase Admin SDK لمشروع erizq-9de0c، مع منع التكرار بمفتاح فريد لكل فرع وتاريخ وسجل تدقيق غير قابل للتعديل.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
