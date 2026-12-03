import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  Copy,
  Edit3,
  ExternalLink,
  MapPin,
  Plus,
  Power,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { ActiveStatusText } from '../components/common/StatusLabel';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  createBranch,
  fetchBranchesForUser,
  toggleBranchStatus,
  updateBranch,
} from '../services/branchService';
import { fetchAllEmployees } from '../services/employeeService';
import { parseArabicError } from '../services/firestoreError';
import { fetchReportsForUser } from '../services/reportService';
import { Branch, DailyReport, UserProfile } from '../types/erizq';
import { ARABIC_WEEKDAYS, formatRiyadhDateTime, formatSARFromHalalas } from '../utils/finance';

export function BranchManagement() {
  const { profile } = useAuth();
  const { notify } = useToast();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [employees, setEmployees] = useState<UserProfile[]>([]);
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [saving, setSaving] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<Branch | null>(null);

  // Form fields
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [location, setLocation] = useState('');
  const [managerId, setManagerId] = useState('');
  const [operatingDays, setOperatingDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);

  const loadData = async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const [brList, empList, repList] = await Promise.all([
        fetchBranchesForUser(profile),
        fetchAllEmployees(),
        fetchReportsForUser(profile, { maxResults: 500 }),
      ]);
      setBranches(brList);
      setEmployees(empList);
      setReports(repList);
    } catch (err) {
      notify('error', 'تعذر تحميل بيانات الفروع', parseArabicError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  const branchStats = useMemo(() => {
    const map = new Map<string, { count: number; totalSales: number; netSales: number }>();
    reports.forEach((r) => {
      const cur = map.get(r.branchId) || { count: 0, totalSales: 0, netSales: 0 };
      cur.count += 1;
      cur.totalSales += r.totalSalesHalalas;
      cur.netSales += r.netSalesHalalas;
      map.set(r.branchId, cur);
    });
    return map;
  }, [reports]);

  const openCreateModal = () => {
    setEditingBranch(null);
    setBranchName('');
    setBranchCode('');
    setLocation('');
    setManagerId('');
    setOperatingDays([0, 1, 2, 3, 4, 5, 6]);
    setModalOpen(true);
  };

  const openEditModal = (b: Branch) => {
    setEditingBranch(b);
    setBranchName(b.branchName);
    setBranchCode(b.branchCode);
    setLocation(b.location);
    setManagerId(b.managerId || '');
    setOperatingDays(b.operatingDays?.length ? b.operatingDays : [0, 1, 2, 3, 4, 5, 6]);
    setModalOpen(true);
  };

  const toggleDay = (day: number) => {
    setOperatingDays((prev) =>
      prev.includes(day) ? (prev.length > 1 ? prev.filter((d) => d !== day) : prev) : [...prev, day].sort(),
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || saving) return;

    const selectedManager = employees.find((emp) => emp.uid === managerId);
    setSaving(true);
    try {
      if (editingBranch) {
        await updateBranch(
          editingBranch,
          {
            branchName,
            branchCode,
            location,
            managerId: selectedManager?.uid || '',
            managerName: selectedManager?.fullName || '',
            operatingDays,
            status: editingBranch.status,
          },
          profile,
        );
        notify('success', 'تم تحديث بيانات الفرع بنجاح');
      } else {
        await createBranch(
          {
            branchName,
            branchCode,
            location,
            managerId: selectedManager?.uid || '',
            managerName: selectedManager?.fullName || '',
            operatingDays,
          },
          profile,
        );
        notify('success', 'تمت إضافة الفرع الجديد بنجاح');
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      notify('error', 'تعذر حفظ بيانات الفرع', parseArabicError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmToggle = async () => {
    if (!toggleTarget || !profile) return;
    setSaving(true);
    try {
      await toggleBranchStatus(toggleTarget, profile);
      notify(
        'success',
        toggleTarget.status === 'active' ? 'تم إيقاف الفرع بنجاح' : 'تمت إعادة تفعيل الفرع بنجاح',
        'تم الاحتفاظ بجميع التقارير التاريخية للفرع دون حذف.',
      );
      setToggleTarget(null);
      await loadData();
    } catch (err) {
      notify('error', 'فشل تغيير حالة الفرع', parseArabicError(err));
    } finally {
      setSaving(false);
    }
  };

  const copySubmissionLink = async (branch: Branch) => {
    const url = `${window.location.origin}/submit-report?branch=${encodeURIComponent(branch.branchId)}`;
    try {
      await navigator.clipboard.writeText(url);
      notify('success', 'تم نسخ رابط إرسال التقرير للفرع', branch.branchName);
    } catch {
      notify('info', 'رابط الفرع', url);
    }
  };

  const activeCount = branches.filter((b) => b.status === 'active').length;

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="flex flex-col gap-4 rounded-xl border border-[#E2E8E4] bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-[#1E2923]">الفروع المسجّلة في نظام ERIZQ</h2>
          <p className="mt-1 text-xs text-[#64746C]">
            إجمالي الفروع: {branches.length} · نشط: {activeCount} · موقوف: {branches.length - activeCount}
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 rounded-lg bg-[#123D2C] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1D5B40] whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>إضافة فرع جديد</span>
        </button>
      </div>

      {/* Branches Grid */}
      {loading ? (
        <div className="rounded-xl border border-[#E2E8E4] bg-white p-10 text-center text-sm text-[#64746C]">
          جاري تحميل قائمة الفروع...
        </div>
      ) : branches.length === 0 ? (
        <div className="rounded-xl border border-[#E2E8E4] bg-white p-12 text-center">
          <Building2 className="mx-auto h-10 w-10 text-[#C5A45A]" />
          <h3 className="mt-3 text-base font-bold text-[#1E2923]">لا توجد فروع مضافة حتى الآن</h3>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[#64746C]">
            أضف فروعك التجارية (مثل: العرب مول، رد سي مول، التحلية وغيرها) وحدد مدير كل فرع وأيام العمل للبدء في
            استقبال تقارير المبيعات اليومية.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#123D2C] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1D5B40]"
          >
            <Plus className="h-4 w-4" />
            <span>إضافة أول فرع</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {branches.map((branch) => {
            const stat = branchStats.get(branch.branchId) || { count: 0, totalSales: 0, netSales: 0 };
            return (
              <div
                key={branch.branchId}
                className="flex flex-col justify-between rounded-xl border border-[#E2E8E4] bg-white p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-[11px] font-semibold text-[#C5A45A]">{branch.branchCode}</p>
                      <h3 className="mt-0.5 text-base font-bold text-[#1E2923]">{branch.branchName}</h3>
                    </div>
                    <ActiveStatusText status={branch.status} />
                  </div>

                  <div className="mt-3 space-y-1.5 text-xs text-[#64746C]">
                    <p className="flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span>{branch.location}</span>
                    </p>
                    <p>
                      مدير الفرع:{' '}
                      <strong className="text-[#1E2923]">{branch.managerName || 'غير معيّن بعد'}</strong>
                    </p>
                    <p>
                      أيام التشغيل:{' '}
                      <span className="text-[#1E2923]">
                        {(branch.operatingDays || [0, 1, 2, 3, 4, 5, 6]).length === 7
                          ? 'طوال أيام الأسبوع'
                          : (branch.operatingDays || [])
                              .map((d) => ARABIC_WEEKDAYS.find((w) => w.day === d)?.short)
                              .filter(Boolean)
                              .join(' · ')}
                      </span>
                    </p>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[#E2E8E4] pt-4 text-xs">
                    <div>
                      <span className="text-[#64746C]">إجمالي المبيعات المسجلة</span>
                      <p className="mt-0.5 font-mono text-sm font-bold text-[#123D2C] tabular-nums" dir="ltr">
                        {formatSARFromHalalas(stat.totalSales)}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#64746C]">عدد التقارير</span>
                      <p className="mt-0.5 font-mono text-sm font-bold text-[#1E2923] tabular-nums">
                        {stat.count} تقرير
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8E4] pt-4 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(branch)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8E4] px-2.5 py-1.5 font-medium text-[#1E2923] hover:bg-[#F5F7F5]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setToggleTarget(branch)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-medium ${
                        branch.status === 'active'
                          ? 'border-[#DC3545]/30 text-[#DC3545] hover:bg-[#DC3545]/5'
                          : 'border-[#198754]/30 text-[#198754] hover:bg-[#198754]/5'
                      }`}
                    >
                      <Power className="h-3.5 w-3.5" />
                      <span>{branch.status === 'active' ? 'إيقاف' : 'تفعيل'}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void copySubmissionLink(branch)}
                      title="نسخ رابط إرسال التقرير الخاص بالفرع"
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[#1D5B40] hover:bg-[#123D2C]/5"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>رابط الإرسال</span>
                    </button>
                    <Link
                      to={`/reports?branch=${branch.branchId}`}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 font-semibold text-[#123D2C] hover:bg-[#123D2C]/5"
                    >
                      <span>السجل</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
                <p className="mt-2 font-mono text-[10px] text-[#64746C]">
                  أُنشئ: {formatRiyadhDateTime(branch.createdAt)}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#123D2C]/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg space-y-4 rounded-xl border border-[#E2E8E4] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E2E8E4] pb-3">
              <h3 className="text-base font-bold text-[#1E2923]">
                {editingBranch ? 'تعديل بيانات الفرع' : 'إضافة فرع جديد'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-[#64746C] hover:bg-[#F5F7F5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">اسم الفرع</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  placeholder="مثال: فرع العرب مول"
                  className="w-full rounded-lg border border-[#E2E8E4] px-3 py-2 text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">رمز الفرع (إنجليزي)</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  minLength={2}
                  maxLength={30}
                  value={branchCode}
                  onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                  placeholder="JED-ARAB"
                  className="w-full rounded-lg border border-[#E2E8E4] px-3 py-2 text-left font-mono text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">الموقع / المدينة</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={200}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="جدة — طريق المدينة المنورة"
                className="w-full rounded-lg border border-[#E2E8E4] px-3 py-2 text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">مدير الفرع المعيّن</label>
              <select
                value={managerId}
                onChange={(e) => setManagerId(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8E4] bg-white px-3 py-2 text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
              >
                <option value="">بدون مدير معيّن حالياً</option>
                {employees
                  .filter((e) => e.accountStatus === 'active')
                  .map((emp) => (
                    <option key={emp.uid} value={emp.uid}>
                      {emp.fullName} (@{emp.username})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="mb-2 block text-xs font-semibold text-[#1E2923]">أيام التشغيل الأسبوعية</label>
              <div className="flex flex-wrap gap-1.5">
                {ARABIC_WEEKDAYS.map((w) => {
                  const selected = operatingDays.includes(w.day);
                  return (
                    <button
                      key={w.day}
                      type="button"
                      onClick={() => toggleDay(w.day)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-[#123D2C] bg-[#123D2C] text-white'
                          : 'border-[#E2E8E4] bg-white text-[#64746C] hover:bg-[#F5F7F5]'
                      }`}
                    >
                      {w.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[#E2E8E4] pt-4">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-[#E2E8E4] px-4 py-2 text-xs font-medium text-[#1E2923] hover:bg-[#F5F7F5]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#123D2C] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1D5B40] disabled:opacity-50"
              >
                {saving ? 'جاري الحفظ...' : editingBranch ? 'حفظ التعديلات' : 'إضافة الفرع'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.status === 'active' ? 'تأكيد إيقاف الفرع' : 'تأكيد إعادة تفعيل الفرع'}
        description={
          toggleTarget?.status === 'active'
            ? `سيتم إيقاف فرع "${toggleTarget.branchName}" مؤقتاً ولن يظهر ضمن الفروع المطالبة بتقارير جديدة، مع الاحتفاظ بكافة تقاريره التاريخية.`
            : `سيتم إعادة تفعيل فرع "${toggleTarget?.branchName}" ليعود لاستقبال التقارير اليومية.`
        }
        confirmLabel={toggleTarget?.status === 'active' ? 'إيقاف الفرع' : 'إعادة التفعيل'}
        variant={toggleTarget?.status === 'active' ? 'danger' : 'primary'}
        loading={saving}
        onConfirm={() => void handleConfirmToggle()}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}
