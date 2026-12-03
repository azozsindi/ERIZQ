import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  Copy,
  Edit3,
  ExternalLink,
  KeyRound,
  Lock,
  Plus,
  Power,
  UserCheck,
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
import {
  createEmployeeAccount,
  fetchAllEmployees,
  isUsernameTaken,
  updateEmployeeProfile,
} from '../services/employeeService';
import { parseArabicError } from '../services/firestoreError';
import { fetchReportsForUser } from '../services/reportService';
import { Branch, DailyReport, UserProfile } from '../types/erizq';
import { formatRiyadhDateTime, formatSARFromHalalas } from '../utils/finance';

export function BranchManagement() {
  const { profile } = useAuth();
  const { notify } = useToast();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [employees, setEmployees] = useState<UserProfile[]>([]);
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [attachAccountBranch, setAttachAccountBranch] = useState<Branch | null>(null);
  const [saving, setSaving] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<Branch | null>(null);

  // Simplified one-user-per-branch fields
  const [branchName, setBranchName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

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

  const branchUserMap = useMemo(() => {
    const map = new Map<string, UserProfile>();
    employees.forEach((emp) => {
      if (emp.role !== 'admin' && emp.branchId) {
        if (!map.has(emp.branchId) || emp.accountStatus === 'active') {
          map.set(emp.branchId, emp);
        }
      }
    });
    return map;
  }, [employees]);

  const openCreateModal = () => {
    setBranchName('');
    setUsername('');
    setPassword('');
    setCreateOpen(true);
  };

  const openEditModal = (b: Branch) => {
    setEditingBranch(b);
    setBranchName(b.branchName);
  };

  const openAttachAccountModal = (b: Branch) => {
    setAttachAccountBranch(b);
    setUsername('');
    setPassword('');
  };

  const handleCreateBranchWithUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || saving) return;

    const cleanName = branchName.trim();
    const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const cleanPassword = password.trim();

    if (cleanName.length < 2) {
      notify('warning', 'اسم الفرع قصير', 'أدخل اسم الفرع (حرفين على الأقل).');
      return;
    }
    if (cleanUsername.length < 2) {
      notify('warning', 'اسم المستخدم غير صالح', 'اكتب اسم مستخدم بالإنجليزي بدون مسافات (حرفين على الأقل).');
      return;
    }
    if (cleanPassword.length < 6) {
      notify('warning', 'كلمة المرور قصيرة', 'يجب أن تكون كلمة المرور 6 أحرف على الأقل.');
      return;
    }

    setSaving(true);
    try {
      const taken = await isUsernameTaken(cleanUsername);
      if (taken) {
        notify('error', 'اسم المستخدم مستخدم مسبقاً', 'اختر اسم مستخدم آخر لهذا الفرع.');
        return;
      }

      const derivedCode =
        cleanUsername.replace(/[^a-z0-9_-]/gi, '_').toUpperCase().slice(0, 26) ||
        `BR_${Date.now().toString().slice(-5)}`;
      const safeCode = derivedCode.length >= 2 ? derivedCode : `BR_${derivedCode}`;

      // 1) Create branch
      const createdBranch = await createBranch(
        {
          branchName: cleanName,
          branchCode: safeCode,
          location: 'المملكة العربية السعودية',
          managerId: '',
          managerName: `@${cleanUsername}`,
          operatingDays: [0, 1, 2, 3, 4, 5, 6],
        },
        profile,
      );

      // 2) Create the single branch login user
      const createdAccount = await createEmployeeAccount(
        {
          fullName: cleanName,
          username: cleanUsername,
          password: cleanPassword,
          role: 'branch',
          branchId: createdBranch.branchId,
          branchName: createdBranch.branchName,
        },
        profile,
      );

      // 3) Link branch to its user UID
      await updateBranch(
        createdBranch,
        {
          branchName: createdBranch.branchName,
          branchCode: createdBranch.branchCode,
          location: createdBranch.location,
          managerId: createdAccount.uid,
          managerName: `@${cleanUsername}`,
          operatingDays: createdBranch.operatingDays,
          status: 'active',
        },
        profile,
      );

      notify(
        'success',
        `تم إنشاء فرع "${cleanName}" بنجاح`,
        `يوزر الدخول: ${cleanUsername} — يمكن للفرع الدخول مباشرة من بوابة الفروع.`,
      );
      setCreateOpen(false);
      setBranchName('');
      setUsername('');
      setPassword('');
      await loadData();
    } catch (err) {
      notify('error', 'تعذر إنشاء الفرع وحسابه', parseArabicError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEditBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !editingBranch || saving) return;

    const cleanName = branchName.trim();
    if (cleanName.length < 2) {
      notify('warning', 'اسم الفرع قصير', 'أدخل اسم الفرع (حرفين على الأقل).');
      return;
    }

    setSaving(true);
    try {
      await updateBranch(
        editingBranch,
        {
          branchName: cleanName,
          branchCode: editingBranch.branchCode,
          location: editingBranch.location || 'المملكة العربية السعودية',
          managerId: editingBranch.managerId || '',
          managerName: editingBranch.managerName || '',
          operatingDays: editingBranch.operatingDays?.length
            ? editingBranch.operatingDays
            : [0, 1, 2, 3, 4, 5, 6],
          status: editingBranch.status,
        },
        profile,
      );

      const linkedUser = branchUserMap.get(editingBranch.branchId);
      if (linkedUser && linkedUser.fullName !== cleanName) {
        try {
          await updateEmployeeProfile(
            linkedUser,
            {
              fullName: cleanName,
              username: linkedUser.username,
              role: linkedUser.role,
              branchId: editingBranch.branchId,
              branchName: cleanName,
              accountStatus: linkedUser.accountStatus,
            },
            profile,
          );
        } catch {
          // non-blocking sync
        }
      }

      notify('success', 'تم تحديث اسم الفرع بنجاح');
      setEditingBranch(null);
      await loadData();
    } catch (err) {
      notify('error', 'تعذر تحديث الفرع', parseArabicError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleAttachAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !attachAccountBranch || saving) return;

    const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const cleanPassword = password.trim();

    if (cleanUsername.length < 2) {
      notify('warning', 'اسم المستخدم غير صالح', 'اكتب اسم مستخدم بالإنجليزي بدون مسافات (حرفين على الأقل).');
      return;
    }
    if (cleanPassword.length < 6) {
      notify('warning', 'كلمة المرور قصيرة', 'يجب أن تكون كلمة المرور 6 أحرف على الأقل.');
      return;
    }

    setSaving(true);
    try {
      const createdAccount = await createEmployeeAccount(
        {
          fullName: attachAccountBranch.branchName,
          username: cleanUsername,
          password: cleanPassword,
          role: 'branch',
          branchId: attachAccountBranch.branchId,
          branchName: attachAccountBranch.branchName,
        },
        profile,
      );

      await updateBranch(
        attachAccountBranch,
        {
          branchName: attachAccountBranch.branchName,
          branchCode: attachAccountBranch.branchCode,
          location: attachAccountBranch.location || 'المملكة العربية السعودية',
          managerId: createdAccount.uid,
          managerName: `@${cleanUsername}`,
          operatingDays: attachAccountBranch.operatingDays?.length
            ? attachAccountBranch.operatingDays
            : [0, 1, 2, 3, 4, 5, 6],
          status: attachAccountBranch.status,
        },
        profile,
      );

      notify('success', `تم إنشاء يوزر لفرع "${attachAccountBranch.branchName}"`, `اسم المستخدم: ${cleanUsername}`);
      setAttachAccountBranch(null);
      setUsername('');
      setPassword('');
      await loadData();
    } catch (err) {
      notify('error', 'تعذر إنشاء يوزر الفرع', parseArabicError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmToggle = async () => {
    if (!toggleTarget || !profile) return;
    setSaving(true);
    try {
      const nextStatus = toggleTarget.status === 'active' ? 'inactive' : 'active';
      await toggleBranchStatus(toggleTarget, profile);

      const linkedUser = branchUserMap.get(toggleTarget.branchId);
      if (linkedUser) {
        try {
          await updateEmployeeProfile(
            linkedUser,
            {
              fullName: linkedUser.fullName,
              username: linkedUser.username,
              role: linkedUser.role,
              branchId: linkedUser.branchId,
              branchName: linkedUser.branchName,
              accountStatus: nextStatus,
            },
            profile,
          );
        } catch {
          // non-blocking
        }
      }

      notify(
        'success',
        toggleTarget.status === 'active' ? 'تم إيقاف الفرع وحسابه بنجاح' : 'تمت إعادة تفعيل الفرع وحسابه بنجاح',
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

  const copyBranchPortalLink = async () => {
    const url = `${window.location.origin}/branch`;
    try {
      await navigator.clipboard.writeText(url);
      notify('success', 'تم نسخ رابط بوابة الفروع', url);
    } catch {
      notify('info', 'رابط بوابة الفروع', url);
    }
  };

  const copySubmissionLink = async (branch: Branch) => {
    const url = `${window.location.origin}/branch?branch=${encodeURIComponent(branch.branchId)}`;
    try {
      await navigator.clipboard.writeText(url);
      notify('success', 'تم نسخ رابط دخول الفرع', branch.branchName);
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
          <h2 className="text-base font-bold text-[#1E2923]">الفروع وحسابات الدخول</h2>
          <p className="mt-1 text-xs text-[#64746C]">
            كل فرع له اسم مستخدم وكلمة مرور خاصة به · الإجمالي: {branches.length} · نشط: {activeCount}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void copyBranchPortalLink()}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8E4] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#123D2C] transition-colors hover:bg-[#F5F7F5] whitespace-nowrap"
          >
            <Copy className="h-4 w-4" />
            <span>نسخ رابط بوابة الفروع</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-lg bg-[#123D2C] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1D5B40] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>إضافة فرع ويوزر</span>
          </button>
        </div>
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
            أضف أول فرع باختيار اسم الفرع + اسم المستخدم + كلمة المرور في خطوة واحدة فقط، وسيصبح جاهزاً فوراً لتسجيل
            الدخول من بوابة الفروع.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#123D2C] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1D5B40]"
          >
            <Plus className="h-4 w-4" />
            <span>إضافة أول فرع ويوزر</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {branches.map((branch) => {
            const stat = branchStats.get(branch.branchId) || { count: 0, totalSales: 0, netSales: 0 };
            const linkedUser = branchUserMap.get(branch.branchId);
            return (
              <div
                key={branch.branchId}
                className="flex flex-col justify-between rounded-xl border border-[#E2E8E4] bg-white p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold text-[#1E2923]">{branch.branchName}</h3>
                      {linkedUser ? (
                        <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-[#1D5B40]">
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>يوزر الدخول:</span>
                          <strong className="font-mono text-[#123D2C]" dir="ltr">
                            @{linkedUser.username}
                          </strong>
                        </p>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openAttachAccountModal(branch)}
                          className="mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-[#C5A45A] bg-[#C5A45A]/10 px-2.5 py-1 text-xs font-semibold text-[#8A6D29] hover:bg-[#C5A45A]/20"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>إنشاء يوزر لهذا الفرع</span>
                        </button>
                      )}
                    </div>
                    <ActiveStatusText status={branch.status} />
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[#E2E8E4] pt-4 text-xs">
                    <div>
                      <span className="text-[#64746C]">إجمالي المبيعات</span>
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
                      <span>تعديل الاسم</span>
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
                      title="نسخ رابط دخول الفرع"
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[#1D5B40] hover:bg-[#123D2C]/5"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>رابط الدخول</span>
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

      {/* Create Branch + User Modal (3 simple fields only) */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#123D2C]/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateBranchWithUser}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#E2E8E4] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E2E8E4] pb-3">
              <h3 className="text-base font-bold text-[#1E2923]">إضافة فرع جديد مع يوزر</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1 text-[#64746C] hover:bg-[#F5F7F5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">اسم الفرع</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="مثال: فرع العرب مول"
                className="w-full rounded-lg border border-[#E2E8E4] px-3 py-2.5 text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">
                اسم المستخدم للفرع (إنجليزي بدون مسافات)
              </label>
              <input
                type="text"
                required
                dir="ltr"
                minLength={2}
                maxLength={60}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="branch01"
                className="w-full rounded-lg border border-[#E2E8E4] px-3 py-2.5 text-left font-mono text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">كلمة المرور للفرع</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64746C]" />
                <input
                  type="password"
                  required
                  dir="ltr"
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="6 أحرف على الأقل"
                  className="w-full rounded-lg border border-[#E2E8E4] py-2.5 pl-3 pr-9 text-left font-mono text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[#E2E8E4] pt-4">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg border border-[#E2E8E4] px-4 py-2 text-xs font-medium text-[#1E2923] hover:bg-[#F5F7F5]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#123D2C] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1D5B40] disabled:opacity-50"
              >
                {saving ? 'جاري الإنشاء...' : 'حفظ الفرع واليوزر'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Branch Name Modal */}
      {editingBranch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#123D2C]/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEditBranch}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#E2E8E4] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E2E8E4] pb-3">
              <h3 className="text-base font-bold text-[#1E2923]">تعديل اسم الفرع</h3>
              <button
                type="button"
                onClick={() => setEditingBranch(null)}
                className="rounded-lg p-1 text-[#64746C] hover:bg-[#F5F7F5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">اسم الفرع</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8E4] px-3 py-2.5 text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[#E2E8E4] pt-4">
              <button
                type="button"
                onClick={() => setEditingBranch(null)}
                className="rounded-lg border border-[#E2E8E4] px-4 py-2 text-xs font-medium text-[#1E2923] hover:bg-[#F5F7F5]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#123D2C] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1D5B40] disabled:opacity-50"
              >
                {saving ? 'جاري الحفظ...' : 'حفظ التعديل'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Attach User Account to Existing Branch Modal */}
      {attachAccountBranch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#123D2C]/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleAttachAccount}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#E2E8E4] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E2E8E4] pb-3">
              <h3 className="text-base font-bold text-[#1E2923]">
                إنشاء يوزر لفرع {attachAccountBranch.branchName}
              </h3>
              <button
                type="button"
                onClick={() => setAttachAccountBranch(null)}
                className="rounded-lg p-1 text-[#64746C] hover:bg-[#F5F7F5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">
                اسم المستخدم للفرع (إنجليزي بدون مسافات)
              </label>
              <input
                type="text"
                required
                dir="ltr"
                minLength={2}
                maxLength={60}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="branch01"
                className="w-full rounded-lg border border-[#E2E8E4] px-3 py-2.5 text-left font-mono text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">كلمة المرور</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64746C]" />
                <input
                  type="password"
                  required
                  dir="ltr"
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="6 أحرف على الأقل"
                  className="w-full rounded-lg border border-[#E2E8E4] py-2.5 pl-3 pr-9 text-left font-mono text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[#E2E8E4] pt-4">
              <button
                type="button"
                onClick={() => setAttachAccountBranch(null)}
                className="rounded-lg border border-[#E2E8E4] px-4 py-2 text-xs font-medium text-[#1E2923] hover:bg-[#F5F7F5]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#123D2C] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1D5B40] disabled:opacity-50"
              >
                {saving ? 'جاري الإنشاء...' : 'إنشاء اليوزر'}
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
            ? `سيتم إيقاف فرع "${toggleTarget.branchName}" وحساب دخوله مؤقتاً، مع الاحتفاظ بكافة تقاريره التاريخية.`
            : `سيتم إعادة تفعيل فرع "${toggleTarget?.branchName}" وحساب دخوله ليعود لاستقبال التقارير اليومية.`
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
