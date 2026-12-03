import React, { useEffect, useState } from 'react';
import {
  Copy,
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
import { createBranch, fetchBranchesForUser, updateBranch } from '../services/branchService';
import {
  createEmployeeAccount,
  fetchAllEmployees,
  isUsernameTaken,
  resetEmployeePassword,
  updateEmployeeProfile,
} from '../services/employeeService';
import { parseArabicError } from '../services/firestoreError';
import { AccountStatus, Branch, UserProfile } from '../types/erizq';
import { formatRiyadhDateTime } from '../utils/finance';

export function EmployeeManagement() {
  const { profile } = useAuth();
  const { notify } = useToast();

  const [accounts, setAccounts] = useState<UserProfile[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Create branch + user modal (Branch Name + Username + Password only)
  const [createOpen, setCreateOpen] = useState(false);
  const [branchName, setBranchName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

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
      setAccounts(empList);
      setBranches(brList);
    } catch (err) {
      notify('error', 'تعذر تحميل حسابات الفروع', parseArabicError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  const handleCreateBranchUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || busy) return;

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

    setBusy(true);
    try {
      const taken = await isUsernameTaken(cleanUsername);
      if (taken) {
        notify('error', 'اسم المستخدم مستخدم مسبقاً', 'اختر اسم مستخدم آخر لهذا الفرع.');
        return;
      }

      // Reuse existing branch with same exact name if it has no linked user, otherwise create a new branch
      const existingBranch = branches.find(
        (b) =>
          b.branchName.trim() === cleanName &&
          !accounts.some((a) => a.branchId === b.branchId && a.role !== 'admin'),
      );

      let targetBranch = existingBranch;
      if (!targetBranch) {
        const derivedCode =
          cleanUsername.replace(/[^a-z0-9_-]/gi, '_').toUpperCase().slice(0, 26) ||
          `BR_${Date.now().toString().slice(-5)}`;
        const safeCode = derivedCode.length >= 2 ? derivedCode : `BR_${derivedCode}`;
        targetBranch = await createBranch(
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
      }

      const res = await createEmployeeAccount(
        {
          fullName: targetBranch.branchName,
          username: cleanUsername,
          password: cleanPassword,
          role: 'branch',
          branchId: targetBranch.branchId,
          branchName: targetBranch.branchName,
        },
        profile,
      );

      await updateBranch(
        targetBranch,
        {
          branchName: targetBranch.branchName,
          branchCode: targetBranch.branchCode,
          location: targetBranch.location || 'المملكة العربية السعودية',
          managerId: res.uid,
          managerName: `@${cleanUsername}`,
          operatingDays: targetBranch.operatingDays?.length
            ? targetBranch.operatingDays
            : [0, 1, 2, 3, 4, 5, 6],
          status: 'active',
        },
        profile,
      );

      notify('success', `تم إنشاء حساب فرع "${targetBranch.branchName}" بنجاح`, `اسم المستخدم: ${cleanUsername}`);
      setCreateOpen(false);
      setBranchName('');
      setUsername('');
      setPassword('');
      await loadData();
    } catch (err) {
      notify('error', 'تعذر إنشاء حساب الفرع', parseArabicError(err));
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

  const copyBranchPortalLink = async () => {
    const url = `${window.location.origin}/branch`;
    try {
      await navigator.clipboard.writeText(url);
      notify('success', 'تم نسخ رابط بوابة الفروع', url);
    } catch {
      notify('info', 'رابط بوابة الفروع', url);
    }
  };

  const activeCount = accounts.filter((e) => e.accountStatus === 'active').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-xl border border-[#E6E3DC] bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-[#161513]">حسابات الفروع والمدير</h2>
          <p className="mt-1 text-xs text-[#6E6A63]">
            حساب المدير الرئيسي + يوزر مستقل لكل فرع · الإجمالي: {accounts.length} · نشط: {activeCount}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void copyBranchPortalLink()}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E6E3DC] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#111111] hover:bg-[#F6F5F2] whitespace-nowrap"
          >
            <Copy className="h-4 w-4" />
            <span>نسخ رابط بوابة الفروع</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-[#111111] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#262421] whitespace-nowrap"
          >
            <UserPlus className="h-4 w-4" />
            <span>إضافة فرع ويوزر</span>
          </button>
        </div>
      </div>

      {/* Accounts List (Mobile Cards + PC Table) */}
      <section className="overflow-hidden rounded-2xl border border-[#E6E3DC] bg-white">
        <div className="border-b border-[#E6E3DC] px-5 py-3.5">
          <h3 className="text-sm font-bold text-[#161513]">الحسابات المسجّلة</h3>
        </div>

        {/* Mobile Cards (< md) */}
        <div className="divide-y divide-[#E6E3DC] md:hidden">
          {loading ? (
            <div className="px-4 py-8 text-center text-xs text-[#6E6A63]">جاري تحميل الحسابات...</div>
          ) : accounts.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[#6E6A63]">لا توجد حسابات بعد.</div>
          ) : (
            accounts.map((acc) => {
              const isSelf = acc.uid === profile?.uid;
              const isAdminAcc = acc.role === 'admin';
              return (
                <div key={acc.uid} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#161513]">
                        {isAdminAcc ? acc.fullName : acc.branchName || acc.fullName}
                      </p>
                      <p className="mt-0.5 text-xs text-[#6E6A63]">
                        <span className="font-mono font-semibold text-[#111111]" dir="ltr">
                          @{acc.username}
                        </span>{' '}
                        · {isAdminAcc ? 'المدير (أدمن)' : 'حساب فرع'}
                      </p>
                    </div>
                    <ActiveStatusText status={acc.accountStatus} />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => setStatusTarget(acc)}
                        className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${
                          acc.accountStatus === 'active'
                            ? 'border-[#B91C1C]/30 text-[#B91C1C]'
                            : 'border-[#15803D]/30 text-[#15803D]'
                        }`}
                      >
                        <Power className="h-3.5 w-3.5" />
                        <span>{acc.accountStatus === 'active' ? 'تعطيل' : 'تفعيل'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setResetTarget(acc);
                        setNewPassword('');
                      }}
                      className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E6E3DC] px-3 py-2 text-xs font-medium text-[#161513]"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>كلمة المرور</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table (md+) */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[760px] text-right text-xs">
            <thead>
              <tr className="border-b border-[#E6E3DC] bg-[#F6F5F2] text-[#6E6A63]">
                <th className="px-4 py-3 font-semibold">الفرع / الحساب</th>
                <th className="px-3 py-3 font-semibold">اسم المستخدم</th>
                <th className="px-3 py-3 font-semibold">النوع</th>
                <th className="px-3 py-3 font-semibold">الحالة</th>
                <th className="px-3 py-3 font-semibold">آخر تسجيل دخول</th>
                <th className="px-4 py-3 font-semibold">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E3DC]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#6E6A63]">
                    جاري تحميل الحسابات...
                  </td>
                </tr>
              ) : accounts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#6E6A63]">
                    لا توجد حسابات بعد.
                  </td>
                </tr>
              ) : (
                accounts.map((acc) => {
                  const isSelf = acc.uid === profile?.uid;
                  const isAdminAcc = acc.role === 'admin';
                  return (
                    <tr key={acc.uid} className="hover:bg-[#F6F5F2]/70">
                      <td className="px-4 py-3 font-semibold text-[#161513]">
                        {isAdminAcc ? acc.fullName : acc.branchName || acc.fullName}
                      </td>
                      <td className="px-3 py-3 font-mono font-semibold text-[#111111]" dir="ltr">
                        @{acc.username}
                      </td>
                      <td className="px-3 py-3 font-medium text-[#262421]">
                        {isAdminAcc ? 'المدير (أدمن)' : 'حساب فرع'}
                      </td>
                      <td className="px-3 py-3">
                        <ActiveStatusText status={acc.accountStatus} />
                      </td>
                      <td className="px-3 py-3 font-mono text-[#6E6A63]">
                        {formatRiyadhDateTime(acc.lastLoginAt || acc.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => setStatusTarget(acc)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium ${
                                acc.accountStatus === 'active'
                                  ? 'border-[#B91C1C]/30 text-[#B91C1C] hover:bg-[#B91C1C]/5'
                                  : 'border-[#15803D]/30 text-[#15803D] hover:bg-[#15803D]/5'
                              }`}
                            >
                              <Power className="h-3.5 w-3.5" />
                              <span>{acc.accountStatus === 'active' ? 'تعطيل' : 'تفعيل'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(acc);
                              setNewPassword('');
                            }}
                            title="تعيين كلمة مرور جديدة"
                            className="inline-flex items-center gap-1 rounded-md border border-[#E6E3DC] px-2.5 py-1 text-xs font-medium text-[#262421] hover:bg-[#F6F5F2]"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>كلمة المرور</span>
                          </button>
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

      {/* Create Branch + User Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111111]/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateBranchUser}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E6E3DC] pb-3">
              <h3 className="text-base font-bold text-[#161513]">إضافة فرع جديد مع يوزر</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1 text-[#6E6A63] hover:bg-[#F6F5F2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">اسم الفرع</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="مثال: فرع العرب مول"
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2.5 text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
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
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2.5 text-left font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">كلمة المرور للفرع</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
                <input
                  type="password"
                  required
                  dir="ltr"
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="6 أحرف على الأقل"
                  className="w-full rounded-lg border border-[#E6E3DC] py-2.5 pl-3 pr-9 text-left font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[#E6E3DC] pt-4">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg border border-[#E6E3DC] px-4 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#111111] px-5 py-2 text-xs font-semibold text-white hover:bg-[#262421] disabled:opacity-50"
              >
                {busy ? 'جاري الإنشاء...' : 'حفظ الفرع واليوزر'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Password Reset Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111111]/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handlePasswordReset}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E6E3DC] pb-3">
              <h3 className="text-base font-bold text-[#161513]">تعيين كلمة مرور جديدة</h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-lg p-1 text-[#6E6A63] hover:bg-[#F6F5F2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs leading-relaxed text-[#6E6A63]">
              تعيين كلمة مرور جديدة لحساب{' '}
              <strong className="text-[#161513]">{resetTarget.branchName || resetTarget.fullName}</strong> (
              <span className="font-mono" dir="ltr">
                @{resetTarget.username}
              </span>
              ).
            </p>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">كلمة المرور الجديدة</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
                <input
                  type="password"
                  required
                  dir="ltr"
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="6 أحرف على الأقل"
                  className="w-full rounded-lg border border-[#E6E3DC] py-2 pl-3 pr-9 text-left font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[#E6E3DC] pt-4">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-lg border border-[#E6E3DC] px-4 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#111111] px-5 py-2 text-xs font-semibold text-white hover:bg-[#262421] disabled:opacity-50"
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
            ? `سيتم تعطيل حساب "${statusTarget.branchName || statusTarget.fullName}" (@${statusTarget.username}) وإيقاف تسجيل دخوله.`
            : `سيتم إعادة تفعيل حساب "${statusTarget?.branchName || statusTarget?.fullName}" (@${statusTarget?.username}) ليتمكن من تسجيل الدخول مجدداً.`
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
