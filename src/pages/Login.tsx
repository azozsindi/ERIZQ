import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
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
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export function Login() {
  const {
    profile,
    loading,
    needsSetup,
    suggestedUsername,
    authError,
    clearAuthError,
    setupAdmin,
    signInWithUsername,
  } = useAuth();

  const [fullName, setFullName] = useState('مدير النظام');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (needsSetup && !username && suggestedUsername) {
      setUsername(suggestedUsername);
    }
  }, [needsSetup, suggestedUsername, username]);

  if (!loading && profile) {
    return <Navigate to={profile.role === 'employee' ? '/submit-report' : '/dashboard'} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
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

    if (needsSetup) {
      if (password.length < 6) {
        setLocalError('كلمة المرور يجب أن تكون 6 أحرف على الأقل.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('كلمة المرور وتأكيدها غير متطابقين.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (needsSetup) {
        await setupAdmin(trimmedUser, password, fullName);
      } else {
        await signInWithUsername(trimmedUser, password);
      }
    } catch {
      // Handled via authError
    } finally {
      setSubmitting(false);
    }
  };

  const displayError = localError || authError;

  return (
    <div className="min-h-screen bg-[#F5F7F5] lg:grid lg:grid-cols-12 lg:items-stretch">
      {/* Right Editorial Brand Panel (RTL) */}
      <div className="relative flex flex-col justify-between bg-[#123D2C] px-8 py-10 text-white lg:col-span-5 lg:px-14 lg:py-14">
        <div>
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#C5A45A]/45 bg-[#1D5B40] font-mono text-lg font-bold tracking-wider text-[#C5A45A]">
              E
            </div>
            <div>
              <span className="block text-xl font-bold tracking-wide text-white">ERIZQ</span>
              <span className="block text-xs text-[#C8DBD2]">نظام إدارة تقارير المبيعات اليومية</span>
            </div>
          </div>

          <div className="mt-12 lg:mt-20">
            <p className="text-xs font-medium tracking-wide text-[#C5A45A]">
              الرقابة المالية المركزية للفروع · المملكة العربية السعودية
            </p>
            <h1 className="mt-3 text-3xl font-bold leading-snug text-white lg:text-4xl [text-wrap:balance]">
              إدارة المبيعات اليومية والتدقيق المالي بدقة مؤسسية
            </h1>
            <p className="mt-4 max-w-md text-sm leading-7 text-[#D4E2DC]">
              منصة مستقلة وموحدة لإدخال تقارير الكاش والشبكة والمصروفات والإيداعات يومياً بتوقيت الرياض، مع منع
              التكرار وحساب فوارق الإيداع وسجل تدقيق غير قابل للتعديل.
            </p>
          </div>
        </div>

        <div className="mt-10 border-t border-white/12 pt-8">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#C5A45A]" />
              <div>
                <p className="text-xs font-semibold text-white">عزل بيانات الفروع</p>
                <p className="mt-1 text-xs leading-relaxed text-[#B9CFC5]">
                  صلاحيات محكمة للمديرين والموظفين
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-[#C5A45A]" />
              <div>
                <p className="text-xs font-semibold text-white">رصد التقارير المفقودة</p>
                <p className="mt-1 text-xs leading-relaxed text-[#B9CFC5]">
                  متابعة فورية لالتزام كافة الفروع
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-[#C5A45A]" />
              <div>
                <p className="text-xs font-semibold text-white">تصدير Excel و PDF</p>
                <p className="mt-1 text-xs leading-relaxed text-[#B9CFC5]">
                  تقارير رسمية بالريال السعودي
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Left Authentication Surface — Username & Password */}
      <div className="flex items-center justify-center px-6 py-12 lg:col-span-7 lg:px-16">
        <div className="w-full max-w-md rounded-xl border border-[#E2E8E4] bg-white p-8 sm:p-10">
          <div className="mb-7">
            <h2 className="text-2xl font-bold text-[#1E2923]">
              {needsSetup ? 'تفعيل حساب مدير النظام الأول' : 'تسجيل الدخول إلى ERIZQ'}
            </h2>
            <p className="mt-1.5 text-sm text-[#64746C]">
              {needsSetup
                ? 'قم بتعيين كلمة المرور لحساب مدير النظام للبدء في إدارة الفروع وحسابات الموظفين.'
                : 'أدخل اسم المستخدم وكلمة المرور الخاصة بك للوصول إلى نظام المبيعات اليومية.'}
            </p>
          </div>

          {displayError && (
            <div className="mb-6 flex items-start gap-2.5 rounded-lg border border-[#DC3545]/25 bg-[#DC3545]/5 p-3.5 text-xs leading-relaxed text-[#A61E2B]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{displayError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {needsSetup && (
              <div>
                <label htmlFor="erizq-fullname" className="mb-1.5 block text-xs font-semibold text-[#1E2923]">
                  الاسم الكامل للمدير
                </label>
                <div className="relative">
                  <UserCheck className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64746C]" />
                  <input
                    id="erizq-fullname"
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="مدير النظام"
                    className="w-full rounded-lg border border-[#E2E8E4] bg-white py-2.5 pl-4 pr-10 text-sm text-[#1E2923] transition-colors placeholder:text-[#9AA59F] focus:border-[#123D2C] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="erizq-username" className="mb-1.5 block text-xs font-semibold text-[#1E2923]">
                اسم المستخدم
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64746C]" />
                <input
                  id="erizq-username"
                  type="text"
                  dir="ltr"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Erizq"
                  className="w-full rounded-lg border border-[#E2E8E4] bg-white py-2.5 pl-4 pr-10 text-left font-mono text-sm text-[#1E2923] transition-colors placeholder:text-[#9AA59F] focus:border-[#123D2C] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="erizq-password" className="mb-1.5 block text-xs font-semibold text-[#1E2923]">
                {needsSetup ? 'تعيين كلمة المرور' : 'كلمة المرور'}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64746C]" />
                <input
                  id="erizq-password"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-[#E2E8E4] bg-white py-2.5 pl-10 pr-10 text-left text-sm text-[#1E2923] transition-colors placeholder:text-[#9AA59F] focus:border-[#123D2C] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64746C] hover:text-[#1E2923]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {needsSetup && (
              <div>
                <label htmlFor="erizq-confirm-password" className="mb-1.5 block text-xs font-semibold text-[#1E2923]">
                  تأكيد كلمة المرور
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64746C]" />
                  <input
                    id="erizq-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-[#E2E8E4] bg-white py-2.5 pl-4 pr-10 text-left text-sm text-[#1E2923] transition-colors placeholder:text-[#9AA59F] focus:border-[#123D2C] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || loading}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-[#123D2C] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1D5B40] disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" />
              <span>
                {submitting
                  ? 'جاري التحقق...'
                  : needsSetup
                    ? 'تفعيل حساب المدير والدخول'
                    : 'تسجيل الدخول'}
              </span>
            </button>
          </form>

          <div className="mt-7 border-t border-[#E2E8E4] pt-5">
            <p className="text-center text-xs leading-relaxed text-[#64746C]">
              {needsSetup
                ? 'بعد تفعيل حساب المدير تُغلق صفحة الإعداد تلقائياً ويتم حفظ كلمة المرور مشفّرة بشكل آمن.'
                : 'يتم إنشاء اسم المستخدم وكلمة المرور وتعيين الفرع من قِبل مدير النظام.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
