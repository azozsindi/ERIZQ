import React, { useEffect, useState } from 'react';
import {
  Edit3,
  KeyRound,
  Lock,
  Power,
  UserPlus,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { ActiveStatusText } from '../components/common/StatusLabel';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { fetchBranchesForUser } from '../services/branchService';
import {
  createEmployeeAccount,
  fetchAllEmployees,
  resetEmployeePassword,
  updateEmployeeProfile,
} from '../services/employeeService';
import { parseArabicError } from '../services/firestoreError';
import { AccountStatus, Branch, UserProfile, UserRole } from '../types/erizq';
import { formatRiyadhDateTime, ROLE_LABELS } from '../utils/finance';

export function EmployeeManagement() {
  const { profile } = useAuth();
  const { notify } = useToast();

  const [employees, setEmployees] = useState<UserProfile[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('employee');
  const [branchId, setBranchId] = useState('');

  // Edit modal
  const [editTarget, setEditTarget] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('employee');
  const [editBranchId, setEditBranchId] = useState('');
  const [editStatus, setEditStatus] = useState<AccountStatus>('active');

  // Password reset modal
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [newPassword, setNewPassword] = useState('');

  // Quick activate/deactivate confirmation
  const [statusTarget, setStatusTarget] = useState<UserProfile | null>(null);

  const loadData = async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const [empList, brList] = await Promise.all([
        fetchAllEmployees(),
        fetchBranchesForUser(profile),
      ]);
      setEmployees(empList);
      setBranches(brList);
      if (!branchId && brList.length > 0) {
        setBranchId(brList[0].branchId);
      }
    } catch (err) {
      notify('error', 'تعذر تحميل بيانات الموظفين', parseArabicError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || busy) return;

    const selectedBranch = branches.find((b) => b.branchId === branchId);
    if (role !== 'admin' && !selectedBranch) {
      notify('warning', 'اختر الفرع أولاً', 'يجب ربط الموظف أو موظف الفرع بفرع نشط.');
      return;
    }

    setBusy(true);
    try {
      const res = await createEmployeeAccount(
        {
          fullName,
          username,
          password,
          role,
          branchId: role === 'admin' ? '' : selectedBranch?.branchId || '',
          branchName: role === 'admin' ? 'الإدارة العامة' : selectedBranch?.branchName || '',
        },
        profile,
      );
      notify('success', 'تم تسجيل الموظف بنجاح', res.message);
      setCreateOpen(false);
      setFullName('');
      setUsername('');
      setPassword('');
      await loadData();
    } catch (err) {
      notify('error', 'تعذر إنشاء حساب الموظف', parseArabicError(err));
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (emp: UserProfile) => {
    setEditTarget(emp);
    setEditName(emp.fullName);
    setEditUsername(emp.username);
    setEditRole(emp.role);
    setEditBranchId(emp.branchId || branches[0]?.branchId || '');
    setEditStatus(emp.accountStatus);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !editTarget || busy) return;

    const selectedBranch = branches.find((b) => b.branchId === editBranchId);
    if (editRole !== 'admin' && !selectedBranch) {
      notify('warning', 'يجب تعيين فرع', 'اختر الفرع المرتبط بهذا الحساب.');
      return;
    }

    setBusy(true);
    try {
      await updateEmployeeProfile(
        editTarget,
        {
          fullName: editName,
          username: editUsername,
          role: editRole,
          branchId: editRole === 'admin' ? '' : selectedBranch?.branchId || '',
          branchName: editRole === 'admin' ? 'الإدارة العامة' : selectedBranch?.branchName || '',
          accountStatus: editStatus,
        },
        profile,
      );
      notify('success', 'تم تحديث بيانات وصلاحيات الموظف بنجاح');
      setEditTarget(null);
      await loadData();
    } catch (err) {
      notify('error', 'فشل تحديث بيانات الموظف', parseArabicError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmStatusToggle = async () => {
    if (!profile || !statusTarget || busy) return;
    const nextStatus: AccountStatus = statusTarget.accountStatus === 'active' ? 'inactive' : 'active';
    setBusy(true);
    try {
      await updateEmployeeProfile(
        statusTarget,
        {
          fullName: statusTarget.fullName,
          username: statusTarget.username,
          role: statusTarget.role,
          branchId: statusTarget.branchId,
          branchName: statusTarget.branchName,
          accountStatus: nextStatus,
        },
        profile,
      );
      notify(
        'success',
        nextStatus === 'active' ? 'تمت إعادة تفعيل الحساب بنجاح' : 'تم تعطيل الحساب بنجاح',
        `حساب @${statusTarget.username}`,
      );
      setStatusTarget(null);
      await loadData();
    } catch (err) {
      notify('error', 'فشل تغيير حالة الحساب', parseArabicError(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget || busy) return;
    if (newPassword.length < 6) {
      notify('warning', 'كلمة المرور قصيرة', 'يجب أن تكون كلمة المرور 6 أحرف على الأقل.');
      return;
    }
    setBusy(true);
    try {
      await resetEmployeePassword(resetTarget.uid, newPassword);
      notify('success', 'تم تحديث كلمة المرور بنجاح', `حساب @${resetTarget.username}`);
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      notify('error', 'تعذر تحديث كلمة المرور', parseArabicError(err));
    } finally {
      setBusy(false);
    }
  };

  const activeCount = employees.filter((e) => e.accountStatus === 'active').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-xl border border-[#E2E8E4] bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-[#1E2923]">إدارة الموظفين وصلاحيات الوصول</h2>
          <p className="mt-1 text-xs text-[#64746C]">
            إجمالي الحسابات: {employees.length} · نشط: {activeCount} · موقوف: {employees.length - activeCount}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-[#123D2C] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1D5B40] whitespace-nowrap"
        >
          <UserPlus className="h-4 w-4" />
          <span>إضافة موظف جديد</span>
        </button>
      </div>

      {/* Registered Employees Table */}
      <section className="overflow-hidden rounded-xl border border-[#E2E8E4] bg-white">
        <div className="border-b border-[#E2E8E4] px-5 py-3.5">
          <h3 className="text-sm font-bold text-[#1E2923]">الحسابات المسجّلة</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-right text-xs">
            <thead>
              <tr className="border-b border-[#E2E8E4] bg-[#F5F7F5] text-[#64746C]">
                <th className="px-4 py-3 font-semibold">الاسم الكامل</th>
                <th className="px-3 py-3 font-semibold">اسم المستخدم</th>
                <th className="px-3 py-3 font-semibold">الدور</th>
                <th className="px-3 py-3 font-semibold">الفرع المعيّن</th>
                <th className="px-3 py-3 font-semibold">الحالة</th>
                <th className="px-3 py-3 font-semibold">آخر تسجيل دخول</th>
                <th className="px-4 py-3 font-semibold">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#64746C]">
                    جاري تحميل قائمة الموظفين...
                  </td>
                </tr>
              ) : employees.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#64746C]">
                    لا توجد حسابات موظفين بعد.
                  </td>
                </tr>
              ) : (
                employees.map((emp) => {
                  const isSelf = emp.uid === profile?.uid;
                  return (
                    <tr key={emp.uid} className="hover:bg-[#F5F7F5]/70">
                      <td className="px-4 py-3 font-semibold text-[#1E2923]">{emp.fullName}</td>
                      <td className="px-3 py-3 font-mono text-[#1E2923]" dir="ltr">
                        @{emp.username}
                      </td>
                      <td className="px-3 py-3 font-medium text-[#123D2C]">{ROLE_LABELS[emp.role]}</td>
                      <td className="px-3 py-3 text-[#1E2923]">{emp.branchName || 'الإدارة العامة'}</td>
                      <td className="px-3 py-3">
                        <ActiveStatusText status={emp.accountStatus} />
                      </td>
                      <td className="px-3 py-3 font-mono text-[#64746C]">
                        {formatRiyadhDateTime(emp.lastLoginAt || emp.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEdit(emp)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#E2E8E4] px-2.5 py-1 text-xs font-medium text-[#1E2923] hover:bg-[#F5F7F5]"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>تعديل</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(emp);
                              setNewPassword('');
                            }}
                            title="تعيين كلمة مرور جديدة للموظف"
                            className="inline-flex items-center gap-1 rounded-md border border-[#E2E8E4] px-2.5 py-1 text-xs font-medium text-[#1D5B40] hover:bg-[#F5F7F5]"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>كلمة المرور</span>
                          </button>
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => setStatusTarget(emp)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium ${
                                emp.accountStatus === 'active'
                                  ? 'border-[#DC3545]/30 text-[#DC3545] hover:bg-[#DC3545]/5'
                                  : 'border-[#198754]/30 text-[#198754] hover:bg-[#198754]/5'
                              }`}
                            >
                              <Power className="h-3.5 w-3.5" />
                              <span>{emp.accountStatus === 'active' ? 'تعطيل' : 'تفعيل'}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Create Employee Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#123D2C]/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreate}
            className="w-full max-w-lg space-y-4 rounded-xl border border-[#E2E8E4] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E2E8E4] pb-3">
              <h3 className="text-base font-bold text-[#1E2923]">إضافة موظف جديد</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1 text-[#64746C] hover:bg-[#F5F7F5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">الاسم الكامل</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="أحمد العتيبي"
                  className="w-full rounded-lg border border-[#E2E8E4] px-3 py-2 text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">اسم المستخدم</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  minLength={2}
                  maxLength={60}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="branch01"
                  className="w-full rounded-lg border border-[#E2E8E4] px-3 py-2 text-left font-mono text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
                />
              </div>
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
                  className="w-full rounded-lg border border-[#E2E8E4] py-2 pl-3 pr-9 text-left font-mono text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">الصلاحية / الدور</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full rounded-lg border border-[#E2E8E4] bg-white px-3 py-2 text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
                >
                  <option value="employee">الموظف (employee)</option>
                  <option value="branch">موظف الفرع (branch)</option>
                  <option value="admin">المدير (admin)</option>
                </select>
              </div>
              {role !== 'admin' && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">الفرع المعيّن</label>
                  <select
                    required
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full rounded-lg border border-[#E2E8E4] bg-white px-3 py-2 text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
                  >
                    <option value="">اختر الفرع...</option>
                    {branches
                      .filter((b) => b.status === 'active')
                      .map((b) => (
                        <option key={b.branchId} value={b.branchId}>
                          {b.branchName}
                        </option>
                      ))}
                  </select>
                </div>
              )}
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
                disabled={busy}
                className="rounded-lg bg-[#123D2C] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1D5B40] disabled:opacity-50"
              >
                {busy ? 'جاري الحفظ...' : 'إضافة الموظف'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Employee Modal */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#123D2C]/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg space-y-4 rounded-xl border border-[#E2E8E4] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E2E8E4] pb-3">
              <h3 className="text-base font-bold text-[#1E2923]">تعديل بيانات وصلاحيات الموظف</h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="rounded-lg p-1 text-[#64746C] hover:bg-[#F5F7F5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">الاسم الكامل</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8E4] px-3 py-2 text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">اسم المستخدم</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8E4] px-3 py-2 text-left font-mono text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">الصلاحية / الدور</label>
                <select
                  value={editRole}
                  disabled={editTarget.uid === profile?.uid}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="w-full rounded-lg border border-[#E2E8E4] bg-white px-3 py-2 text-sm text-[#1E2923] disabled:bg-[#F5F7F5]"
                >
                  <option value="employee">الموظف (employee)</option>
                  <option value="branch">موظف الفرع (branch)</option>
                  <option value="admin">المدير (admin)</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">حالة الحساب</label>
                <select
                  value={editStatus}
                  disabled={editTarget.uid === profile?.uid}
                  onChange={(e) => setEditStatus(e.target.value as AccountStatus)}
                  className="w-full rounded-lg border border-[#E2E8E4] bg-white px-3 py-2 text-sm text-[#1E2923] disabled:bg-[#F5F7F5]"
                >
                  <option value="active">نشط</option>
                  <option value="inactive">موقوف (معطّل)</option>
                </select>
              </div>
            </div>

            {editRole !== 'admin' && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">الفرع المعيّن</label>
                <select
                  required
                  value={editBranchId}
                  onChange={(e) => setEditBranchId(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8E4] bg-white px-3 py-2 text-sm text-[#1E2923]"
                >
                  <option value="">اختر الفرع...</option>
                  {branches.map((b) => (
                    <option key={b.branchId} value={b.branchId}>
                      {b.branchName} {b.status === 'inactive' ? '(موقوف)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 border-t border-[#E2E8E4] pt-4">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="rounded-lg border border-[#E2E8E4] px-4 py-2 text-xs font-medium text-[#1E2923] hover:bg-[#F5F7F5]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#123D2C] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1D5B40] disabled:opacity-50"
              >
                {busy ? 'جاري التحديث...' : 'حفظ التغييرات'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Direct Admin Password Reset Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#123D2C]/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handlePasswordReset}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#E2E8E4] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E2E8E4] pb-3">
              <h3 className="text-base font-bold text-[#1E2923]">تعيين كلمة مرور جديدة</h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-lg p-1 text-[#64746C] hover:bg-[#F5F7F5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs leading-relaxed text-[#64746C]">
              تعيين كلمة مرور جديدة للحساب{' '}
              <strong className="text-[#1E2923]">{resetTarget.fullName}</strong> (
              <span className="font-mono" dir="ltr">
                @{resetTarget.username}
              </span>
              ). سيتم إنهاء الجلسات النشطة الحالية فوراً.
            </p>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#1E2923]">كلمة المرور الجديدة</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64746C]" />
                <input
                  type="password"
                  required
                  dir="ltr"
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="6 أحرف على الأقل"
                  className="w-full rounded-lg border border-[#E2E8E4] py-2 pl-3 pr-9 text-left font-mono text-sm text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[#E2E8E4] pt-4">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-lg border border-[#E2E8E4] px-4 py-2 text-xs font-medium text-[#1E2923] hover:bg-[#F5F7F5]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#123D2C] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1D5B40] disabled:opacity-50"
              >
                {busy ? 'جاري التحديث...' : 'حفظ كلمة المرور'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quick Activate/Deactivate Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={statusTarget?.accountStatus === 'active' ? 'تأكيد تعطيل الحساب' : 'تأكيد إعادة تفعيل الحساب'}
        description={
          statusTarget?.accountStatus === 'active'
            ? `سيتم تعطيل حساب "${statusTarget.fullName}" (@${statusTarget.username}) فوراً وإيقاف تسجيل دخوله عبر Firebase Authentication.`
            : `سيتم إعادة تفعيل حساب "${statusTarget?.fullName}" (@${statusTarget?.username}) ليتمكن من تسجيل الدخول مجدداً.`
        }
        confirmLabel={statusTarget?.accountStatus === 'active' ? 'تعطيل الحساب' : 'إعادة التفعيل'}
        variant={statusTarget?.accountStatus === 'active' ? 'danger' : 'primary'}
        loading={busy}
        onConfirm={() => void handleConfirmStatusToggle()}
        onCancel={() => setStatusTarget(null)}
      />
    </div>
  );
}
