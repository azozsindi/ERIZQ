import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from 'firebase/auth';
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
import { auth, db, firebaseConfig } from './firebase';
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

export class CurrentPasswordRequiredError extends Error {
  readonly code = 'CURRENT_PASSWORD_REQUIRED';

  constructor(message = 'أدخل كلمة المرور الحالية للحساب لتأكيد تغيير كلمة المرور.') {
    super(message);
    this.name = 'CurrentPasswordRequiredError';
  }
}

async function updateOtherUserPasswordViaSecondaryAuth(
  target: UserProfile,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const loginEmail = (target.email || `${target.username}@users.erizq.sa`).trim().toLowerCase();
  const secondaryName = `erizq-pw-update-${Date.now()}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const cred = await signInWithEmailAndPassword(secondaryAuth, loginEmail, currentPassword);
    if (cred.user.uid !== target.uid) {
      throw new Error('تعذر التحقق من تطابق حساب المصادقة لهذا الفرع.');
    }
    await updatePassword(cred.user, newPassword);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
      throw new Error('كلمة المرور الحالية غير صحيحة. تأكد منها ثم أعد المحاولة.');
    }
    if (code === 'auth/user-not-found') {
      throw new Error('لم يتم العثور على حساب الدخول المرتبط بهذا الفرع في Firebase Authentication.');
    }
    if (code === 'auth/too-many-requests') {
      throw new Error('تم إيقاف المحاولات مؤقتاً بسبب تكرار كلمة مرور خاطئة. انتظر قليلاً ثم أعد المحاولة.');
    }
    if (code === 'auth/weak-password') {
      throw new Error('كلمة المرور الجديدة ضعيفة، يجب أن تكون 6 أحرف على الأقل.');
    }
    if (err instanceof Error) throw err;
    throw new Error('تعذر تحديث كلمة المرور. حاول مرة أخرى.');
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // ignore cleanup error
    }
    try {
      await deleteApp(secondaryApp);
    } catch {
      // ignore cleanup error
    }
  }
}

async function provisionOrAdoptSecondaryAuthUser(
  username: string,
  password: string,
): Promise<string> {
  const internalEmail = `${username}@users.erizq.sa`;
  const secondaryName = `erizq-provision-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    try {
      const cred = await createUserWithEmailAndPassword(secondaryAuth, internalEmail, password);
      return cred.user.uid;
    } catch (createErr) {
      const code = (createErr as { code?: string })?.code;
      if (code !== 'auth/email-already-in-use') {
        throw mapFirebaseCreateError(createErr);
      }

      // Username is free in Firestore usernames/, so Auth entry may be an orphan from a prior client-side delete.
      // Try signing in with the provided password to safely re-adopt the orphaned Auth UID.
      try {
        const signInCred = await signInWithEmailAndPassword(secondaryAuth, internalEmail, password);
        const existingProfile = await getDoc(doc(db, 'users', signInCred.user.uid));
        if (existingProfile.exists()) {
          throw new Error('اسم المستخدم مسجّل مسبقاً لحساب آخر في النظام.');
        }
        return signInCred.user.uid;
      } catch (adoptErr) {
        if (adoptErr instanceof Error && adoptErr.message.includes('مسجّل مسبقاً')) {
          throw adoptErr;
        }
        throw new Error(
          `اليوزر (${username.toUpperCase()}) مسجّل مسبقاً في Firebase Authentication بكلمة مرور مختلفة. أدخل نفس كلمة المرور السابقة لـ ${username.toUpperCase()} لإعادة ربطه، أو احذفه من Firebase Console ← Authentication ← Users (${internalEmail}) ثم أعد المحاولة.`,
        );
      }
    }
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // ignore cleanup error
    }
    try {
      await deleteApp(secondaryApp);
    } catch {
      // ignore cleanup error
    }
  }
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
  const newUid = await provisionOrAdoptSecondaryAuthUser(username, password);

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
  newPassword?: string;
  currentPassword?: string;
}

export interface UpdateEmployeeResult {
  uid: string;
}

export async function updateEmployeeProfile(
  target: UserProfile,
  updates: UpdateEmployeeInput,
  actor: UserProfile,
): Promise<UpdateEmployeeResult> {
  const cleanUsername = updates.username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const cleanName = updates.fullName.trim().slice(0, 100);
  const cleanNewPassword = (updates.newPassword || '').trim();
  const cleanCurrentPassword = (updates.currentPassword || '').trim();
  const nextBranchId = updates.role === 'admin' ? '' : updates.branchId;
  const nextBranchName = updates.role === 'admin' ? 'الإدارة العامة' : updates.branchName;

  if (cleanName.length < 2) {
    throw new Error('الاسم الكامل يجب أن يكون حرفين على الأقل.');
  }
  if (cleanUsername.length < 2) {
    throw new Error('اسم المستخدم يجب أن يحتوي على حرفين إنجليزيين على الأقل.');
  }
  if (cleanNewPassword && (cleanNewPassword.length < 6 || cleanNewPassword.length > 128)) {
    throw new Error('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.');
  }

  // 1) Authoritative server-side Firebase Admin SDK endpoint (updates Auth email/password/disabled + Firestore atomically)
  try {
    const res = await apiPatchJson<{ ok: boolean; uid?: string }>(
      `/api/admin/employees/${encodeURIComponent(target.uid)}`,
      {
        fullName: cleanName,
        username: cleanUsername,
        role: updates.role,
        branchId: nextBranchId,
        branchName: nextBranchName,
        accountStatus: updates.accountStatus,
        ...(cleanNewPassword ? { newPassword: cleanNewPassword } : {}),
      },
    );
    return { uid: res.uid || target.uid };
  } catch (err) {
    if (!shouldFallbackToClient(err)) {
      throw err;
    }
  }

  // 2) Client fallback when server Admin SDK IAM is not granted
  const usernameChanged = cleanUsername !== target.username;
  const passwordChanged = cleanNewPassword.length > 0;
  const isSelf = target.uid === actor.uid;

  // 2A) Self password change directly via Firebase Client Auth
  if (isSelf && passwordChanged) {
    if (!auth.currentUser) {
      throw new Error('يرجى تسجيل الدخول مجدداً لتحديث كلمة المرور.');
    }
    try {
      await updatePassword(auth.currentUser, cleanNewPassword);
    } catch (pwErr) {
      const code = (pwErr as { code?: string })?.code;
      if (code === 'auth/requires-recent-login') {
        throw new Error('لتغيير كلمة مرور حسابك الشخصي، سجّل الخروج ثم ادخل مجدداً وأعد المحاولة.');
      }
      throw mapFirebaseCreateError(pwErr);
    }
  }

  // 2B) Branch/other user: Rotating username + password creates a fresh Firebase Auth credential,
  // preserves the exact branchId/reports linkage, and revokes the old Firestore profile immediately.
  if (!isSelf && usernameChanged) {
    if (!passwordChanged) {
      throw new Error(
        'عند تغيير اسم المستخدم يرجى إدخال كلمة المرور الجديدة أيضاً لتفعيل بيانات الدخول الجديدة مباشرة.',
      );
    }

    const existingUsernameSnap = await getDoc(doc(db, 'usernames', cleanUsername));
    if (existingUsernameSnap.exists() && existingUsernameSnap.data()?.uid !== target.uid) {
      throw new Error('اسم المستخدم الجديد مسجّل مسبقاً. اختر اسم مستخدم آخر.');
    }

    const newInternalEmail = `${cleanUsername}@users.erizq.sa`;
    const newUid = await provisionOrAdoptSecondaryAuthUser(cleanUsername, cleanNewPassword);

    try {
      await setDoc(doc(db, 'users', newUid), {
        uid: newUid,
        fullName: cleanName,
        username: cleanUsername,
        email: newInternalEmail,
        branchId: nextBranchId,
        branchName: nextBranchName,
        role: updates.role,
        accountStatus: updates.accountStatus,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'usernames', cleanUsername), {
        username: cleanUsername,
        uid: newUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (updates.role === 'admin') {
        await setDoc(doc(db, 'admins', newUid), {
          uid: newUid,
          email: newInternalEmail,
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${newUid}`);
    }

    // Re-link branch manager pointers from oldUid -> newUid
    try {
      const managedBranches = await getDocs(
        query(collection(db, 'branches'), where('managerId', '==', target.uid)),
      );
      await Promise.all(
        managedBranches.docs.map((bDoc) =>
          updateDoc(bDoc.ref, {
            managerId: newUid,
            managerName: `@${cleanUsername}`,
            updatedAt: serverTimestamp(),
          }),
        ),
      );
      if (nextBranchId) {
        const targetBranchRef = doc(db, 'branches', nextBranchId);
        const targetBranchSnap = await getDoc(targetBranchRef);
        if (targetBranchSnap.exists()) {
          await updateDoc(targetBranchRef, {
            managerId: newUid,
            managerName: `@${cleanUsername}`,
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch {
      // non-blocking branch manager sync
    }

    // Remove old Firestore profile & username mapping so old credentials can no longer access ERIZQ
    try {
      await deleteDoc(doc(db, 'users', target.uid));
    } catch {
      // non-blocking cleanup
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
      await createAuditLog({
        action: 'employee_updated',
        actorId: actor.uid,
        actorName: actor.fullName,
        branchId: nextBranchId,
        branchName: nextBranchName,
        previousValues: {
          fullName: target.fullName,
          username: target.username,
          role: target.role,
          branchName: target.branchName,
        },
        newValues: {
          fullName: cleanName,
          username: cleanUsername,
          role: updates.role,
          branchName: nextBranchName,
          passwordChanged: true,
        },
        reason: 'تغيير اسم المستخدم وكلمة المرور وتحديث بيانات الدخول',
      });
    } catch {
      // non-blocking audit log
    }

    return { uid: newUid };
  }

  // 2C) Other user: Same username + password-only change via isolated secondary Firebase Auth
  if (!isSelf && passwordChanged && !usernameChanged) {
    if (!cleanCurrentPassword) {
      throw new CurrentPasswordRequiredError(
        `أدخل كلمة المرور الحالية لحساب (${target.username.toUpperCase()}) لتأكيد تغيير كلمة المرور.`,
      );
    }
    await updateOtherUserPasswordViaSecondaryAuth(target, cleanCurrentPassword, cleanNewPassword);
  }

  // 2D) Standard profile/role/branch/status update (no Auth credential change)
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
    } else if (updates.role !== 'admin' && target.role === 'admin' && !isSelf) {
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

  try {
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
        ...(passwordChanged ? { passwordChanged: true } : {}),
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
  } catch {
    // non-blocking
  }

  return { uid: target.uid };
}

export async function resetEmployeePassword(
  target: UserProfile,
  newPassword: string,
  currentPassword?: string,
): Promise<void> {
  const cleanNewPassword = newPassword.trim();
  const cleanCurrentPassword = (currentPassword || '').trim();

  if (cleanNewPassword.length < 6 || cleanNewPassword.length > 128) {
    throw new Error('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.');
  }

  try {
    await apiPostJson<{ ok: boolean }>(
      `/api/admin/employees/${encodeURIComponent(target.uid)}/reset-password`,
      { newPassword: cleanNewPassword },
    );
    return;
  } catch (err) {
    if (!shouldFallbackToClient(err)) {
      throw err;
    }
  }

  if (auth.currentUser && target.uid === auth.currentUser.uid) {
    try {
      await updatePassword(auth.currentUser, cleanNewPassword);
      return;
    } catch (pwErr) {
      const code = (pwErr as { code?: string })?.code;
      if (code === 'auth/requires-recent-login') {
        throw new Error('لتغيير كلمة مرور حسابك الشخصي، سجّل الخروج ثم ادخل مجدداً وأعد المحاولة.');
      }
      throw mapFirebaseCreateError(pwErr);
    }
  }

  if (!cleanCurrentPassword) {
    throw new CurrentPasswordRequiredError(
      `أدخل كلمة المرور الحالية لحساب (${target.username.toUpperCase()}) لتأكيد التغيير.`,
    );
  }

  await updateOtherUserPasswordViaSecondaryAuth(target, cleanCurrentPassword, cleanNewPassword);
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
