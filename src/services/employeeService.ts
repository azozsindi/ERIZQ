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
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { AccountStatus, UserProfile, UserRole } from '../types/erizq';
import { computeBranchAuthEmail, normalizeUsername } from '../utils/authAlias';
import { createAuditLog } from './auditService';
import { auth, db, firebaseConfig } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';

export async function fetchAllEmployees(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const snap = await getDocs(collection(db, path));
    const list = snap.docs.map((d) => d.data() as UserProfile);
    list.sort((a, b) => {
      const ta = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : 0;
      const tb = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : 0;
      return tb - ta;
    });
    return list;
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

export async function isUsernameTaken(
  rawUsername: string,
  allowedBranchId?: string,
): Promise<boolean> {
  const clean = normalizeUsername(rawUsername);
  if (!clean) return false;
  try {
    const snap = await getDoc(doc(db, 'usernames', clean));
    if (!snap.exists()) return false;
    const mappedUid = snap.data()?.uid as string | undefined;
    if (!mappedUid) return false;
    const userSnap = await getDoc(doc(db, 'users', mappedUid));
    if (!userSnap.exists()) return false;
    const userData = userSnap.data() as Partial<UserProfile>;
    if (allowedBranchId && userData.role !== 'admin' && userData.branchId === allowedBranchId) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function claimOrVerifyUsernameSlot(
  cleanUsername: string,
  excludeUid?: string,
  allowedBranchId?: string,
): Promise<void> {
  const usernameRef = doc(db, 'usernames', cleanUsername);
  const existingUsernameSnap = await getDoc(usernameRef);
  if (!existingUsernameSnap.exists()) return;

  const mappedUid = existingUsernameSnap.data()?.uid as string | undefined;
  if (excludeUid && mappedUid === excludeUid) return;

  if (!mappedUid) {
    try {
      await deleteDoc(usernameRef);
    } catch {
      // ignore cleanup error
    }
    return;
  }

  const mappedUserSnap = await getDoc(doc(db, 'users', mappedUid));
  if (!mappedUserSnap.exists()) {
    // Orphan username mapping — remove safely
    try {
      await deleteDoc(usernameRef);
    } catch {
      // ignore cleanup error
    }
    return;
  }

  const mappedData = mappedUserSnap.data() as Partial<UserProfile>;
  if (allowedBranchId && mappedData.role !== 'admin' && mappedData.branchId === allowedBranchId) {
    return;
  }

  throw new Error('اليوزر مستخدم مسبقاً لفرع آخر. اختر يوزراً مختلفاً.');
}

async function upsertUsernameMapping(cleanUsername: string, uid: string): Promise<void> {
  const ref = doc(db, 'usernames', cleanUsername);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    await updateDoc(ref, {
      uid,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(ref, {
      username: cleanUsername,
      uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
}

async function upsertUserDoc(
  uid: string,
  payload: {
    fullName: string;
    username: string;
    email: string;
    branchId: string;
    branchName: string;
    role: UserRole;
    accountStatus: AccountStatus;
  },
): Promise<void> {
  const ref = doc(db, 'users', uid);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    await updateDoc(ref, {
      fullName: payload.fullName,
      username: payload.username,
      email: payload.email,
      branchId: payload.branchId,
      branchName: payload.branchName,
      role: payload.role,
      accountStatus: payload.accountStatus,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(ref, {
      uid,
      fullName: payload.fullName,
      username: payload.username,
      email: payload.email,
      branchId: payload.branchId,
      branchName: payload.branchName,
      role: payload.role,
      accountStatus: payload.accountStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
}

export interface CreateEmployeeResult {
  uid: string;
  message: string;
}

function mapFirebaseCreateError(err: unknown): Error {
  const code = (err as { code?: string })?.code;
  if (code === 'auth/weak-password') {
    return new Error('كلمة المرور ضعيفة، يجب أن تكون 6 أحرف على الأقل.');
  }
  if (code === 'auth/operation-not-allowed') {
    return new Error('تسجيل الدخول بالبريد وكلمة المرور غير مفعّل في Firebase Authentication.');
  }
  if (code === 'auth/too-many-requests') {
    return new Error('تم تجاوز عدد المحاولات المسموح مؤقتاً. انتظر دقيقة ثم أعد المحاولة.');
  }
  if (err instanceof Error) return err;
  return new Error('تعذر حفظ بيانات الدخول. حاول مرة أخرى.');
}

export class CurrentPasswordRequiredError extends Error {
  readonly code = 'CURRENT_PASSWORD_REQUIRED';

  constructor(message = 'أدخل كلمة المرور الحالية للحساب.') {
    super(message);
    this.name = 'CurrentPasswordRequiredError';
  }
}

/**
 * Provisions or cleanly re-adopts a deterministic v2 Firebase Auth credential
 * (`<username>.<sha256-16>@users.erizq.sa`) via an isolated secondary Firebase Auth app.
 *
 * Because every (username, password) pair maps to its own Auth email:
 * - Creating or recreating a deleted branch username NEVER collides with old Auth records.
 * - Changing a branch password or username NEVER asks for the old password.
 * - Reusing an identical (username, password) pair cleanly re-adopts the matching Auth UID.
 */
async function provisionBranchAuthCredential(
  username: string,
  password: string,
  allowedBranchId?: string,
): Promise<{ uid: string; email: string }> {
  const v2Email = await computeBranchAuthEmail(username, password);
  const secondaryName = `erizq-branch-auth-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    try {
      const cred = await createUserWithEmailAndPassword(secondaryAuth, v2Email, password);
      return { uid: cred.user.uid, email: v2Email };
    } catch (createErr) {
      const code = (createErr as { code?: string })?.code;
      if (code !== 'auth/email-already-in-use') {
        throw mapFirebaseCreateError(createErr);
      }

      // Same (username, password) pair existed previously — re-adopt it cleanly
      const signInCred = await signInWithEmailAndPassword(secondaryAuth, v2Email, password);
      const existingProfile = await getDoc(doc(db, 'users', signInCred.user.uid));
      if (existingProfile.exists()) {
        const data = existingProfile.data() as Partial<UserProfile>;
        const sameBranchNonAdmin =
          Boolean(allowedBranchId) && data.role !== 'admin' && data.branchId === allowedBranchId;
        if (!sameBranchNonAdmin) {
          throw new Error('هذا اليوزر مستخدم حالياً لفرع آخر في النظام.');
        }
      }
      return { uid: signInCred.user.uid, email: v2Email };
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

export async function createEmployeeAccount(
  input: CreateEmployeeInput,
  actor: UserProfile,
): Promise<CreateEmployeeResult> {
  const username = normalizeUsername(input.username);
  const fullName = input.fullName.trim().slice(0, 100);
  const password = input.password.trim();

  if (fullName.length < 2) throw new Error('اسم الفرع يجب أن يكون حرفين على الأقل.');
  if (username.length < 2) throw new Error('اليوزر يجب أن يحتوي على حرفين إنجليزيين على الأقل.');
  if (password.length < 6) throw new Error('كلمة المرور يجب أن تكون 6 أحرف على الأقل.');
  if (input.role !== 'admin' && !input.branchId) {
    throw new Error('يجب تعيين فرع لهذا الحساب.');
  }

  const branchId = input.role === 'admin' ? '' : input.branchId;
  const branchName = input.role === 'admin' ? 'الإدارة العامة' : input.branchName;

  try {
    await claimOrVerifyUsernameSlot(username, undefined, branchId || undefined);
  } catch (err) {
    if (err instanceof Error && err.message.includes('مستخدم')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.GET, `usernames/${username}`);
  }

  const { uid: newUid, email: authEmail } = await provisionBranchAuthCredential(
    username,
    password,
    branchId || undefined,
  );

  try {
    await upsertUserDoc(newUid, {
      fullName,
      username,
      email: authEmail,
      branchId,
      branchName,
      role: input.role,
      accountStatus: 'active',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${newUid}`);
  }

  try {
    await upsertUsernameMapping(username, newUid);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `usernames/${username}`);
  }

  if (input.role === 'admin') {
    try {
      const adminRef = doc(db, 'admins', newUid);
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid: newUid,
          email: authEmail,
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `admins/${newUid}`);
    }
  }

  try {
    await createAuditLog({
      action: 'employee_created',
      actorId: actor.uid,
      actorName: actor.fullName,
      branchId,
      branchName,
      newValues: { fullName, username, role: input.role, branchName },
      reason: 'إنشاء حساب دخول للفرع',
    });
  } catch {
    // non-blocking audit log
  }

  return {
    uid: newUid,
    message: `تم إنشاء حساب دخول الفرع بنجاح (${username.toUpperCase()}).`,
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
  const cleanUsername = normalizeUsername(updates.username);
  const cleanName = updates.fullName.trim().slice(0, 100);
  const cleanNewPassword = (updates.newPassword || '').trim();
  const nextBranchId = updates.role === 'admin' ? '' : updates.branchId;
  const nextBranchName = updates.role === 'admin' ? 'الإدارة العامة' : updates.branchName;

  if (cleanName.length < 2) {
    throw new Error('اسم الفرع يجب أن يكون حرفين على الأقل.');
  }
  if (cleanUsername.length < 2) {
    throw new Error('اليوزر يجب أن يحتوي على حرفين إنجليزيين على الأقل.');
  }
  if (cleanNewPassword && (cleanNewPassword.length < 6 || cleanNewPassword.length > 128)) {
    throw new Error('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.');
  }

  const usernameChanged = cleanUsername !== target.username;
  const passwordChanged = cleanNewPassword.length > 0;
  const isSelf = target.uid === actor.uid;

  // 1) Admin updating own password directly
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

  // 2) Branch account credential change (username and/or password) — instant rotation, zero old password needed!
  if (!isSelf && (usernameChanged || passwordChanged)) {
    if (!passwordChanged) {
      throw new Error('أدخل كلمة المرور لتفعيل اليوزر الجديد مباشرة.');
    }

    await claimOrVerifyUsernameSlot(
      cleanUsername,
      target.uid,
      updates.role === 'admin' ? undefined : nextBranchId || undefined,
    );

    const { uid: newUid, email: newAuthEmail } = await provisionBranchAuthCredential(
      cleanUsername,
      cleanNewPassword,
      updates.role === 'admin' ? undefined : nextBranchId || undefined,
    );

    try {
      await upsertUserDoc(newUid, {
        fullName: cleanName,
        username: cleanUsername,
        email: newAuthEmail,
        branchId: nextBranchId,
        branchName: nextBranchName,
        role: updates.role,
        accountStatus: updates.accountStatus,
      });

      await upsertUsernameMapping(cleanUsername, newUid);

      if (updates.role === 'admin') {
        const adminRef = doc(db, 'admins', newUid);
        const existingAdmin = await getDoc(adminRef);
        if (!existingAdmin.exists()) {
          await setDoc(adminRef, {
            uid: newUid,
            email: newAuthEmail,
            createdAt: serverTimestamp(),
          });
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${newUid}`);
    }

    // Point branch document(s) to the new credential UID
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

    // Revoke old credential immediately by removing old Firestore profile & username mapping
    if (newUid !== target.uid) {
      try {
        await deleteDoc(doc(db, 'users', target.uid));
      } catch {
        // non-blocking cleanup
      }
      if (target.role === 'admin') {
        try {
          await deleteDoc(doc(db, 'admins', target.uid));
        } catch {
          // non-blocking cleanup
        }
      }
    }
    if (target.username && target.username !== cleanUsername) {
      try {
        await deleteDoc(doc(db, 'usernames', target.username));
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
          branchName: target.branchName,
        },
        newValues: {
          fullName: cleanName,
          username: cleanUsername,
          branchName: nextBranchName,
          passwordChanged: true,
        },
        reason: 'تحديث يوزر وكلمة مرور الفرع',
      });
    } catch {
      // non-blocking audit log
    }

    return { uid: newUid };
  }

  // 3) Metadata/status-only update (same username & password untouched)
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
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  try {
    await createAuditLog({
      action: updates.accountStatus !== target.accountStatus ? 'employee_status_changed' : 'employee_updated',
      actorId: actor.uid,
      actorName: actor.fullName,
      branchId: nextBranchId,
      branchName: nextBranchName,
      previousValues: {
        fullName: target.fullName,
        branchName: target.branchName,
        accountStatus: target.accountStatus,
      },
      newValues: {
        fullName: cleanName,
        branchName: nextBranchName,
        accountStatus: updates.accountStatus,
      },
      reason:
        updates.accountStatus !== target.accountStatus
          ? updates.accountStatus === 'active'
            ? 'إعادة تفعيل حساب الفرع'
            : 'إيقاف حساب الفرع'
          : 'تحديث بيانات حساب الفرع',
    });
  } catch {
    // non-blocking
  }

  return { uid: target.uid };
}

export async function resetEmployeePassword(
  target: UserProfile,
  newPassword: string,
  _currentPassword?: string,
): Promise<void> {
  const cleanNewPassword = newPassword.trim();
  if (cleanNewPassword.length < 6 || cleanNewPassword.length > 128) {
    throw new Error('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.');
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

  const actor: UserProfile = {
    uid: auth.currentUser?.uid || target.uid,
    fullName: auth.currentUser?.displayName || 'مدير النظام',
    username: 'admin',
    email: auth.currentUser?.email || '',
    branchId: '',
    branchName: 'الإدارة العامة',
    role: 'admin',
    accountStatus: 'active',
    createdAt: target.createdAt,
    updatedAt: target.updatedAt,
  };

  await updateEmployeeProfile(
    target,
    {
      fullName: target.fullName,
      username: target.username,
      role: target.role,
      branchId: target.branchId,
      branchName: target.branchName,
      accountStatus: target.accountStatus,
      newPassword: cleanNewPassword,
    },
    actor,
  );
}

export async function deleteEmployeeAccount(
  target: UserProfile,
  actor: UserProfile,
): Promise<void> {
  if (target.uid === actor.uid) {
    throw new Error('لا يمكنك حذف حسابك الشخصي.');
  }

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
      reason: 'حذف حساب دخول الفرع',
    });
  } catch {
    // non-blocking audit log
  }
}
