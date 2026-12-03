import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiGetJson,
  apiPostJson,
  clearSessionToken,
  getSessionToken,
  setSessionToken,
} from '../services/apiClient';
import { parseArabicError } from '../services/firestoreError';
import { Branch, UserProfile } from '../types/erizq';

interface AuthStatusResponse {
  needsSetup: boolean;
  suggestedUsername: string;
}

interface AuthSessionResponse {
  token: string;
  user: UserProfile;
  assignedBranch: Branch | null;
}

interface AuthMeResponse {
  user: UserProfile;
  assignedBranch: Branch | null;
}

interface AuthContextValue {
  profile: UserProfile | null;
  assignedBranch: Branch | null;
  loading: boolean;
  needsSetup: boolean;
  suggestedUsername: string;
  authError: string | null;
  clearAuthError: () => void;
  setupAdmin: (username: string, password: string, fullName?: string) => Promise<void>;
  signInWithUsername: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [assignedBranch, setAssignedBranch] = useState<Branch | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [suggestedUsername, setSuggestedUsername] = useState('Erizq');
  const [authError, setAuthError] = useState<string | null>(null);

  const checkStatus = useCallback(async () => {
    try {
      const status = await apiGetJson<AuthStatusResponse>('/api/auth/status', { requireAuth: false });
      setNeedsSetup(status.needsSetup);
      setSuggestedUsername(status.suggestedUsername || 'Erizq');
    } catch {
      // Keep defaults if status check temporarily fails
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const status = await apiGetJson<AuthStatusResponse>('/api/auth/status', { requireAuth: false });
        if (!active) return;
        setNeedsSetup(status.needsSetup);
        setSuggestedUsername(status.suggestedUsername || 'Erizq');

        if (getSessionToken()) {
          try {
            const me = await apiGetJson<AuthMeResponse>('/api/auth/me');
            if (!active) return;
            setProfile(me.user);
            setAssignedBranch(me.assignedBranch);
          } catch {
            clearSessionToken();
            if (active) {
              setProfile(null);
              setAssignedBranch(null);
            }
          }
        }
      } catch {
        // Non-fatal on initial load
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const setupAdmin = useCallback(async (username: string, password: string, fullName?: string) => {
    setAuthError(null);
    try {
      const data = await apiPostJson<AuthSessionResponse>(
        '/api/auth/setup-admin',
        { username: username.trim(), password, fullName: fullName?.trim() || 'مدير النظام' },
        { requireAuth: false },
      );
      setSessionToken(data.token);
      setProfile(data.user);
      setAssignedBranch(data.assignedBranch);
      setNeedsSetup(false);
    } catch (err) {
      const msg = parseArabicError(err, 'تعذر تفعيل حساب المدير.');
      setAuthError(msg);
      throw new Error(msg);
    }
  }, []);

  const signInWithUsername = useCallback(async (username: string, password: string) => {
    setAuthError(null);
    try {
      const data = await apiPostJson<AuthSessionResponse>(
        '/api/auth/login',
        { username: username.trim(), password },
        { requireAuth: false },
      );
      setSessionToken(data.token);
      setProfile(data.user);
      setAssignedBranch(data.assignedBranch);
      setNeedsSetup(false);
    } catch (err) {
      const msg = parseArabicError(err, 'اسم المستخدم أو كلمة المرور غير صحيحة.');
      setAuthError(msg);
      throw new Error(msg);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      if (getSessionToken()) {
        await apiPostJson<{ ok: boolean }>('/api/auth/logout');
      }
    } catch {
      // Clear local session regardless of network outcome
    } finally {
      clearSessionToken();
      setProfile(null);
      setAssignedBranch(null);
      setAuthError(null);
      await checkStatus();
    }
  }, [checkStatus]);

  const refreshProfile = useCallback(async () => {
    if (!getSessionToken()) return;
    try {
      const me = await apiGetJson<AuthMeResponse>('/api/auth/me');
      setProfile(me.user);
      setAssignedBranch(me.assignedBranch);
    } catch {
      clearSessionToken();
      setProfile(null);
      setAssignedBranch(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        profile,
        assignedBranch,
        loading,
        needsSetup,
        suggestedUsername,
        authError,
        clearAuthError: () => setAuthError(null),
        setupAdmin,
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
