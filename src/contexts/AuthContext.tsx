import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAILS,
  BOOTSTRAPPED_ADMIN_UID,
  db,
  FIREBASE_DATABASE_ID,
  isFirebaseConfigured,
  testFirestoreConnection,
} from '../services/firebase';
import { handleFirestoreError, OperationType, parseArabicError } from '../services/firestoreError';
import { DEFAULT_SYSTEM_SETTINGS } from '../services/settingsService';
import { Branch, UserProfile } from '../types/erizq';
import {
  computeBranchAuthEmail,
  INTERNAL_USER_DOMAIN,
  isInternalUsernameEmail,
  legacyUsernameToAuthEmail,
  normalizeUsername,
} from '../utils/authAlias';

export { INTERNAL_USER_DOMAIN, isInternalUsernameEmail, normalizeUsername };

export function usernameToAuthEmail(username: string): string {
  return legacyUsernameToAuthEmail(username);
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  assignedBranch: Branch | null;
  loading: boolean;
  firebaseReady: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithUsername: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [assignedBranch, setAssignedBranch] = useState<Branch | null>(null);
  const [loading, setLoading] = useState(isFirebaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadUserProfile = useCallback(async (user: User): Promise<void> => {
    setAuthError(null);
    if (!user.email) {
      setAuthError('حساب المصادقة غير مكتمل.');
      await signOut(auth);
      return;
    }

    const emailLower = user.email.toLowerCase();
    const isInternalUser = isInternalUsernameEmail(emailLower);

    if (!user.emailVerified && !isInternalUser) {
      setAuthError('يرجى تفعيل الحساب قبل تسجيل الدخول.');
      await signOut(auth);
      return;
    }

    const userRef = doc(db, 'users', user.uid);
    let userSnap;
    try {
      userSnap = await getDoc(userRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
    }

    if (!userSnap.exists()) {
      const isBootstrapped =
        user.uid === BOOTSTRAPPED_ADMIN_UID ||
        (user.emailVerified && BOOTSTRAPPED_ADMIN_EMAILS.has(emailLower));
      if (isBootstrapped) {
        const displayName = (user.displayName || 'مدير النظام').trim().slice(0, 100);
        const derivedUsername = normalizeUsername(emailLower.split('@')[0] || 'admin') || 'admin';

        await setDoc(doc(db, 'admins', user.uid), {
          uid: user.uid,
          email: emailLower,
          createdAt: serverTimestamp(),
        });

        await setDoc(userRef, {
          uid: user.uid,
          fullName: displayName.length >= 2 ? displayName : 'مدير النظام',
          username: derivedUsername.length >= 2 ? derivedUsername : 'admin',
          email: emailLower,
          branchId: '',
          branchName: 'الإدارة العامة',
          role: 'admin',
          accountStatus: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          lastLoginAt: serverTimestamp(),
        });

        await setDoc(doc(db, 'usernames', derivedUsername), {
          username: derivedUsername,
          uid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const settingsRef = doc(db, 'systemSettings', 'global');
        const settingsSnap = await getDoc(settingsRef);
        if (!settingsSnap.exists()) {
          await setDoc(settingsRef, {
            ...DEFAULT_SYSTEM_SETTINGS,
            updatedAt: serverTimestamp(),
          });
        }

        userSnap = await getDoc(userRef);
      } else {
        setAuthError(
          'اسم المستخدم أو كلمة المرور غير صحيحة، أو تم تحديث بيانات دخول هذا الفرع من قِبل الإدارة.',
        );
        await signOut(auth);
        return;
      }
    } else {
      const existingData = userSnap.data() as UserProfile;
      if (existingData.accountStatus !== 'active') {
        setAuthError('تم تعطيل حسابك من قِبل الإدارة. لا يمكنك الوصول إلى النظام حالياً.');
        await signOut(auth);
        return;
      }
      try {
        await updateDoc(userRef, {
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-fatal
      }
    }

    const loadedProfile = userSnap.data() as UserProfile;
    if (loadedProfile.accountStatus !== 'active') {
      setAuthError('تم تعطيل حسابك من قِبل الإدارة. يرجى التواصل مع مدير النظام.');
      await signOut(auth);
      return;
    }

    setProfile(loadedProfile);

    if (loadedProfile.branchId) {
      try {
        const brSnap = await getDoc(doc(db, 'branches', loadedProfile.branchId));
        setAssignedBranch(brSnap.exists() ? (brSnap.data() as Branch) : null);
      } catch {
        setAssignedBranch(null);
      }
    } else {
      setAssignedBranch(null);
    }
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setLoading(false);
      return;
    }

    void testFirestoreConnection().then((res) => {
      if (res.offline) {
        setAuthError(
          `تعذر الوصول إلى قاعدة بيانات Cloud Firestore (${FIREBASE_DATABASE_ID}) في مشروع erizq-9de0c. تحقق من اتصال الشبكة ونشر قواعد firestore.rules ثم حدّث الصفحة.`,
        );
      }
    });

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setAssignedBranch(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        await loadUserProfile(user);
      } catch (err) {
        setAuthError(parseArabicError(err, 'تعذر تحميل بيانات الحساب. يرجى المحاولة مجدداً.'));
        setProfile(null);
        setAssignedBranch(null);
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, [loadUserProfile]);

  const signInWithUsername = useCallback(async (username: string, password: string) => {
    if (!isFirebaseConfigured) {
      const msg = 'يرجى استكمال إعدادات firebaseConfig لمشروع erizq-9de0c أولاً.';
      setAuthError(msg);
      throw new Error(msg);
    }
    setAuthError(null);
    const clean = normalizeUsername(username);
    if (clean.length < 2) {
      const msg = 'اسم المستخدم غير صالح.';
      setAuthError(msg);
      throw new Error(msg);
    }

    const v2Email = await computeBranchAuthEmail(clean, password);
    const legacyEmail = legacyUsernameToAuthEmail(clean);

    // 1) Try deterministic v2 branch credential first
    try {
      const cred = await signInWithEmailAndPassword(auth, v2Email, password);
      const snap = await getDoc(doc(db, 'users', cred.user.uid));
      if (snap.exists()) {
        return;
      }
      // Credential was revoked/replaced by admin — sign out and try legacy fallback
      await signOut(auth);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      const isNotFoundOrBadCred =
        code === 'auth/invalid-credential' ||
        code === 'auth/user-not-found' ||
        code === 'auth/wrong-password';
      if (!isNotFoundOrBadCred) {
        const msg = parseArabicError(err);
        setAuthError(msg);
        throw new Error(msg);
      }
    }

    // 2) Fallback to legacy <username>@users.erizq.sa (Admin account or un-rotated branch account)
    try {
      await signInWithEmailAndPassword(auth, legacyEmail, password);
    } catch (err) {
      const msg = parseArabicError(err);
      setAuthError(msg);
      throw new Error(msg);
    }
  }, []);

  const logout = useCallback(async () => {
    if (isFirebaseConfigured) {
      await signOut(auth);
    }
    setProfile(null);
    setAssignedBranch(null);
    setFirebaseUser(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (isFirebaseConfigured && auth.currentUser) {
      await loadUserProfile(auth.currentUser);
    }
  }, [loadUserProfile]);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        assignedBranch,
        loading,
        firebaseReady: isFirebaseConfigured,
        authError,
        clearAuthError: () => setAuthError(null),
        signInWithUsername,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
