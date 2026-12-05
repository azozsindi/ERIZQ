import React, { useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Power,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { ActiveStatusText } from '../components/common/StatusLabel';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { createBranch, deleteBranch, fetchBranchesForUser, updateBranch } from '../services/branchService';
import {
  createEmployeeAccount,
  CurrentPasswordRequiredError,
  deleteEmployeeAccount,
  fetchAllEmployees,
  isUsernameTaken,
  resetEmployeePassword,
  updateEmployeeProfile,
} from '../services/employeeService';
import { parseArabicError } from '../services/firestoreError';
import { AccountStatus, Branch, UserProfile, UserRole } from '../types/erizq';
import { formatRiyadhDateTime } from '../utils/finance';

export function EmployeeManagement() {
  const { profile } = useAuth();
  const { notify } = useToast();

  const [accounts, setAccounts] = useState<UserProfile[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Create branch user modal (choose existing branch or enter new branch)
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedCreateBranchId, setSelectedCreateBranchId] = useState<string>('__new__');
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // Edit user modal
  const [editTarget, setEditTarget] = useState<UserProfile | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editCurrentPassword, setEditCurrentPassword] = useState('');
  const [editNeedsCurrentPassword, setEditNeedsCurrentPassword] = useState(false);
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editRole, setEditRole] = useState<UserRole>('branch');
  const [editBranchId, setEditBranchId] = useState('');
  const [editStatus, setEditStatus] = useState<AccountStatus>('active');

  // Password reset modal
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetCurrentPassword, setResetCurrentPassword] = useState('');
  const [resetNeedsCurrentPassword, setResetNeedsCurrentPassword] = useState(false);

  // Quick activate/deactivate confirmation
  const [statusTarget, setStatusTarget] = useState<UserProfile | null>(null);

  // Permanent delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<UserProfile | null>(null);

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
      notify('error', 'تعذر تحميل حسابات المستخدمين', parseArabicError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  const branchById = useMemo(() => {
    const map = new Map<string, Branch>();
    branches.forEach((b) => map.set(b.branchId, b));
    return map;
  }, [branches]);

  const branchesWithoutAccount = useMemo(
    () =>
      branches.filter(
        (b) => !accounts.some((a) => a.branchId === b.branchId && a.role !== 'admin'),
      ),
    [branches, accounts],
  );

  const openCreateModalForBranch = (branch: Branch) => {
    setSelectedCreateBranchId(branch.branchId);
    setBranchName(branch.branchName);
    setBranchCode(branch.branchCode);
    setUsername(branch.branchCode.toLowerCase());
    setPassword('');
    setCreateOpen(true);
  };

  const openCreateModal = () => {
    const unassignedBranch = branchesWithoutAccount[0];
    if (unassignedBranch) {
      openCreateModalForBranch(unassignedBranch);
      return;
    }
    if (branches.length > 0) {
      setSelectedCreateBranchId(branches[0].branchId);
      setBranchName(branches[0].branchName);
      setBranchCode(branches[0].branchCode);
      setUsername('');
    } else {
      setSelectedCreateBranchId('__new__');
      setBranchName('');
      setBranchCode('');
      setUsername('');
    }
    setPassword('');
    setCreateOpen(true);
  };

  const openEditModal = (acc: UserProfile) => {
    setEditTarget(acc);
    setEditFullName(acc.fullName);
    setEditUsername(acc.username);
    setEditPassword('');
    setEditCurrentPassword('');
    setEditNeedsCurrentPassword(false);
    setShowEditPassword(false);
    setEditRole(acc.role);
    setEditBranchId(acc.branchId || (branches[0]?.branchId ?? ''));
    setEditStatus(acc.accountStatus);
  };

  const handleCreateBranchUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || busy) return;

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

    let targetBranch =
      selectedCreateBranchId !== '__new__' ? branchById.get(selectedCreateBranchId) : undefined;

    if (!targetBranch) {
      const cleanName = branchName.trim();
      if (cleanName.length < 2) {
        notify('warning', 'اسم الفرع قصير', 'أدخل اسم الفرع (حرفين على الأقل).');
        return;
      }
    }

    setBusy(true);
    try {
      const taken = await isUsernameTaken(cleanUsername);
      if (taken) {
        notify('error', 'اسم المستخدم مستخدم مسبقاً', 'اختر اسم مستخدم آخر لهذا الحساب.');
        return;
      }

      let newlyCreatedBranch: Branch | null = null;
      if (!targetBranch) {
        const cleanName = branchName.trim();
        const rawCode = (branchCode.trim() || cleanUsername)
          .replace(/[^a-zA-Z0-9_-]/g, '')
          .toUpperCase()
          .slice(0, 26);
        const safeCode = rawCode.length >= 2 ? rawCode : `BR_${Date.now().toString().slice(-4)}`;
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
        newlyCreatedBranch = targetBranch;
      }

      let res;
      try {
        res = await createEmployeeAccount(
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
      } catch (accountErr) {
        if (newlyCreatedBranch) {
          try {
            await deleteBranch(newlyCreatedBranch, profile);
          } catch {
            // ignore rollback error
          }
        }
        throw accountErr;
      }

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

      notify(
        'success',
        `تم إنشاء حساب فرع "${targetBranch.branchName}" بنجاح`,
        `اسم المستخدم: ${cleanUsername}`,
      );
      setCreateOpen(false);
      setBranchName('');
      setBranchCode('');
      setUsername('');
      setPassword('');
      await loadData();
    } catch (err) {
      notify('error', 'تعذر إنشاء حساب الفرع', parseArabicError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !editTarget || busy) return;

    const cleanName = editFullName.trim();
    const cleanUsername = editUsername.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const cleanPassword = editPassword.trim();

    if (cleanName.length < 2) {
      notify('warning', 'الاسم قصير', 'أدخل اسماً من حرفين على الأقل.');
      return;
    }
    if (cleanUsername.length < 2) {
      notify('warning', 'اسم المستخدم غير صالح', 'يجب أن يحتوي اسم المستخدم على حرفين إنجليزيين على الأقل.');
      return;
    }
    if (cleanPassword && cleanPassword.length < 6) {
      notify('warning', 'كلمة المرور قصيرة', 'يجب أن تكون كلمة المرور الجديدة 6 أحرف على الأقل.');
      return;
    }

    const selectedBranch = editRole === 'admin' ? undefined : branchById.get(editBranchId);
    if (editRole !== 'admin' && !selectedBranch) {
      notify('warning', 'اختر الفرع', 'يرجى تحديد الفرع المرتبط بهذا المستخدم.');
      return;
    }

    setBusy(true);
    try {
      if (cleanUsername !== editTarget.username) {
        const taken = await isUsernameTaken(cleanUsername);
        if (taken) {
          notify('error', 'اسم المستخدم مستخدم مسبقاً', 'اختر اسم مستخدم آخر.');
          return;
        }
      }

      const nextBranchId = editRole === 'admin' ? '' : selectedBranch!.branchId;
      const nextBranchName = editRole === 'admin' ? 'الإدارة العامة' : selectedBranch!.branchName;

      const updated = await updateEmployeeProfile(
        editTarget,
        {
          fullName: cleanName,
          username: cleanUsername,
          role: editRole,
          branchId: nextBranchId,
          branchName: nextBranchName,
          accountStatus: editStatus,
          ...(cleanPassword ? { newPassword: cleanPassword } : {}),
          ...(editCurrentPassword.trim() ? { currentPassword: editCurrentPassword.trim() } : {}),
        },
        profile,
      );

      // Sync branch manager reference if branch or UID changed
      if (selectedBranch && (selectedBranch.managerId !== updated.uid || selectedBranch.managerName !== `@${cleanUsername}`)) {
        try {
          await updateBranch(
            selectedBranch,
            {
              branchName: selectedBranch.branchName,
              branchCode: selectedBranch.branchCode,
              location: selectedBranch.location || 'المملكة العربية السعودية',
              managerId: updated.uid,
              managerName: `@${cleanUsername}`,
              operatingDays: selectedBranch.operatingDays?.length
                ? selectedBranch.operatingDays
                : [0, 1, 2, 3, 4, 5, 6],
              status: selectedBranch.status,
            },
            profile,
          );
        } catch {
          // non-blocking
        }
      }

      notify(
        'success',
        'تم تحديث بيانات المستخدم بنجاح',
        `${cleanName} (@${cleanUsername})${cleanPassword ? ' · تم تحديث كلمة المرور' : ''}`,
      );
      setEditTarget(null);
      setEditPassword('');
      setEditCurrentPassword('');
      setEditNeedsCurrentPassword(false);
      await loadData();
    } catch (err) {
      if (err instanceof CurrentPasswordRequiredError) {
        setEditNeedsCurrentPassword(true);
        notify('info', 'تأكيد كلمة المرور الحالية', err.message);
        return;
      }
      notify('error', 'تعذر تحديث بيانات المستخدم', parseArabicError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!profile || !deleteTarget || busy) return;
    setBusy(true);
    try {
      await deleteEmployeeAccount(deleteTarget, profile);
      notify(
        'success',
        'تم حذف المستخدم بنجاح',
        `تم حذف حساب @${deleteTarget.username} مع الاحتفاظ بكافة التقارير السابقة.`,
      );
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      notify('error', 'تعذر حذف المستخدم', parseArabicError(err));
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
      await resetEmployeePassword(
        resetTarget,
        newPassword,
        resetCurrentPassword.trim() || undefined,
      );
      notify('success', 'تم تحديث كلمة المرور بنجاح', `حساب @${resetTarget.username}`);
      setResetTarget(null);
      setNewPassword('');
      setResetCurrentPassword('');
      setResetNeedsCurrentPassword(false);
    } catch (err) {
      if (err instanceof CurrentPasswordRequiredError) {
        setResetNeedsCurrentPassword(true);
        notify('info', 'تأكيد كلمة المرور الحالية', err.message);
        return;
      }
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
          <h2 className="text-base font-bold text-[#161513]">حسابات الفروع والمستخدمين</h2>
          <p className="mt-1 text-xs text-[#6E6A63]">
            إضافة وتعديل وحذف حسابات المستخدمين وربط كل حساب بفرعه · الإجمالي: {accounts.length} · نشط: {activeCount}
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
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-lg bg-[#111111] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#262421] whitespace-nowrap"
          >
            <UserPlus className="h-4 w-4" />
            <span>إضافة مستخدم فرع</span>
          </button>
        </div>
      </div>

      {/* Branches without linked login accounts yet */}
      {!loading && branchesWithoutAccount.length > 0 && (
        <section className="rounded-2xl border border-[#C6B697]/70 bg-[#FAF7F0] p-4 sm:p-5">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-[#161513]">
              فروع بدون حساب دخول حتى الآن ({branchesWithoutAccount.length})
            </h3>
            <p className="mt-0.5 text-xs text-[#6E6A63]">
              هذه الفروع مسجّلة في «الفروع والحسابات» لكن لم يُربط لها حساب دخول بعد. اضغط على «إنشاء حساب دخول» لكل فرع لتفعيله.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {branchesWithoutAccount.map((b) => (
              <div
                key={b.branchId}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#E6E3DC] bg-white px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-[#161513]">{b.branchName}</p>
                  <p className="mt-0.5 font-mono text-[11px] font-semibold text-[#8F7748]" dir="ltr">
                    {b.branchCode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openCreateModalForBranch(b)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#111111] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#262421]"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>إنشاء حساب دخول</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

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
              const linkedBranch = acc.branchId ? branchById.get(acc.branchId) : undefined;
              return (
                <div key={acc.uid} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#161513]">
                        {acc.fullName}
                      </p>
                      <p className="mt-0.5 text-xs text-[#6E6A63]">
                        <span className="font-mono font-semibold text-[#111111]" dir="ltr">
                          @{acc.username}
                        </span>
                        {' · '}
                        {isAdminAcc
                          ? 'المدير (أدمن)'
                          : linkedBranch
                            ? `${linkedBranch.branchCode} — ${linkedBranch.branchName}`
                            : acc.branchName || 'حساب فرع'}
                      </p>
                    </div>
                    <ActiveStatusText status={acc.accountStatus} />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(acc)}
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#E6E3DC] bg-[#F6F5F2] px-3 py-2 text-xs font-semibold text-[#161513]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResetTarget(acc);
                        setNewPassword('');
                        setResetCurrentPassword('');
                        setResetNeedsCurrentPassword(false);
                      }}
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#E6E3DC] px-3 py-2 text-xs font-medium text-[#161513]"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>كلمة المرور</span>
                    </button>
                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => setStatusTarget(acc)}
                        className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${
                          acc.accountStatus === 'active'
                            ? 'border-[#B45309]/30 text-[#B45309]'
                            : 'border-[#15803D]/30 text-[#15803D]'
                        }`}
                      >
                        <Power className="h-3.5 w-3.5" />
                        <span>{acc.accountStatus === 'active' ? 'تعطيل' : 'تفعيل'}</span>
                      </button>
                    )}
                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(acc)}
                        className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#B91C1C]/30 bg-[#B91C1C]/5 px-3 py-2 text-xs font-semibold text-[#B91C1C]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>حذف</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table (md+) */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[860px] text-right text-xs">
            <thead>
              <tr className="border-b border-[#E6E3DC] bg-[#F6F5F2] text-[#6E6A63]">
                <th className="px-4 py-3 font-semibold">الاسم</th>
                <th className="px-3 py-3 font-semibold">اسم المستخدم</th>
                <th className="px-3 py-3 font-semibold">الفرع</th>
                <th className="px-3 py-3 font-semibold">الصلاحية</th>
                <th className="px-3 py-3 font-semibold">الحالة</th>
                <th className="px-3 py-3 font-semibold">آخر دخول</th>
                <th className="px-4 py-3 font-semibold">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E3DC]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#6E6A63]">
                    جاري تحميل الحسابات...
                  </td>
                </tr>
              ) : accounts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#6E6A63]">
                    لا توجد حسابات بعد.
                  </td>
                </tr>
              ) : (
                accounts.map((acc) => {
                  const isSelf = acc.uid === profile?.uid;
                  const isAdminAcc = acc.role === 'admin';
                  const linkedBranch = acc.branchId ? branchById.get(acc.branchId) : undefined;
                  return (
                    <tr key={acc.uid} className="hover:bg-[#F6F5F2]/70">
                      <td className="px-4 py-3 font-semibold text-[#161513]">{acc.fullName}</td>
                      <td className="px-3 py-3 font-mono font-semibold text-[#111111]" dir="ltr">
                        @{acc.username}
                      </td>
                      <td className="px-3 py-3 text-[#161513]">
                        {isAdminAcc ? (
                          <span className="text-[#6E6A63]">الإدارة العامة</span>
                        ) : linkedBranch ? (
                          <span>
                            <span className="font-mono font-bold text-[#8F7748]" dir="ltr">
                              {linkedBranch.branchCode}
                            </span>{' '}
                            · {linkedBranch.branchName}
                          </span>
                        ) : (
                          acc.branchName || '—'
                        )}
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
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(acc)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#E6E3DC] bg-white px-2.5 py-1 text-xs font-semibold text-[#161513] hover:bg-[#F6F5F2] whitespace-nowrap"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>تعديل</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(acc);
                              setNewPassword('');
                              setResetCurrentPassword('');
                              setResetNeedsCurrentPassword(false);
                            }}
                            title="تعيين كلمة مرور جديدة"
                            className="inline-flex items-center gap-1 rounded-md border border-[#E6E3DC] px-2.5 py-1 text-xs font-medium text-[#262421] hover:bg-[#F6F5F2] whitespace-nowrap"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>كلمة المرور</span>
                          </button>
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => setStatusTarget(acc)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                                acc.accountStatus === 'active'
                                  ? 'border-[#B45309]/30 text-[#B45309] hover:bg-[#B45309]/5'
                                  : 'border-[#15803D]/30 text-[#15803D] hover:bg-[#15803D]/5'
                              }`}
                            >
                              <Power className="h-3.5 w-3.5" />
                              <span>{acc.accountStatus === 'active' ? 'تعطيل' : 'تفعيل'}</span>
                            </button>
                          )}
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(acc)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#B91C1C]/30 px-2.5 py-1 text-xs font-semibold text-[#B91C1C] hover:bg-[#B91C1C]/5 whitespace-nowrap"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>حذف</span>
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

      {/* Create Branch User Modal */}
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
              <h3 className="text-base font-bold text-[#161513]">إضافة مستخدم فرع</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1 text-[#6E6A63] hover:bg-[#F6F5F2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">الفرع</label>
              <select
                value={selectedCreateBranchId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedCreateBranchId(val);
                  const found = branchById.get(val);
                  if (found) {
                    setBranchName(found.branchName);
                    setBranchCode(found.branchCode);
                    setUsername(found.branchCode.toLowerCase());
                  } else {
                    setBranchName('');
                    setBranchCode('');
                    setUsername('');
                  }
                }}
                className="w-full rounded-lg border border-[#E6E3DC] bg-white px-3 py-2.5 text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
              >
                {branches.map((b) => (
                  <option key={b.branchId} value={b.branchId}>
                    {b.branchCode} — {b.branchName}
                  </option>
                ))}
                <option value="__new__">+ إنشاء فرع جديد</option>
              </select>
            </div>

            {selectedCreateBranchId === '__new__' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-1">
                  <label className="mb-1.5 block text-xs font-semibold text-[#161513]">رمز الفرع</label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    minLength={2}
                    maxLength={20}
                    value={branchCode}
                    onChange={(e) => {
                      const up = e.target.value.toUpperCase();
                      setBranchCode(up);
                      setUsername(up.toLowerCase());
                    }}
                    placeholder="RSM"
                    className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2.5 text-left font-mono text-sm uppercase text-[#161513] focus:border-[#111111] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-semibold text-[#161513]">اسم الفرع الجديد</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    placeholder="مثال: رد سي مول"
                    className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2.5 text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                يوزر الدخول (نفس رمز الفرع)
              </label>
              <input
                type="text"
                required
                dir="ltr"
                minLength={2}
                maxLength={60}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="TH"
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2.5 text-left font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">كلمة المرور</label>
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
                {busy ? 'جاري الإنشاء...' : 'حفظ الحساب'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit User Modal */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111111]/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEditUser}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E6E3DC] pb-3">
              <h3 className="text-base font-bold text-[#161513]">تعديل بيانات المستخدم</h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="rounded-lg p-1 text-[#6E6A63] hover:bg-[#F6F5F2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">الاسم الظاهر</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={editFullName}
                onChange={(e) => setEditFullName(e.target.value)}
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2.5 text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">اسم المستخدم</label>
              <input
                type="text"
                required
                dir="ltr"
                minLength={2}
                maxLength={60}
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2.5 text-left font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>

            {editNeedsCurrentPassword && (
              <div className="rounded-lg border border-[#C6B697]/60 bg-[#F6F5F2] p-3">
                <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                  كلمة المرور الحالية للحساب (للتأكيد)
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
                  <input
                    type="password"
                    required
                    autoFocus
                    dir="ltr"
                    value={editCurrentPassword}
                    onChange={(e) => setEditCurrentPassword(e.target.value)}
                    placeholder="أدخل كلمة المرور الحالية"
                    className="w-full rounded-lg border border-[#C6B697] bg-white py-2.5 pl-3 pr-9 text-left font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                كلمة المرور الجديدة (اتركها فارغة للإبقاء على الحالية)
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
                <input
                  type={showEditPassword ? 'text' : 'password'}
                  dir="ltr"
                  minLength={6}
                  maxLength={128}
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="6 أحرف على الأقل"
                  className="w-full rounded-lg border border-[#E6E3DC] py-2.5 pl-10 pr-9 text-left font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowEditPassword((v) => !v)}
                  aria-label={showEditPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute left-2 top-1/2 -translate-y-1/2 rounded p-1 text-[#6E6A63] hover:text-[#161513]"
                >
                  {showEditPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#6E6A63]">
                عند تغيير اسم المستخدم أدخل كلمة المرور الجديدة معه ليتم تفعيل الدخول فوراً.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#161513]">الصلاحية</label>
                <select
                  value={editRole}
                  disabled={editTarget.uid === profile?.uid}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="w-full rounded-lg border border-[#E6E3DC] bg-white px-3 py-2.5 text-xs text-[#161513] focus:border-[#111111] focus:outline-none disabled:opacity-60"
                >
                  <option value="branch">حساب فرع</option>
                  <option value="employee">موظف فرع</option>
                  <option value="admin">مدير النظام (أدمن)</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#161513]">حالة الحساب</label>
                <select
                  value={editStatus}
                  disabled={editTarget.uid === profile?.uid}
                  onChange={(e) => setEditStatus(e.target.value as AccountStatus)}
                  className="w-full rounded-lg border border-[#E6E3DC] bg-white px-3 py-2.5 text-xs text-[#161513] focus:border-[#111111] focus:outline-none disabled:opacity-60"
                >
                  <option value="active">نشط</option>
                  <option value="inactive">معطّل</option>
                </select>
              </div>
            </div>

            {editRole !== 'admin' && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#161513]">الفرع المرتبط</label>
                <select
                  required
                  value={editBranchId}
                  onChange={(e) => setEditBranchId(e.target.value)}
                  className="w-full rounded-lg border border-[#E6E3DC] bg-white px-3 py-2.5 text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
                >
                  <option value="">اختر الفرع...</option>
                  {branches.map((b) => (
                    <option key={b.branchId} value={b.branchId}>
                      {b.branchCode} — {b.branchName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 border-t border-[#E6E3DC] pt-4">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="rounded-lg border border-[#E6E3DC] px-4 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#111111] px-5 py-2 text-xs font-semibold text-white hover:bg-[#262421] disabled:opacity-50"
              >
                {busy ? 'جاري الحفظ...' : 'حفظ التعديلات'}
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

            {resetNeedsCurrentPassword && (
              <div className="rounded-lg border border-[#C6B697]/60 bg-[#F6F5F2] p-3">
                <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                  كلمة المرور الحالية للحساب (للتأكيد)
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
                  <input
                    type="password"
                    required
                    autoFocus
                    dir="ltr"
                    value={resetCurrentPassword}
                    onChange={(e) => setResetCurrentPassword(e.target.value)}
                    placeholder="أدخل كلمة المرور الحالية"
                    className="w-full rounded-lg border border-[#C6B697] bg-white py-2 pl-3 pr-9 text-left font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
                  />
                </div>
              </div>
            )}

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
            ? `سيتم تعطيل حساب "${statusTarget.fullName}" (@${statusTarget.username}) وإيقاف تسجيل دخوله.`
            : `سيتم إعادة تفعيل حساب "${statusTarget?.fullName}" (@${statusTarget?.username}) ليتمكن من تسجيل الدخول مجدداً.`
        }
        confirmLabel={statusTarget?.accountStatus === 'active' ? 'تعطيل الحساب' : 'إعادة التفعيل'}
        variant={statusTarget?.accountStatus === 'active' ? 'danger' : 'primary'}
        loading={busy}
        onConfirm={() => void handleConfirmStatusToggle()}
        onCancel={() => setStatusTarget(null)}
      />

      {/* Permanent Delete User Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="تأكيد حذف المستخدم نهائياً"
        description={
          deleteTarget
            ? `هل أنت متأكد من حذف حساب "${deleteTarget.fullName}" (@${deleteTarget.username})؟ لن يتمكن من تسجيل الدخول مجدداً، مع الاحتفاظ بجميع تقارير المبيعات التاريخية.`
            : ''
        }
        confirmLabel="حذف المستخدم"
        variant="danger"
        loading={busy}
        onConfirm={() => void handleConfirmDeleteUser()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
