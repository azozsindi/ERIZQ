import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Plus,
  Power,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { ActiveStatusText } from '../components/common/StatusLabel';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import {
  createBranch,
  deleteBranch,
  fetchBranchesForUser,
  toggleBranchStatus,
  updateBranch,
} from '../services/branchService';
import {
  createEmployeeAccount,
  deleteEmployeeAccount,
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
  const { lang, bi } = useLanguage();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchAccounts, setBranchAccounts] = useState<UserProfile[]>([]);
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [attachAccountBranch, setAttachAccountBranch] = useState<Branch | null>(null);
  const [saving, setSaving] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<Branch | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Branch | null>(null);

  // Branch form fields
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const loadData = async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const [brList, accList, repList] = await Promise.all([
        fetchBranchesForUser(profile),
        fetchAllEmployees(),
        fetchReportsForUser(profile, { maxResults: 500 }),
      ]);
      setBranches(brList);
      setBranchAccounts(accList);
      setReports(repList);
    } catch (err) {
      notify(
        'error',
        bi('تعذر تحميل بيانات الفروع', 'Failed to load branches'),
        parseArabicError(err),
      );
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
    branches.forEach((branch) => {
      const linked = branchAccounts.filter(
        (acc) => acc.role !== 'admin' && acc.branchId === branch.branchId,
      );
      if (linked.length === 0) return;
      const codeLower = branch.branchCode.trim().toLowerCase();
      const preferred =
        linked.find((u) => u.accountStatus === 'active' && u.username === codeLower) ||
        linked.find((u) => u.accountStatus === 'active' && u.uid === branch.managerId) ||
        linked.find((u) => u.accountStatus === 'active') ||
        linked.find((u) => u.username === codeLower) ||
        linked.find((u) => u.uid === branch.managerId) ||
        linked[0];
      if (preferred) {
        map.set(branch.branchId, preferred);
      }
    });
    return map;
  }, [branches, branchAccounts]);

  const openCreateModal = () => {
    setBranchName('');
    setBranchCode('');
    setPassword('');
    setShowPassword(false);
    setCreateOpen(true);
  };

  const openEditModal = (b: Branch) => {
    setEditingBranch(b);
    setBranchName(b.branchName);
    setBranchCode(b.branchCode);
    setPassword('');
    setShowPassword(false);
  };

  const openAttachAccountModal = (b: Branch) => {
    setAttachAccountBranch(b);
    setBranchCode(b.branchCode);
    setPassword('');
    setShowPassword(false);
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || saving) return;

    const cleanName = branchName.trim();
    const cleanCode = branchCode.trim().replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase().slice(0, 26);
    const cleanUsername = cleanCode.toLowerCase();
    const cleanPassword = password.trim();

    if (cleanName.length < 2) {
      notify(
        'warning',
        bi('اسم الفرع قصير', 'Branch name too short'),
        bi('أدخل اسم الفرع (حرفين على الأقل).', 'Enter a branch name (at least 2 characters).'),
      );
      return;
    }
    if (cleanCode.length < 2) {
      notify(
        'warning',
        bi('يوزر الفرع غير صالح', 'Invalid branch username'),
        bi(
          'أدخل يوزر الفرع بالإنجليزي بدون مسافات (حرفين على الأقل مثل TH أو RSM).',
          'Enter an English username without spaces (at least 2 characters, e.g. TH or RSM).',
        ),
      );
      return;
    }
    if (cleanPassword.length < 6) {
      notify(
        'warning',
        bi('كلمة المرور قصيرة', 'Password too short'),
        bi('يجب أن تكون كلمة المرور 6 أحرف على الأقل.', 'Password must be at least 6 characters.'),
      );
      return;
    }

    setSaving(true);
    try {
      const taken = await isUsernameTaken(cleanUsername);
      if (taken) {
        notify(
          'error',
          bi('اليوزر مستخدم لفرع آخر', 'Username already in use'),
          bi('اختر يوزراً مختلفاً لهذا الفرع.', 'Choose a different username for this branch.'),
        );
        return;
      }

      const createdBranch = await createBranch(
        {
          branchName: cleanName,
          branchCode: cleanCode,
          location: 'المملكة العربية السعودية',
          managerId: '',
          managerName: `@${cleanUsername}`,
          operatingDays: [0, 1, 2, 3, 4, 5, 6],
        },
        profile,
      );

      let createdAccount;
      try {
        createdAccount = await createEmployeeAccount(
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
      } catch (accountErr) {
        try {
          await deleteBranch(createdBranch, profile);
        } catch {
          // ignore rollback error
        }
        throw accountErr;
      }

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
        bi(`تم إنشاء فرع "${cleanName}" بنجاح`, `Branch "${cleanName}" created`),
        bi(
          `يوزر الدخول: ${cleanCode} — يمكن للفرع تسجيل الدخول مباشرة الآن.`,
          `Login username: ${cleanCode} — the branch can sign in immediately.`,
        ),
      );
      setCreateOpen(false);
      setBranchName('');
      setBranchCode('');
      setPassword('');
      await loadData();
    } catch (err) {
      notify('error', bi('تعذر إنشاء الفرع', 'Failed to create branch'), parseArabicError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEditBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !editingBranch || saving) return;

    const cleanName = branchName.trim();
    const cleanCode = branchCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const cleanUsername = cleanCode.toLowerCase();
    const cleanPassword = password.trim();
    const currentAccount = branchUserMap.get(editingBranch.branchId);

    if (cleanName.length < 2) {
      notify(
        'warning',
        bi('اسم الفرع قصير', 'Branch name too short'),
        bi('أدخل اسم الفرع (حرفين على الأقل).', 'Enter a branch name (at least 2 characters).'),
      );
      return;
    }
    if (cleanCode.length < 2) {
      notify(
        'warning',
        bi('اليوزر غير صالح', 'Invalid username'),
        bi(
          'أدخل يوزراً إنجليزياً من حرفين على الأقل مثل TH أو RSM.',
          'Enter an English username of at least 2 characters, e.g. TH or RSM.',
        ),
      );
      return;
    }
    if (cleanPassword && cleanPassword.length < 6) {
      notify(
        'warning',
        bi('كلمة المرور قصيرة', 'Password too short'),
        bi('يجب أن تكون كلمة المرور 6 أحرف على الأقل.', 'Password must be at least 6 characters.'),
      );
      return;
    }
    if ((!currentAccount || cleanUsername !== currentAccount.username) && !cleanPassword) {
      notify(
        'warning',
        bi('أدخل كلمة المرور لتفعيل اليوزر', 'Enter password to activate username'),
        bi(
          `يرجى إدخال كلمة المرور لفرع "${cleanName}" ثم الضغط على حفظ التعديلات لتفعيل الدخول بيوزر ${cleanCode}.`,
          `Please enter a password for "${cleanName}" then click Save Changes to activate login for ${cleanCode}.`,
        ),
      );
      return;
    }

    setSaving(true);
    try {
      let nextManagerId = editingBranch.managerId || '';
      let nextManagerName = editingBranch.managerName || '';

      if (currentAccount) {
        const credentialsChanged =
          cleanUsername !== currentAccount.username || cleanPassword.length > 0;
        const nameChanged =
          currentAccount.branchName !== cleanName || currentAccount.fullName !== cleanName;

        if (credentialsChanged || nameChanged) {
          const updated = await updateEmployeeProfile(
            currentAccount,
            {
              fullName: cleanName,
              username: cleanUsername,
              role: 'branch',
              branchId: editingBranch.branchId,
              branchName: cleanName,
              accountStatus: editingBranch.status,
              ...(cleanPassword ? { newPassword: cleanPassword } : {}),
            },
            profile,
          );
          nextManagerId = updated.uid;
          nextManagerName = `@${cleanUsername}`;
        } else {
          nextManagerId = currentAccount.uid;
          nextManagerName = `@${currentAccount.username}`;
        }
      } else {
        const createdAccount = await createEmployeeAccount(
          {
            fullName: cleanName,
            username: cleanUsername,
            password: cleanPassword,
            role: 'branch',
            branchId: editingBranch.branchId,
            branchName: cleanName,
          },
          profile,
        );
        nextManagerId = createdAccount.uid;
        nextManagerName = `@${cleanUsername}`;
      }

      await updateBranch(
        editingBranch,
        {
          branchName: cleanName,
          branchCode: cleanCode,
          location: editingBranch.location || 'المملكة العربية السعودية',
          managerId: nextManagerId,
          managerName: nextManagerName,
          operatingDays: editingBranch.operatingDays?.length
            ? editingBranch.operatingDays
            : [0, 1, 2, 3, 4, 5, 6],
          status: editingBranch.status,
        },
        profile,
      );

      // Remove any duplicate stale accounts previously attached to this same branch
      const staleAccounts = branchAccounts.filter(
        (u) =>
          u.role !== 'admin' &&
          u.branchId === editingBranch.branchId &&
          u.uid !== nextManagerId,
      );
      for (const stale of staleAccounts) {
        try {
          await deleteEmployeeAccount(stale, profile);
        } catch {
          // non-blocking cleanup
        }
      }

      notify(
        'success',
        bi('تم حفظ التعديلات بنجاح', 'Changes saved successfully'),
        bi(
          `${cleanName} · يوزر الدخول: ${cleanCode}${cleanPassword ? ' · تم تحديث الباسورد' : ''}`,
          `${cleanName} · Username: ${cleanCode}${cleanPassword ? ' · Password updated' : ''}`,
        ),
      );
      setEditingBranch(null);
      setPassword('');
      await loadData();
    } catch (err) {
      notify(
        'error',
        bi('تعذر تحديث بيانات الفرع', 'Failed to update branch'),
        parseArabicError(err),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleAttachAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !attachAccountBranch || saving) return;

    const cleanCode = branchCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const cleanUsername = cleanCode.toLowerCase();
    const cleanPassword = password.trim();

    if (cleanCode.length < 2) {
      notify(
        'warning',
        bi('اليوزر غير صالح', 'Invalid username'),
        bi('أدخل يوزراً إنجليزياً من حرفين على الأقل.', 'Enter an English username of at least 2 characters.'),
      );
      return;
    }
    if (cleanPassword.length < 6) {
      notify(
        'warning',
        bi('كلمة المرور قصيرة', 'Password too short'),
        bi('يجب أن تكون كلمة المرور 6 أحرف على الأقل.', 'Password must be at least 6 characters.'),
      );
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
          branchCode: cleanCode,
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

      notify(
        'success',
        bi(
          `تم تفعيل الدخول لفرع "${attachAccountBranch.branchName}"`,
          `Login activated for "${attachAccountBranch.branchName}"`,
        ),
        bi(`يوزر الدخول: ${cleanCode}`, `Login username: ${cleanCode}`),
      );
      setAttachAccountBranch(null);
      setPassword('');
      await loadData();
    } catch (err) {
      notify(
        'error',
        bi('تعذر تفعيل يوزر الفرع', 'Failed to activate branch login'),
        parseArabicError(err),
      );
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
        toggleTarget.status === 'active'
          ? bi('تم إيقاف الفرع بنجاح', 'Branch paused successfully')
          : bi('تمت إعادة تفعيل الفرع بنجاح', 'Branch reactivated successfully'),
        bi(
          'تم الاحتفاظ بجميع التقارير التاريخية للفرع دون حذف.',
          'All historical branch reports have been preserved.',
        ),
      );
      setToggleTarget(null);
      await loadData();
    } catch (err) {
      notify(
        'error',
        bi('فشل تغيير حالة الفرع', 'Failed to update branch status'),
        parseArabicError(err),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteBranch = async () => {
    if (!deleteTarget || !profile || saving) return;
    setSaving(true);
    try {
      await deleteBranch(deleteTarget, profile);

      const linkedUsers = branchAccounts.filter(
        (u) => u.branchId === deleteTarget.branchId && u.role !== 'admin',
      );
      for (const linkedUser of linkedUsers) {
        try {
          await deleteEmployeeAccount(linkedUser, profile);
        } catch {
          // non-blocking user cleanup
        }
      }
      notify(
        'success',
        bi(`تم حذف فرع "${deleteTarget.branchName}" بنجاح`, `Branch "${deleteTarget.branchName}" deleted`),
        bi(
          'تم حذف الفرع وإلغاء بيانات دخوله مع الاحتفاظ بالتقارير السابقة.',
          'Branch and its login credentials were removed while historical reports remain intact.',
        ),
      );
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      notify('error', bi('تعذر حذف الفرع', 'Failed to delete branch'), parseArabicError(err));
    } finally {
      setSaving(false);
    }
  };

  const copyBranchPortalLink = async () => {
    const url = `${window.location.origin}/branch`;
    try {
      await navigator.clipboard.writeText(url);
      notify('success', bi('تم نسخ رابط بوابة الفروع', 'Branch portal link copied'), url);
    } catch {
      notify('info', bi('رابط بوابة الفروع', 'Branch Portal Link'), url);
    }
  };

  const copySubmissionLink = async (branch: Branch) => {
    const url = `${window.location.origin}/branch?branch=${encodeURIComponent(branch.branchId)}`;
    try {
      await navigator.clipboard.writeText(url);
      notify(
        'success',
        bi('تم نسخ رابط دخول الفرع', 'Branch login link copied'),
        `${branch.branchCode} · ${branch.branchName}`,
      );
    } catch {
      notify('info', bi('رابط الفرع', 'Branch Link'), url);
    }
  };

  const activeCount = branches.filter((b) => b.status === 'active').length;

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="flex flex-col gap-4 rounded-xl border border-[#E6E3DC] bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-[#161513]">{bi('الفروع', 'Branches')}</h2>
          <p className="mt-1 text-xs text-[#6E6A63]">
            {bi(
              `إجمالي الفروع: ${branches.length} · نشط: ${activeCount} — لكل فرع يوزر وباسورد لتسجيل تقريره اليومي ويمكنك تعديلها في أي وقت.`,
              `Total branches: ${branches.length} · Active: ${activeCount} — Each branch has its own username and password for daily report submission.`,
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void copyBranchPortalLink()}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E6E3DC] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#111111] transition-colors hover:bg-[#F6F5F2] whitespace-nowrap"
          >
            <Copy className="h-4 w-4" />
            <span>{bi('نسخ رابط بوابة الفروع', 'Copy Branch Portal Link')}</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-lg bg-[#111111] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#262421] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>{bi('إضافة فرع', 'Add Branch')}</span>
          </button>
        </div>
      </div>

      {/* Branches Grid */}
      {loading ? (
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-10 text-center text-sm text-[#6E6A63]">
          {bi('جاري تحميل قائمة الفروع...', 'Loading branches...')}
        </div>
      ) : branches.length === 0 ? (
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-12 text-center">
          <Building2 className="mx-auto h-10 w-10 text-[#C6B697]" />
          <h3 className="mt-3 text-base font-bold text-[#161513]">
            {bi('لا توجد فروع مضافة حتى الآن', 'No branches added yet')}
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[#6E6A63]">
            {bi(
              'أضف فروعك وحدد لكل فرع يوزر وباسورد ليدخل مباشرة ويسجل تقريره اليومي.',
              'Add your branches and assign each a username and password to submit daily sales reports directly.',
            )}
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#111111] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#262421]"
          >
            <Plus className="h-4 w-4" />
            <span>{bi('إضافة أول فرع', 'Add First Branch')}</span>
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
                className="flex flex-col justify-between rounded-xl border border-[#E6E3DC] bg-white p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#8F7748]" dir="ltr">
                          {branch.branchCode}
                        </span>
                        <span className="text-[#CFC9BE]">·</span>
                        <h3 className="text-base font-bold text-[#161513]">{branch.branchName}</h3>
                      </div>
                      {linkedUser ? (
                        <div className="mt-1.5 space-y-1.5">
                          <p className="inline-flex items-center gap-1.5 text-xs text-[#262421]">
                            <UserCheck className="h-3.5 w-3.5 text-[#8F7748]" />
                            <span>{bi('يوزر الدخول:', 'Username:')}</span>
                            <strong className="font-mono uppercase text-[#111111]" dir="ltr">
                              {linkedUser.username}
                            </strong>
                          </p>
                          {linkedUser.username !== branch.branchCode.trim().toLowerCase() && (
                            <div>
                              <button
                                type="button"
                                onClick={() => openEditModal(branch)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#C6B697] bg-[#FAF7F0] px-2 py-0.5 text-[11px] font-semibold text-[#8F7748] hover:bg-[#EFE8D8]"
                              >
                                <KeyRound className="h-3 w-3" />
                                <span>
                                  {bi(
                                    `توحيد اليوزر إلى ${branch.branchCode}`,
                                    `Align username to ${branch.branchCode}`,
                                  )}
                                </span>
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openAttachAccountModal(branch)}
                          className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-[#C6B697] bg-[#FAF7F0] px-2.5 py-1 text-xs font-semibold text-[#8A6D29] hover:bg-[#EFE8D8]"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>{bi('تعيين يوزر وباسورد للفرع', 'Set Branch Login Credentials')}</span>
                        </button>
                      )}
                    </div>
                    <ActiveStatusText status={branch.status} />
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[#E6E3DC] pt-4 text-xs">
                    <div>
                      <span className="text-[#6E6A63]">{bi('إجمالي المبيعات', 'Total Sales')}</span>
                      <p className="mt-0.5 font-mono text-sm font-bold text-[#111111] tabular-nums" dir="ltr">
                        {formatSARFromHalalas(stat.totalSales, true, lang)}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#6E6A63]">{bi('عدد التقارير', 'Reports Count')}</span>
                      <p className="mt-0.5 font-mono text-sm font-bold text-[#161513] tabular-nums">
                        {stat.count} {bi('تقرير', stat.count === 1 ? 'report' : 'reports')}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#E6E3DC] pt-4 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(branch)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#C6B697]/70 bg-[#FAF7F0] px-2.5 py-1.5 font-semibold text-[#8F7748] hover:bg-[#EFE8D8]"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>{bi('اليوزر والباسورد', 'Credentials')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setToggleTarget(branch)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-medium ${
                        branch.status === 'active'
                          ? 'border-[#B45309]/30 text-[#B45309] hover:bg-[#B45309]/5'
                          : 'border-[#15803D]/30 text-[#15803D] hover:bg-[#15803D]/5'
                      }`}
                    >
                      <Power className="h-3.5 w-3.5" />
                      <span>
                        {branch.status === 'active'
                          ? bi('إيقاف', 'Pause')
                          : bi('تفعيل', 'Activate')}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(branch)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#B91C1C]/30 bg-[#B91C1C]/5 px-2.5 py-1.5 font-semibold text-[#B91C1C] hover:bg-[#B91C1C]/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{bi('حذف', 'Delete')}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void copySubmissionLink(branch)}
                      title={bi('نسخ رابط دخول الفرع', 'Copy branch login link')}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[#262421] hover:bg-[#111111]/5"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{bi('رابط الدخول', 'Login Link')}</span>
                    </button>
                    <Link
                      to={`/reports?branch=${branch.branchId}`}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 font-semibold text-[#111111] hover:bg-[#111111]/5"
                    >
                      <span>{bi('السجل', 'History')}</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
                <p className="mt-2 font-mono text-[10px] text-[#6E6A63]">
                  {bi('أُنشئ:', 'Created:')} {formatRiyadhDateTime(branch.createdAt, lang)}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Branch Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111111]/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateBranch}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E6E3DC] pb-3">
              <h3 className="text-base font-bold text-[#161513]">
                {bi('إضافة فرع جديد', 'Add New Branch')}
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1 text-[#6E6A63] hover:bg-[#F6F5F2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                {bi('اسم الفرع', 'Branch Name')}
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder={bi('مثال: التحلية سنتر', 'e.g., Tahlia Center')}
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2.5 text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                {bi('اليوزر (رمز الدخول)', 'Username (Login Code)')}
              </label>
              <input
                type="text"
                required
                dir="ltr"
                minLength={2}
                maxLength={20}
                value={branchCode}
                onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                placeholder={bi('مثال: TH', 'e.g., TH')}
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2.5 text-left font-mono text-sm uppercase text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                {bi('الباسورد', 'Password')}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  dir="ltr"
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={bi('6 أحرف على الأقل', 'At least 6 characters')}
                  className="w-full rounded-lg border border-[#E6E3DC] py-2.5 pe-10 ps-9 text-left font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={
                    showPassword
                      ? bi('إخفاء الباسورد', 'Hide password')
                      : bi('إظهار الباسورد', 'Show password')
                  }
                  className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-1 text-[#6E6A63] hover:text-[#161513]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[#E6E3DC] pt-4">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg border border-[#E6E3DC] px-4 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2]"
              >
                {bi('إلغاء', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#111111] px-5 py-2 text-xs font-semibold text-white hover:bg-[#262421] disabled:opacity-50"
              >
                {saving ? bi('جاري الحفظ...', 'Saving...') : bi('حفظ الفرع', 'Save Branch')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Branch & Login Credentials Modal */}
      {editingBranch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111111]/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEditBranch}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E6E3DC] pb-3">
              <h3 className="text-base font-bold text-[#161513]">
                {bi('تعديل الفرع', 'Edit Branch')}
              </h3>
              <button
                type="button"
                onClick={() => setEditingBranch(null)}
                className="rounded-lg p-1 text-[#6E6A63] hover:bg-[#F6F5F2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                {bi('اسم الفرع', 'Branch Name')}
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2.5 text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                {bi('اليوزر', 'Username')}
              </label>
              <input
                type="text"
                required
                dir="ltr"
                minLength={2}
                maxLength={20}
                value={branchCode}
                onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                placeholder="TH"
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2.5 text-left font-mono text-sm uppercase text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>

            {(() => {
              const currentAcc = branchUserMap.get(editingBranch.branchId);
              const nextClean = branchCode.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
              const passwordRequired =
                !currentAcc || (Boolean(nextClean) && currentAcc.username !== nextClean);
              return (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                    {passwordRequired
                      ? bi('الباسورد', 'Password')
                      : bi('الباسورد الجديد (اختياري)', 'New Password (Optional)')}
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required={passwordRequired}
                      autoFocus={passwordRequired}
                      dir="ltr"
                      minLength={6}
                      maxLength={128}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        passwordRequired
                          ? bi('أدخل الباسورد (6 أحرف على الأقل)', 'Enter password (min 6 chars)')
                          : bi('اتركه فارغاً للإبقاء على الحالي', 'Leave empty to keep current')
                      }
                      className="w-full rounded-lg border border-[#E6E3DC] bg-white py-2.5 pe-10 ps-9 text-left font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={
                        showPassword
                          ? bi('إخفاء الباسورد', 'Hide password')
                          : bi('إظهار الباسورد', 'Show password')
                      }
                      className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-1 text-[#6E6A63] hover:text-[#161513]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-[#6E6A63]">
                    {passwordRequired
                      ? bi(
                          `أدخل الباسورد ثم اضغط حفظ التعديلات لتفعيل الدخول فوراً بيوزر ${branchCode.trim().toUpperCase()}.`,
                          `Enter a password and click Save Changes to immediately enable login with ${branchCode.trim().toUpperCase()}.`,
                        )
                      : bi(
                          'اكتب أي باسورد جديد لتغييره فوراً دون الحاجة للباسورد القديم، أو اتركه فارغاً.',
                          'Enter any new password to replace it immediately, or leave empty to keep the current password.',
                        )}
                  </p>
                </div>
              );
            })()}

            <div className="flex items-center justify-end gap-3 border-t border-[#E6E3DC] pt-4">
              <button
                type="button"
                onClick={() => setEditingBranch(null)}
                className="rounded-lg border border-[#E6E3DC] px-4 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2]"
              >
                {bi('إلغاء', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#111111] px-5 py-2 text-xs font-semibold text-white hover:bg-[#262421] disabled:opacity-50"
              >
                {saving ? bi('جاري الحفظ...', 'Saving...') : bi('حفظ التعديلات', 'Save Changes')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Attach Login Credentials to Branch Modal */}
      {attachAccountBranch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111111]/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleAttachAccount}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E6E3DC] pb-3">
              <h3 className="text-base font-bold text-[#161513]">
                {bi('تعيين يوزر وباسورد', 'Set Branch Login')} — {attachAccountBranch.branchName}
              </h3>
              <button
                type="button"
                onClick={() => setAttachAccountBranch(null)}
                className="rounded-lg p-1 text-[#6E6A63] hover:bg-[#F6F5F2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                {bi('اليوزر', 'Username')}
              </label>
              <input
                type="text"
                required
                dir="ltr"
                minLength={2}
                maxLength={20}
                value={branchCode}
                onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                placeholder="TH"
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2.5 text-left font-mono text-sm uppercase text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                {bi('الباسورد', 'Password')}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoFocus
                  dir="ltr"
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={bi('6 أحرف على الأقل', 'At least 6 characters')}
                  className="w-full rounded-lg border border-[#E6E3DC] py-2.5 pe-10 ps-9 text-left font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={
                    showPassword
                      ? bi('إخفاء الباسورد', 'Hide password')
                      : bi('إظهار الباسورد', 'Show password')
                  }
                  className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-1 text-[#6E6A63] hover:text-[#161513]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[#E6E3DC] pt-4">
              <button
                type="button"
                onClick={() => setAttachAccountBranch(null)}
                className="rounded-lg border border-[#E6E3DC] px-4 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2]"
              >
                {bi('إلغاء', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#111111] px-5 py-2 text-xs font-semibold text-white hover:bg-[#262421] disabled:opacity-50"
              >
                {saving
                  ? bi('جاري التفعيل...', 'Activating...')
                  : bi('حفظ وتفعيل', 'Save & Activate')}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={
          toggleTarget?.status === 'active'
            ? bi('تأكيد إيقاف الفرع', 'Confirm Pause Branch')
            : bi('تأكيد إعادة تفعيل الفرع', 'Confirm Reactivate Branch')
        }
        description={
          toggleTarget
            ? toggleTarget.status === 'active'
              ? bi(
                  `سيتم إيقاف فرع "${toggleTarget.branchName}" مؤقتاً، مع الاحتفاظ بكافة تقاريره التاريخية.`,
                  `Branch "${toggleTarget.branchName}" will be temporarily paused while preserving all historical reports.`,
                )
              : bi(
                  `سيتم إعادة تفعيل فرع "${toggleTarget.branchName}" ليعود لاستقبال التقارير اليومية.`,
                  `Branch "${toggleTarget.branchName}" will be reactivated to resume submitting daily reports.`,
                )
            : ''
        }
        confirmLabel={
          toggleTarget?.status === 'active'
            ? bi('إيقاف الفرع', 'Pause Branch')
            : bi('إعادة التفعيل', 'Reactivate')
        }
        variant={toggleTarget?.status === 'active' ? 'danger' : 'primary'}
        loading={saving}
        onConfirm={() => void handleConfirmToggle()}
        onCancel={() => setToggleTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={bi('تأكيد حذف الفرع نهائياً', 'Confirm Permanent Branch Deletion')}
        description={
          deleteTarget
            ? bi(
                `هل أنت متأكد من حذف فرع "${deleteTarget.branchName}" (${deleteTarget.branchCode})؟ سيتم حذف الفرع وإلغاء بيانات دخوله نهائياً مع الاحتفاظ بالتقارير السابقة.`,
                `Are you sure you want to permanently delete "${deleteTarget.branchName}" (${deleteTarget.branchCode})? Its login credentials will be revoked while previous reports remain preserved.`,
              )
            : ''
        }
        confirmLabel={bi('حذف الفرع نهائياً', 'Delete Branch Permanently')}
        variant="danger"
        loading={saving}
        onConfirm={() => void handleConfirmDeleteBranch()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
