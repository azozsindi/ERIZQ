import React, { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import {
  AlertCircle,
  Building2,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Lock,
  ShieldCheck,
  User,
} from 'lucide-react';
import { BrandLogo } from '../components/common/BrandLogo';
import { useAuth } from '../contexts/AuthContext';

interface LoginProps {
  portal?: 'default' | 'branch';
}

export function Login({ portal = 'default' }: LoginProps) {
  const {
    profile,
    loading,
    authError,
    clearAuthError,
    signInWithUsername,
  } = useAuth();
  const location = useLocation();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const isBranchPortal = portal === 'branch';

  if (!loading && profile) {
    if (isBranchPortal) {
      return <Navigate to={`/submit-report${location.search || ''}`} replace />;
    }
    const state = location.state as { from?: { pathname?: string; search?: string } } | null;
    const fromPath = state?.from?.pathname;
    if (fromPath && fromPath !== '/login' && fromPath !== '/branch' && fromPath !== '/branch-login') {
      return <Navigate to={`${fromPath}${state?.from?.search || ''}`} replace />;
    }
    return <Navigate to={profile.role === 'employee' ? '/submit-report' : '/dashboard'} replace />;
  }

  const handleUsernameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();

    const trimmedUser = username.trim();
    if (!trimmedUser) {
      setLocalError('يرجى إدخال اسم المستخدم.');
      return;
    }
    if (!/^[a-zA-Z0-9._-]{2,60}$/.test(trimmedUser)) {
      setLocalError('اسم المستخدم يجب أن يحتوي على أحرف إنجليزية أو أرقام فقط (بدون مسافات).');
      return;
    }
    if (!password) {
      setLocalError('يرجى إدخال كلمة المرور.');
      return;
    }

    setSubmitting(true);
    try {
      await signInWithUsername(trimmedUser, password);
    } catch {
      // Handled via authError
    } finally {
      setSubmitting(false);
    }
  };

  const displayError = localError || authError;

  return (
    <div className="min-h-screen bg-[#F6F5F2] lg:grid lg:grid-cols-12 lg:items-stretch">
      {/* Right Luxury Brand Panel — compact emblem on mobile, full editorial showcase on PC */}
      <div className="relative flex flex-col justify-between bg-[#111111] px-6 py-8 text-[#EAE6DF] lg:col-span-5 lg:px-14 lg:py-14">
        <div className="flex flex-col items-center text-center lg:items-start lg:text-right">
          <div className="rounded-xl bg-black/50 px-4 py-3 ring-1 ring-[#C6B697]/20">
            <BrandLogo className="h-24 w-auto sm:h-28 lg:h-32" />
          </div>

          <div className="mt-5 lg:mt-14">
            <p className="text-[11px] font-medium tracking-wide text-[#C6B697] sm:text-xs">
              الرقابة المالية المركزية للفروع · المملكة العربية السعودية
            </p>
            <h1 className="mt-2.5 text-xl font-bold leading-snug text-[#EAE6DF] sm:text-2xl lg:text-3xl [text-wrap:balance]">
              نظام إدارة تقارير المبيعات اليومية
            </h1>
            <p className="mt-3 hidden max-w-md text-sm leading-7 text-[#CFC9BE] lg:block">
              منصة موحدة لإدخال تقارير الكاش والشبكة والمصروفات والإيداعات يومياً بتوقيت الرياض، مع منع التكرار
              وحساب فوارق الإيداع وسجل تدقيق غير قابل للتعديل.
            </p>
          </div>
        </div>

        <div className="mt-10 hidden border-t border-white/10 pt-8 lg:block">
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#C6B697]" />
              <div>
                <p className="text-xs font-semibold text-[#EAE6DF]">عزل بيانات الفروع</p>
                <p className="mt-1 text-xs leading-relaxed text-[#A8A298]">
                  يوزر مستقل وآمن لكل فرع
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-[#C6B697]" />
              <div>
                <p className="text-xs font-semibold text-[#EAE6DF]">رصد التقارير المفقودة</p>
                <p className="mt-1 text-xs leading-relaxed text-[#A8A298]">
                  متابعة فورية لالتزام كافة الفروع
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-[#C6B697]" />
              <div>
                <p className="text-xs font-semibold text-[#EAE6DF]">تصدير Excel و PDF</p>
                <p className="mt-1 text-xs leading-relaxed text-[#A8A298]">
                  تقارير رسمية بالريال السعودي
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Left Authentication Surface — Mobile thumb-friendly & PC crisp */}
      <div className="flex items-center justify-center px-4 py-8 sm:px-6 sm:py-12 lg:col-span-7 lg:px-16">
        <div className="w-full max-w-md rounded-2xl border border-[#E6E3DC] bg-white p-6 shadow-xs sm:p-10">
          <div className="mb-6 sm:mb-7">
            <h2 className="text-xl font-bold text-[#161513] sm:text-2xl">
              {isBranchPortal ? 'بوابة الفروع — عماد رزق' : 'تسجيل الدخول'}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#6E6A63] sm:text-sm">
              {isBranchPortal
                ? 'أدخل اسم المستخدم وكلمة المرور الخاصة بالفرع لإرسال تقرير المبيعات اليومي.'
                : 'أدخل اسم المستخدم وكلمة المرور للوصول إلى لوحة التحكم وتقارير المبيعات.'}
            </p>
          </div>

          {displayError && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#B91C1C]/25 bg-[#B91C1C]/5 p-3.5 text-xs leading-relaxed text-[#991B1B]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{displayError}</span>
            </div>
          )}

          <form onSubmit={handleUsernameSubmit} className="space-y-4">
            <div>
              <label htmlFor="erizq-username" className="mb-1.5 block text-xs font-semibold text-[#161513]">
                اسم المستخدم
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
                <input
                  id="erizq-username"
                  type="text"
                  dir="ltr"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={isBranchPortal ? 'branch01' : 'Erizq'}
                  className="min-h-[48px] w-full rounded-xl border border-[#E6E3DC] bg-white py-3 pl-4 pr-10 text-left font-mono text-sm text-[#161513] transition-colors placeholder:text-[#A8A298] focus:border-[#111111] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="erizq-password" className="mb-1.5 block text-xs font-semibold text-[#161513]">
                كلمة المرور
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
                <input
                  id="erizq-password"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-[48px] w-full rounded-xl border border-[#E6E3DC] bg-white py-3 pl-12 pr-10 text-left text-sm text-[#161513] transition-colors placeholder:text-[#A8A298] focus:border-[#111111] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute left-1.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[#6E6A63] hover:text-[#161513]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || loading}
              className="mt-2 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#111111] px-4 py-3 text-sm font-semibold text-[#EAE6DF] transition-colors hover:bg-[#262421] active:scale-[0.99] disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4 text-[#C6B697]" />
              <span>{submitting ? 'جاري التحقق...' : 'تسجيل الدخول'}</span>
            </button>
          </form>

          <div className="mt-6 border-t border-[#E6E3DC] pt-5">
            <p className="text-center text-xs leading-relaxed text-[#6E6A63]">
              يتم إنشاء حسابات الفروع وكلمات المرور من قِبل الإدارة العامة فقط.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
