import { deleteApp, initializeApp } from 'firebase/app';
import { createUserWithEmailAndPassword, getAuth, signOut } from 'firebase/auth';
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
} from 'firebase/firestore';
import { AccountStatus, UserProfile, UserRole } from '../types/erizq';
import { ApiHttpError, apiDeleteJson, apiPatchJson, apiPostJson } from './apiClient';
import { createAuditLog } from './auditService';
import { db, firebaseConfig } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';

export async function fetchAllEmployees(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface CreateEmployeeInput {
  fullName: string;
  username: string;
  password: string;
  role: UserRole;
  branchId: string;
  branchName: string;
}

export async function isUsernameTaken(rawUsername: string): Promise<boolean> {
  const clean = rawUsername.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  if (!clean) return false;
  try {
    const snap = await getDoc(doc(db, 'usernames', clean));
    return snap.exists();
  } catch {
    return false;
  }
}

export interface CreateEmployeeResult {
  uid: string;
  message: string;
}

function shouldFallbackToClient(err: unknown): boolean {
  if (err instanceof ApiHttpError) {
    return (
      err.code === 'ADMIN_IAM_REQUIRED' ||
      err.code === 'API_UNAVAILABLE' ||
      err.status === 404 ||
      err.status === 405 ||
      err.status === 502 ||
      err.status === 503 ||
      err.status === 504
    );
  }
  return err instanceof TypeError || err instanceof SyntaxError;
}

function mapFirebaseCreateError(err: unknown): Error {
  const code = (err as { code?: string })?.code;
  if (code === 'auth/email-already-in-use') {
    return new Error('اسم المستخدم مسجّل مسبقاً في النظام. اختر اسم مستخدم آخر.');
  }
  if (code === 'auth/weak-password') {
    return new Error('كلمة المرور ضعيفة، يجب أن تكون 6 أحرف على الأقل.');
  }
  if (code === 'auth/operation-not-allowed') {
    return new Error('تسجيل الدخول بالبريد وكلمة المرور غير مفعّل في Firebase Authentication.');
  }
  if (err instanceof Error) return err;
  return new Error('تعذر إنشاء الحساب. حاول مرة أخرى.');
}

/**
 * Creates an employee account in Firebase Auth + Firestore on erizq-9de0c.
 * Uses server-side Firebase Admin SDK first (atomic Auth + Firestore + usernames uniqueness),
 * falling back to an isolated secondary Firebase client instance ONLY if server IAM roles
 * are not yet granted or the Express /api server is unavailable (e.g. static hosting).
 */
export async function createEmployeeAccount(
  input: CreateEmployeeInput,
  actor: UserProfile,
): Promise<CreateEmployeeResult> {
  const username = input.username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const fullName = input.fullName.trim().slice(0, 100);
  const password = input.password.trim();

  if (fullName.length < 2) throw new Error('الاسم الكامل يجب أن يكون حرفين على الأقل.');
  if (username.length < 2) throw new Error('اسم المستخدم يجب أن يحتوي على حرفين إنجليزيين على الأقل.');
  if (password.length < 6) throw new Error('كلمة المرور يجب أن تكون 6 أحرف على الأقل.');
  if (input.role !== 'admin' && !input.branchId) {
    throw new Error('يجب تعيين فرع لهذا الحساب.');
  }

  // Authoritative server-side Firebase Admin SDK endpoint
  try {
    return await apiPostJson<CreateEmployeeResult>('/api/admin/employees', {
      fullName,
      username,
      password,
      role: input.role,
      branchId: input.branchId,
      branchName: input.branchName,
    });
  } catch (err) {
    if (!shouldFallbackToClient(err)) {
      throw err;
    }
  }

  // Fallback only when server IAM roles are not yet granted
  try {
    const existingUsernameSnap = await getDoc(doc(db, 'usernames', username));
    if (existingUsernameSnap.exists()) {
      throw new Error('اسم المستخدم مسجّل مسبقاً. يرجى اختيار اسم آخر.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('مسجّل مسبقاً')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.GET, `usernames/${username}`);
  }

  const internalEmail = `${username}@users.erizq.sa`;
  const secondaryName = `erizq-provision-${Date.now()}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);

  let newUid = '';
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, internalEmail, password);
    newUid = cred.user.uid;
    await signOut(secondaryAuth);
    await deleteApp(secondaryApp);
  } catch (err) {
    try {
      await deleteApp(secondaryApp);
    } catch {
      // ignore cleanup error
    }
    throw mapFirebaseCreateError(err);
  }

  try {
    await setDoc(doc(db, 'users', newUid), {
      uid: newUid,
      fullName,
      username,
      email: internalEmail,
      branchId: input.role === 'admin' ? '' : input.branchId,
      branchName: input.role === 'admin' ? 'الإدارة العامة' : input.branchName,
      role: input.role,
      accountStatus: 'active' as AccountStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${newUid}`);
  }

  try {
    await setDoc(doc(db, 'usernames', username), {
      username,
      uid: newUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `usernames/${username}`);
  }

  if (input.role === 'admin') {
    try {
      await setDoc(doc(db, 'admins', newUid), {
        uid: newUid,
        email: internalEmail,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `admins/${newUid}`);
    }
  }

  await createAuditLog({
    action: 'employee_created',
    actorId: actor.uid,
    actorName: actor.fullName,
    branchId: input.branchId,
    branchName: input.branchName,
    newValues: { fullName, username, role: input.role, branchName: input.branchName },
    reason: 'إنشاء حساب موظف باسم مستخدم وكلمة مرور',
  });

  return {
    uid: newUid,
    message: `تم إنشاء حساب الموظف بنجاح. يمكنه الآن تسجيل الدخول باسم المستخدم (${username}) وكلمة المرور المحددة.`,
  };
}

export interface UpdateEmployeeInput {
  fullName: string;
  username: string;
  role: UserRole;
  branchId: string;
  branchName: string;
  accountStatus: AccountStatus;
}

export async function updateEmployeeProfile(
  target: UserProfile,
  updates: UpdateEmployeeInput,
  actor: UserProfile,
): Promise<void> {
  const cleanUsername = updates.username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const cleanName = updates.fullName.trim().slice(0, 100);
  const nextBranchId = updates.role === 'admin' ? '' : updates.branchId;
  const nextBranchName = updates.role === 'admin' ? 'الإدارة العامة' : updates.branchName;

  // Authoritative server-side Firebase Admin SDK endpoint (updates Firebase Auth disabled/email/displayName + Firestore)
  try {
    await apiPatchJson<{ ok: boolean }>(`/api/admin/employees/${encodeURIComponent(target.uid)}`, {
      fullName: cleanName,
      username: cleanUsername,
      role: updates.role,
      branchId: nextBranchId,
      branchName: nextBranchName,
      accountStatus: updates.accountStatus,
    });
    return;
  } catch (err) {
    if (!shouldFallbackToClient(err)) {
      throw err;
    }
  }

  // Fallback only when server IAM roles are not yet granted (cannot alter Auth email without Admin SDK)
  const path = `users/${target.uid}`;
  try {
    await updateDoc(doc(db, 'users', target.uid), {
      fullName: cleanName,
      username: target.username,
      role: updates.role,
      branchId: nextBranchId,
      branchName: nextBranchName,
      accountStatus: updates.accountStatus,
      updatedAt: serverTimestamp(),
    });

    if (updates.role === 'admin' && target.role !== 'admin') {
      await setDoc(doc(db, 'admins', target.uid), {
        uid: target.uid,
        email: target.email,
        createdAt: serverTimestamp(),
      });
    } else if (updates.role !== 'admin' && target.role === 'admin' && target.uid !== actor.uid) {
      await deleteDoc(doc(db, 'admins', target.uid));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  const action =
    updates.role !== target.role
      ? 'role_changed'
      : updates.accountStatus !== target.accountStatus
        ? 'employee_status_changed'
        : 'employee_updated';

  await createAuditLog({
    action,
    actorId: actor.uid,
    actorName: actor.fullName,
    branchId: nextBranchId,
    branchName: nextBranchName,
    previousValues: {
      fullName: target.fullName,
      role: target.role,
      branchName: target.branchName,
      accountStatus: target.accountStatus,
    },
    newValues: {
      fullName: cleanName,
      role: updates.role,
      branchName: nextBranchName,
      accountStatus: updates.accountStatus,
    },
    reason:
      action === 'role_changed'
        ? `تغيير الدور من ${target.role} إلى ${updates.role}`
        : action === 'employee_status_changed'
          ? updates.accountStatus === 'active'
            ? 'إعادة تفعيل حساب الموظف'
            : 'تعطيل حساب الموظف'
          : 'تحديث بيانات الموظف والفرع',
  });
}

export async function resetEmployeePassword(uid: string, newPassword: string): Promise<void> {
  try {
    await apiPostJson<{ ok: boolean }>(
      `/api/admin/employees/${encodeURIComponent(uid)}/reset-password`,
      { newPassword },
    );
  } catch (err) {
    if (shouldFallbackToClient(err)) {
      throw new Error(
        'تغيير كلمة مرور حساب آخر يتطلب تشغيل خادم Firebase Admin SDK أو تعديلها مباشرة من Firebase Console → Authentication → Users.',
      );
    }
    throw err;
  }
}

export async function deleteEmployeeAccount(
  target: UserProfile,
  actor: UserProfile,
): Promise<void> {
  if (target.uid === actor.uid) {
    throw new Error('لا يمكنك حذف حسابك الشخصي.');
  }

  // Try authoritative server-side deletion first (removes Auth + Firestore atomically)
  try {
    await apiDeleteJson<{ ok: boolean }>(`/api/admin/employees/${encodeURIComponent(target.uid)}`);
    return;
  } catch (err) {
    if (!shouldFallbackToClient(err)) {
      throw err;
    }
  }

  // Client Firestore fallback (removes Firestore profile + username + admin marker + unlinks branch)
  const userPath = `users/${target.uid}`;
  try {
    await deleteDoc(doc(db, 'users', target.uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, userPath);
  }

  if (target.username) {
    try {
      await deleteDoc(doc(db, 'usernames', target.username));
    } catch {
      // non-blocking cleanup
    }
  }

  if (target.role === 'admin') {
    try {
      await deleteDoc(doc(db, 'admins', target.uid));
    } catch {
      // non-blocking cleanup
    }
  }

  try {
    const branchSnap = await getDocs(
      query(collection(db, 'branches'), where('managerId', '==', target.uid)),
    );
    await Promise.all(
      branchSnap.docs.map((d) =>
        updateDoc(d.ref, {
          managerId: '',
          managerName: '',
          updatedAt: serverTimestamp(),
        }),
      ),
    );
  } catch {
    // non-blocking branch unlink
  }

  try {
    await createAuditLog({
      action: 'employee_deleted',
      actorId: actor.uid,
      actorName: actor.fullName,
      branchId: target.branchId || '',
      branchName: target.branchName || '',
      previousValues: {
        fullName: target.fullName,
        username: target.username,
        role: target.role,
        branchName: target.branchName,
      },
      newValues: { deleted: true },
      reason: 'حذف حساب مستخدم من لوحة الإدارة',
    });
  } catch {
    // non-blocking audit log
  }
}
