import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  CheckCircle2,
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
  CurrentPasswordRequiredError,
  deleteEmployeeAccount,
  fetchAllEmployees,
  isUsernameTaken,
  updateEmployeeProfile,
} from '../services/employeeService';
import { parseArabicError } from '../services/firestoreError';
import { fetchReportsForUser } from '../services/reportService';
import { Branch, DailyReport, UserProfile } from '../types/erizq';
import { formatRiyadhDateTime, formatSARFromHalalas } from '../utils/finance';

const OFFICIAL_BRANCHES = [
  { code: 'TH', name: 'التحلية سنتر', keywords: ['التحلية', 'تحلية', 'th'] },
  { code: 'RSM', name: 'رد سي مول', keywords: ['رد سي', 'ريد سي', 'rsm', 'red sea'] },
  { code: 'MOA', name: 'عرب مول', keywords: ['عرب مول', 'العرب مول', 'moa', 'arab'] },
] as const;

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
  const [syncingOfficial, setSyncingOfficial] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<Branch | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Branch | null>(null);

  // Branch & user form fields
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [needsCurrentPassword, setNeedsCurrentPassword] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showEditPassword, setShowEditPassword] = useState(false);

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
    branches.forEach((branch) => {
      const branchUsers = employees.filter(
        (emp) => emp.role !== 'admin' && emp.branchId === branch.branchId,
      );
      if (branchUsers.length === 0) return;
      const codeLower = branch.branchCode.trim().toLowerCase();
      const preferred =
        branchUsers.find((u) => u.accountStatus === 'active' && u.uid === branch.managerId) ||
        branchUsers.find((u) => u.accountStatus === 'active' && u.username === codeLower) ||
        branchUsers.find((u) => u.accountStatus === 'active') ||
        branchUsers.find((u) => u.uid === branch.managerId) ||
        branchUsers[0];
      if (preferred) {
        map.set(branch.branchId, preferred);
      }
    });
    return map;
  }, [branches, employees]);

  const missingOrUnsyncedOfficial = useMemo(() => {
    return OFFICIAL_BRANCHES.filter(
      (preset) =>
        !branches.some(
          (b) =>
            b.branchCode.trim().toUpperCase() === preset.code &&
            b.branchName.trim() === preset.name,
        ),
    );
  }, [branches]);

  const handleSyncOfficialBranches = async () => {
    if (!profile || syncingOfficial) return;
    setSyncingOfficial(true);
    try {
      let createdCount = 0;
      let updatedCount = 0;
      const usedIds = new Set<string>();

      for (const preset of OFFICIAL_BRANCHES) {
        const matched = branches.find((b) => {
          if (usedIds.has(b.branchId)) return false;
          const codeUp = b.branchCode.trim().toUpperCase();
          const nameLow = b.branchName.trim().toLowerCase();
          return (
            codeUp === preset.code ||
            preset.keywords.some((kw) => nameLow.includes(kw.toLowerCase()))
          );
        });

        if (matched) {
          usedIds.add(matched.branchId);
          if (matched.branchCode.trim().toUpperCase() !== preset.code || matched.branchName.trim() !== preset.name) {
            await updateBranch(
              matched,
              {
                branchName: preset.name,
                branchCode: preset.code,
                location: matched.location || 'جدة — المملكة العربية السعودية',
                managerId: matched.managerId || '',
                managerName: matched.managerName || '',
                operatingDays: matched.operatingDays?.length ? matched.operatingDays : [0, 1, 2, 3, 4, 5, 6],
                status: matched.status,
              },
              profile,
            );
            const linkedUser = branchUserMap.get(matched.branchId);
            if (linkedUser && linkedUser.branchName !== preset.name) {
              try {
                await updateEmployeeProfile(
                  linkedUser,
                  {
                    fullName: linkedUser.fullName === matched.branchName ? preset.name : linkedUser.fullName,
                    username: linkedUser.username,
                    role: linkedUser.role,
                    branchId: matched.branchId,
                    branchName: preset.name,
                    accountStatus: linkedUser.accountStatus,
                  },
                  profile,
                );
              } catch {
                // non-blocking sync
              }
            }
            updatedCount += 1;
          }
        } else {
          await createBranch(
            {
              branchName: preset.name,
              branchCode: preset.code,
              location: 'جدة — المملكة العربية السعودية',
              managerId: '',
              managerName: '',
              operatingDays: [0, 1, 2, 3, 4, 5, 6],
            },
            profile,
          );
          createdCount += 1;
        }
      }

      notify(
        'success',
        'تم تجهيز الفروع الرسمية بنجاح',
        `TH التحلية سنتر · RSM رد سي مول · MOA عرب مول (${createdCount} جديد، ${updatedCount} محدث).`,
      );
      await loadData();
    } catch (err) {
      notify('error', 'تعذر تجهيز الفروع الرسمية', parseArabicError(err));
    } finally {
      setSyncingOfficial(false);
    }
  };

  const openCreateModal = () => {
    setBranchName('');
    setBranchCode('');
    setUsername('');
    setPassword('');
    setCreateOpen(true);
  };

  const openEditModal = (b: Branch) => {
    setEditingBranch(b);
    setBranchName(b.branchName);
    setBranchCode(b.branchCode);
    setUsername(b.branchCode.trim().toLowerCase());
    setPassword('');
    setCurrentPassword('');
    setNeedsCurrentPassword(false);
    setShowCurrentPassword(false);
    setShowEditPassword(false);
  };

  const openAttachAccountModal = (b: Branch) => {
    setAttachAccountBranch(b);
    setUsername(b.branchCode.trim().toLowerCase());
    setPassword('');
  };

  const handleCreateBranchWithUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || saving) return;

    const cleanName = branchName.trim();
    const cleanCode = branchCode.trim().replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase().slice(0, 26);
    const cleanUsername = cleanCode.toLowerCase();
    const cleanPassword = password.trim();

    if (cleanName.length < 2) {
      notify('warning', 'اسم الفرع قصير', 'أدخل اسم الفرع (حرفين على الأقل).');
      return;
    }
    if (cleanCode.length < 2) {
      notify('warning', 'رمز الفرع غير صالح', 'أدخل رمز الفرع بالإنجليزي بدون مسافات (حرفين على الأقل مثل TH أو RSM أو MOA) — وسيُستخدم نفسه كيوزر للدخول.');
      return;
    }
    if (cleanPassword.length < 6) {
      notify('warning', 'كلمة المرور قصيرة', 'يجب أن تكون كلمة المرور 6 أحرف على الأقل.');
      return;
    }

    const safeCode = cleanCode;
    setSaving(true);
    try {
      const taken = await isUsernameTaken(cleanUsername);
      if (taken) {
        notify('error', 'رمز الفرع / اليوزر مستخدم مسبقاً', 'اختر رمزاً آخر لهذا الفرع.');
        return;
      }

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
        `تم إنشاء فرع "${cleanName}" (${safeCode}) بنجاح`,
        `يوزر الدخول: ${cleanUsername} — يمكن للفرع الدخول مباشرة من بوابة الفروع.`,
      );
      setCreateOpen(false);
      setBranchName('');
      setBranchCode('');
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
    const cleanCode = branchCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const cleanUsername = cleanCode.toLowerCase();
    const cleanPassword = password.trim();
    const primaryLinkedUser = branchUserMap.get(editingBranch.branchId);
    const sameBranchMatchingUser = employees.find(
      (u) =>
        u.role !== 'admin' &&
        u.branchId === editingBranch.branchId &&
        u.username === cleanUsername,
    );
    const activeTargetUser = sameBranchMatchingUser || primaryLinkedUser;

    if (cleanName.length < 2) {
      notify('warning', 'اسم الفرع قصير', 'أدخل اسم الفرع (حرفين على الأقل).');
      return;
    }
    if (cleanCode.length < 2) {
      notify('warning', 'رمز الفرع غير صالح', 'أدخل رمزاً إنجليزياً من حرفين على الأقل مثل TH أو RSM أو MOA.');
      return;
    }
    if (cleanPassword && cleanPassword.length < 6) {
      notify('warning', 'كلمة المرور قصيرة', 'يجب أن تكون كلمة المرور الجديدة 6 أحرف على الأقل.');
      return;
    }
    if (activeTargetUser && cleanUsername !== activeTargetUser.username && !cleanPassword) {
      notify(
        'warning',
        'أدخل كلمة المرور لتغيير اليوزر',
        `لتحويل يوزر الدخول من @${activeTargetUser.username} إلى ${cleanCode} يرجى إدخال كلمة المرور ثم الضغط على حفظ التعديلات.`,
      );
      return;
    }

    setSaving(true);
    try {
      let nextManagerId = editingBranch.managerId || '';
      let nextManagerName = editingBranch.managerName || '';

      if (activeTargetUser) {
        const credentialsChanged =
          cleanUsername !== activeTargetUser.username || cleanPassword.length > 0;
        const nameChanged = activeTargetUser.branchName !== cleanName;

        if (credentialsChanged || nameChanged) {
          const updated = await updateEmployeeProfile(
            activeTargetUser,
            {
              fullName:
                activeTargetUser.fullName === editingBranch.branchName
                  ? cleanName
                  : activeTargetUser.fullName,
              username: cleanUsername,
              role: activeTargetUser.role,
              branchId: editingBranch.branchId,
              branchName: cleanName,
              accountStatus: activeTargetUser.accountStatus,
              ...(cleanPassword ? { newPassword: cleanPassword } : {}),
              ...(currentPassword.trim() ? { currentPassword: currentPassword.trim() } : {}),
            },
            profile,
          );
          nextManagerId = updated.uid;
          nextManagerName = `@${cleanUsername}`;
        } else {
          nextManagerId = activeTargetUser.uid;
          nextManagerName = `@${activeTargetUser.username}`;
        }
      } else if (cleanUsername.length >= 2 && cleanPassword.length >= 6) {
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

      // Clean up stale duplicate branch accounts (e.g. old @er2 left over after switching to @th)
      const staleBranchUsers = employees.filter(
        (u) =>
          u.role !== 'admin' &&
          u.branchId === editingBranch.branchId &&
          u.uid !== nextManagerId &&
          u.username !== cleanUsername,
      );
      for (const staleUser of staleBranchUsers) {
        try {
          await deleteEmployeeAccount(staleUser, profile);
        } catch {
          // non-blocking cleanup
        }
      }

      const credNote =
        cleanUsername && (cleanPassword || cleanUsername !== primaryLinkedUser?.username)
          ? ` · اليوزر: @${cleanUsername}`
          : '';
      notify('success', 'تم تحديث بيانات الفرع والدخول بنجاح', `${cleanCode} · ${cleanName}${credNote}`);
      setEditingBranch(null);
      setPassword('');
      setCurrentPassword('');
      setNeedsCurrentPassword(false);
      await loadData();
    } catch (err) {
      if (err instanceof CurrentPasswordRequiredError) {
        setNeedsCurrentPassword(true);
        notify('info', 'تأكيد الباسورد الحالي', err.message);
        return;
      }
      notify('error', 'تعذر تحديث بيانات الفرع أو الدخول', parseArabicError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleAttachAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !attachAccountBranch || saving) return;

    const cleanUsername = attachAccountBranch.branchCode
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '');
    const cleanPassword = password.trim();

    if (cleanUsername.length < 2) {
      notify('warning', 'رمز الفرع غير صالح', 'عدّل رمز الفرع أولاً ليكون حرفين إنجليزيين على الأقل.');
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

  const handleConfirmDeleteBranch = async () => {
    if (!deleteTarget || !profile || saving) return;
    setSaving(true);
    try {
      await deleteBranch(deleteTarget, profile);

      const linkedUsers = employees.filter(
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
        `تم حذف فرع "${deleteTarget.branchName}" بنجاح`,
        'تم حذف الفرع وحساب الدخول المرتبط به مع الاحتفاظ بالتقارير التاريخية.',
      );
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      notify('error', 'تعذر حذف الفرع', parseArabicError(err));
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
      notify('success', 'تم نسخ رابط دخول الفرع', `${branch.branchCode} · ${branch.branchName}`);
    } catch {
      notify('info', 'رابط الفرع', url);
    }
  };

  const activeCount = branches.filter((b) => b.status === 'active').length;

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="flex flex-col gap-4 rounded-xl border border-[#E6E3DC] bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-[#161513]">الفروع وحسابات الدخول</h2>
          <p className="mt-1 text-xs text-[#6E6A63]">
            الفروع المعتمدة: TH التحلية سنتر · RSM رد سي مول · MOA عرب مول · الإجمالي: {branches.length} · نشط: {activeCount}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void copyBranchPortalLink()}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E6E3DC] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#111111] transition-colors hover:bg-[#F6F5F2] whitespace-nowrap"
          >
            <Copy className="h-4 w-4" />
            <span>نسخ رابط بوابة الفروع</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-lg bg-[#111111] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#262421] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>إضافة فرع ويوزر</span>
          </button>
        </div>
      </div>

      {/* Official Branches One-Click Sync Prompt when TH / RSM / MOA are missing or unsynced */}
      {!loading && missingOrUnsyncedOfficial.length > 0 && (
        <section className="flex flex-col gap-4 rounded-xl border border-[#C6B697]/60 bg-[#FAF7F0] p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#161513]">
              تجهيز الفروع الرسمية الثلاثة (TH · RSM · MOA)
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[#6E6A63]">
              سيتم إنشاء أو تحديث رموز وأسماء الفروع تلقائياً إلى:{' '}
              <strong className="text-[#161513]">TH التحلية سنتر</strong>،{' '}
              <strong className="text-[#161513]">RSM رد سي مول</strong>،{' '}
              <strong className="text-[#161513]">MOA عرب مول</strong> مع الحفاظ على الحسابات والتقارير الحالية.
            </p>
          </div>
          <button
            type="button"
            disabled={syncingOfficial}
            onClick={() => void handleSyncOfficialBranches()}
            className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#8F7748] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#7A643B] disabled:opacity-50 whitespace-nowrap"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{syncingOfficial ? 'جاري التجهيز...' : 'اعتماد وتجهيز الفروع الآن'}</span>
          </button>
        </section>
      )}

      {/* Branches Grid */}
      {loading ? (
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-10 text-center text-sm text-[#6E6A63]">
          جاري تحميل قائمة الفروع...
        </div>
      ) : branches.length === 0 ? (
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-12 text-center">
          <Building2 className="mx-auto h-10 w-10 text-[#C6B697]" />
          <h3 className="mt-3 text-base font-bold text-[#161513]">لا توجد فروع مضافة حتى الآن</h3>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[#6E6A63]">
            يمكنك تجهيز الفروع الرسمية الثلاثة (TH · RSM · MOA) بضغطة واحدة أو إضافة فرع جديد مع حساب الدخول الخاص به.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#111111] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#262421]"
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
                        <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-[#262421]">
                          <UserCheck className="h-3.5 w-3.5 text-[#8F7748]" />
                          <span>يوزر الدخول:</span>
                          <strong className="font-mono text-[#111111]" dir="ltr">
                            @{linkedUser.username}
                          </strong>
                        </p>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openAttachAccountModal(branch)}
                          className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-[#C6B697] bg-[#C6B697]/10 px-2.5 py-1 text-xs font-semibold text-[#8A6D29] hover:bg-[#C6B697]/20"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>إنشاء يوزر لهذا الفرع</span>
                        </button>
                      )}
                    </div>
                    <ActiveStatusText status={branch.status} />
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[#E6E3DC] pt-4 text-xs">
                    <div>
                      <span className="text-[#6E6A63]">إجمالي المبيعات</span>
                      <p className="mt-0.5 font-mono text-sm font-bold text-[#111111] tabular-nums" dir="ltr">
                        {formatSARFromHalalas(stat.totalSales)}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#6E6A63]">عدد التقارير</span>
                      <p className="mt-0.5 font-mono text-sm font-bold text-[#161513] tabular-nums">
                        {stat.count} تقرير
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
                      <span>اليوزر والباسورد</span>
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
                      <span>{branch.status === 'active' ? 'إيقاف' : 'تفعيل'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(branch)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#B91C1C]/30 bg-[#B91C1C]/5 px-2.5 py-1.5 font-semibold text-[#B91C1C] hover:bg-[#B91C1C]/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>حذف</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void copySubmissionLink(branch)}
                      title="نسخ رابط دخول الفرع"
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[#262421] hover:bg-[#111111]/5"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>رابط الدخول</span>
                    </button>
                    <Link
                      to={`/reports?branch=${branch.branchId}`}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 font-semibold text-[#111111] hover:bg-[#111111]/5"
                    >
                      <span>السجل</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
                <p className="mt-2 font-mono text-[10px] text-[#6E6A63]">
                  أُنشئ: {formatRiyadhDateTime(branch.createdAt)}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Branch + User Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111111]/35 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateBranchWithUser}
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
                <label className="mb-1.5 block text-xs font-semibold text-[#161513]">اسم الفرع</label>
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

            <div className="rounded-lg border border-[#E6E3DC] bg-[#FAF8F4] px-3.5 py-2.5 text-xs text-[#6E6A63]">
              يوزر الدخول التلقائي (نفس رمز الفرع):{' '}
              <strong className="font-mono text-[#111111]" dir="ltr">
                {branchCode.trim() ? branchCode.trim().toUpperCase() : '—'}
              </strong>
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
                disabled={saving}
                className="rounded-lg bg-[#111111] px-5 py-2 text-xs font-semibold text-white hover:bg-[#262421] disabled:opacity-50"
              >
                {saving ? 'جاري الإنشاء...' : 'حفظ الفرع واليوزر'}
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
              <h3 className="text-base font-bold text-[#161513]">تعديل الفرع</h3>
              <button
                type="button"
                onClick={() => setEditingBranch(null)}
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
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2.5 text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">اليوزر</label>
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
                  setNeedsCurrentPassword(false);
                }}
                placeholder="TH"
                className="w-full rounded-lg border border-[#E6E3DC] px-3 py-2.5 text-left font-mono text-sm uppercase text-[#161513] focus:border-[#111111] focus:outline-none"
              />
              {(() => {
                const currentAcc = branchUserMap.get(editingBranch.branchId);
                const nextClean = branchCode.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
                if (currentAcc && nextClean && currentAcc.username !== nextClean) {
                  return (
                    <p className="mt-1.5 text-[11px] leading-relaxed text-[#8F7748]">
                      اليوزر المسجّل حالياً:{' '}
                      <strong className="font-mono" dir="ltr">
                        @{currentAcc.username}
                      </strong>{' '}
                      — أدخل الباسورد ثم اضغط حفظ التعديلات لتحويل الدخول إلى{' '}
                      <strong className="font-mono" dir="ltr">
                        {branchCode.trim().toUpperCase()}
                      </strong>
                      .
                    </p>
                  );
                }
                return null;
              })()}
            </div>

            {needsCurrentPassword && (
              <div className="rounded-lg border border-[#C6B697]/60 bg-[#F6F5F2] p-3">
                <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                  الباسورد الحالي للفرع (للتأكيد)
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
                  <input
                    type={showCurrentPassword ? 'text' : 'password'}
                    required
                    autoFocus
                    dir="ltr"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="أدخل كلمة المرور الحالية"
                    className="w-full rounded-lg border border-[#C6B697] bg-white py-2.5 pl-10 pr-9 text-left font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPassword((v) => !v)}
                    aria-label={showCurrentPassword ? 'إخفاء كلمة المرور الحالية' : 'إظهار كلمة المرور الحالية'}
                    className="absolute left-2 top-1/2 -translate-y-1/2 rounded p-1 text-[#6E6A63] hover:text-[#161513]"
                  >
                    {showCurrentPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[#6E6A63]">
                  أدخل الباسورد الحالي لهذا الفرع ثم اضغط حفظ التعديلات لتطبيق الباسورد الجديد فوراً.
                </p>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#161513]">
                {needsCurrentPassword ? 'الباسورد الجديد' : 'الباسورد'}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
                <input
                  type={showEditPassword ? 'text' : 'password'}
                  dir="ltr"
                  minLength={6}
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-[#E6E3DC] bg-white py-2.5 pl-10 pr-9 text-left font-mono text-sm text-[#161513] focus:border-[#111111] focus:outline-none"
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
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[#E6E3DC] pt-4">
              <button
                type="button"
                onClick={() => setEditingBranch(null)}
                className="rounded-lg border border-[#E6E3DC] px-4 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#111111] px-5 py-2 text-xs font-semibold text-white hover:bg-[#262421] disabled:opacity-50"
              >
                {saving ? 'جاري الحفظ...' : 'حفظ التعديلات'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Attach User Account to Existing Branch Modal */}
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
                إنشاء يوزر لفرع {attachAccountBranch.branchCode} · {attachAccountBranch.branchName}
              </h3>
              <button
                type="button"
                onClick={() => setAttachAccountBranch(null)}
                className="rounded-lg p-1 text-[#6E6A63] hover:bg-[#F6F5F2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg border border-[#E6E3DC] bg-[#FAF8F4] px-3.5 py-2.5 text-xs text-[#6E6A63]">
              يوزر الدخول التلقائي (نفس رمز الفرع):{' '}
              <strong className="font-mono text-[#111111]" dir="ltr">
                {attachAccountBranch.branchCode}
              </strong>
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
                onClick={() => setAttachAccountBranch(null)}
                className="rounded-lg border border-[#E6E3DC] px-4 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#111111] px-5 py-2 text-xs font-semibold text-white hover:bg-[#262421] disabled:opacity-50"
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

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="تأكيد حذف الفرع نهائياً"
        description={
          deleteTarget
            ? `هل أنت متأكد من حذف فرع "${deleteTarget.branchName}" (${deleteTarget.branchCode})؟ سيتم حذف الفرع وحساب الدخول المرتبط به نهائياً مع الاحتفاظ بالتقارير السابقة.`
            : ''
        }
        confirmLabel="حذف الفرع نهائياً"
        variant="danger"
        loading={saving}
        onConfirm={() => void handleConfirmDeleteBranch()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
