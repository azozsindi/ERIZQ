import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { Branch, BranchStatus, UserProfile } from '../types/erizq';
import { generateRecordId, sanitizeId } from '../utils/finance';
import { createAuditLog } from './auditService';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';

export async function fetchBranchesForUser(profile: UserProfile): Promise<Branch[]> {
  if (profile.role === 'admin') {
    const path = 'branches';
    try {
      const q = query(collection(db, path), orderBy('branchName', 'asc'));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as Branch);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }

  if (!profile.branchId) return [];
  const path = `branches/${profile.branchId}`;
  try {
    const snap = await getDoc(doc(db, 'branches', profile.branchId));
    return snap.exists() ? [snap.data() as Branch] : [];
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getBranchById(branchId: string): Promise<Branch | null> {
  const path = `branches/${branchId}`;
  try {
    const snap = await getDoc(doc(db, 'branches', branchId));
    return snap.exists() ? (snap.data() as Branch) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export interface SaveBranchInput {
  branchName: string;
  branchCode: string;
  location: string;
  managerId?: string;
  managerName?: string;
  operatingDays: number[];
}

export async function createBranch(input: SaveBranchInput, actor: UserProfile): Promise<Branch> {
  const codeSlug = sanitizeId(input.branchCode) || generateRecordId('br');
  const branchId = `br_${codeSlug}_${Math.random().toString(36).slice(2, 5)}`;
  const cleanCode = input.branchCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (cleanCode.length < 2) {
    throw new Error('رمز الفرع يجب أن يحتوي على حرفين أو رقمين إنجليزيين على الأقل.');
  }

  const operatingDays =
    input.operatingDays.length > 0 ? [...new Set(input.operatingDays)].sort() : [0, 1, 2, 3, 4, 5, 6];

  const payload = {
    branchId,
    branchName: input.branchName.trim().slice(0, 120),
    branchCode: cleanCode.slice(0, 30),
    location: input.location.trim().slice(0, 200),
    managerId: (input.managerId || '').trim().slice(0, 128),
    managerName: (input.managerName || '').trim().slice(0, 120),
    status: 'active' as BranchStatus,
    operatingDays,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const path = `branches/${branchId}`;
  try {
    await setDoc(doc(db, 'branches', branchId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  await createAuditLog({
    action: 'branch_created',
    actorId: actor.uid,
    actorName: actor.fullName,
    branchId,
    branchName: payload.branchName,
    newValues: {
      branchName: payload.branchName,
      branchCode: payload.branchCode,
      location: payload.location,
      managerName: payload.managerName,
      status: payload.status,
    },
    reason: 'إضافة فرع جديد إلى نظام ERIZQ',
  });

  const created = await getBranchById(branchId);
  if (!created) {
    throw new Error('تعذر قراءة بيانات الفرع بعد إنشائه.');
  }
  return created;
}

export async function updateBranch(
  branch: Branch,
  updates: SaveBranchInput & { status: BranchStatus },
  actor: UserProfile,
): Promise<void> {
  const cleanCode = updates.branchCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (cleanCode.length < 2) {
    throw new Error('رمز الفرع يجب أن يحتوي على حرفين أو رقمين إنجليزيين على الأقل.');
  }
  const operatingDays =
    updates.operatingDays.length > 0 ? [...new Set(updates.operatingDays)].sort() : [0, 1, 2, 3, 4, 5, 6];

  const nextManagerId = (updates.managerId || '').trim().slice(0, 128);
  const nextManagerName = (updates.managerName || '').trim().slice(0, 120);
  const nextBranchName = updates.branchName.trim().slice(0, 120);

  const path = `branches/${branch.branchId}`;
  try {
    await updateDoc(doc(db, 'branches', branch.branchId), {
      branchName: nextBranchName,
      branchCode: cleanCode.slice(0, 30),
      location: updates.location.trim().slice(0, 200),
      managerId: nextManagerId,
      managerName: nextManagerName,
      status: updates.status,
      operatingDays,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  if (nextManagerId !== branch.managerId || nextBranchName !== branch.branchName) {
    try {
      const repSnap = await getDocs(
        query(collection(db, 'dailyReports'), where('branchId', '==', branch.branchId)),
      );
      if (!repSnap.empty) {
        const chunks: typeof repSnap.docs[] = [];
        for (let i = 0; i < repSnap.docs.length; i += 400) {
          chunks.push(repSnap.docs.slice(i, i + 400));
        }
        for (const chunk of chunks) {
          const batch = writeBatch(db);
          chunk.forEach((docSnap) => {
            batch.update(docSnap.ref, {
              branchManagerId: nextManagerId,
              branchName: nextBranchName,
              updatedAt: serverTimestamp(),
            });
          });
          await batch.commit();
        }
      }
    } catch {
      // non-blocking historical report sync — branch users access reports via branchId
    }
  }

  const statusChanged = updates.status !== branch.status;
  await createAuditLog({
    action: statusChanged ? 'branch_status_changed' : 'branch_updated',
    actorId: actor.uid,
    actorName: actor.fullName,
    branchId: branch.branchId,
    branchName: nextBranchName,
    previousValues: {
      branchName: branch.branchName,
      branchCode: branch.branchCode,
      location: branch.location,
      managerName: branch.managerName,
      status: branch.status,
    },
    newValues: {
      branchName: nextBranchName,
      branchCode: cleanCode,
      location: updates.location.trim(),
      managerName: nextManagerName,
      status: updates.status,
    },
    reason: statusChanged
      ? updates.status === 'active'
        ? 'إعادة تفعيل الفرع'
        : 'إيقاف الفرع مؤقتاً مع الاحتفاظ بسجل التقارير'
      : 'تحديث بيانات الفرع',
  });
}

export async function toggleBranchStatus(branch: Branch, actor: UserProfile): Promise<void> {
  const nextStatus: BranchStatus = branch.status === 'active' ? 'inactive' : 'active';
  await updateBranch(
    branch,
    {
      branchName: branch.branchName,
      branchCode: branch.branchCode,
      location: branch.location,
      managerId: branch.managerId,
      managerName: branch.managerName,
      operatingDays: branch.operatingDays,
      status: nextStatus,
    },
    actor,
  );
}

export async function deleteBranch(branch: Branch, actor: UserProfile): Promise<void> {
  const path = `branches/${branch.branchId}`;
  try {
    await deleteDoc(doc(db, 'branches', branch.branchId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  try {
    await createAuditLog({
      action: 'branch_deleted',
      actorId: actor.uid,
      actorName: actor.fullName,
      branchId: branch.branchId,
      branchName: branch.branchName,
      previousValues: {
        branchName: branch.branchName,
        branchCode: branch.branchCode,
        location: branch.location,
        managerName: branch.managerName,
        status: branch.status,
      },
      newValues: { deleted: true },
      reason: 'حذف الفرع من لوحة إدارة الفروع',
    });
  } catch {
    // non-blocking audit log
  }
}
