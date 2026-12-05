import React, { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import {
  AlertCircle,
  Building2,
  ClipboardCheck,
  Clock,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Shield,
  ShieldCheck,
  Store,
  User,
} from 'lucide-react';
import { BrandLogo } from '../components/common/BrandLogo';
import { PWAInstallButton } from '../components/common/PWAInstallButton';
import { useAuth } from '../contexts/AuthContext';

interface LoginProps {
  portal?: 'default' | 'branch';
}

type PortalMode = 'admin' | 'branch';

export function Login({ portal = 'default' }: LoginProps) {
  const {
    profile,
    loading,
    authError,
    clearAuthError,
    signInWithUsername,
  } = useAuth();
  const location = useLocation();

  const [activePortal, setActivePortal] = useState<PortalMode>(portal === 'branch' ? 'branch' : 'admin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setActivePortal(portal === 'branch' ? 'branch' : 'admin');
  }, [portal]);

  const isBranchPortal = activePortal === 'branch';

  if (!loading && profile) {
    if (portal === 'branch' && location.search) {
      return <Navigate to={`/submit-report${location.search}`} replace />;
    }
    const state = location.state as { from?: { pathname?: string; search?: string } } | null;
    const fromPath = state?.from?.pathname;
    if (fromPath && fromPath !== '/login' && fromPath !== '/branch' && fromPath !== '/branch-login') {
      return <Navigate to={`${fromPath}${state?.from?.search || ''}`} replace />;
    }
    return <Navigate to="/dashboard" replace />;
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
      {/* Right Brand Panel — Transforms clearly between Admin Obsidian & Branch Warm Editorial */}
      <div
        className={`relative flex flex-col justify-between px-6 py-8 transition-colors duration-200 lg:col-span-5 lg:px-14 lg:py-14 ${
          isBranchPortal
            ? 'border-b border-[#DFD8CA] bg-[#EFECE4] text-[#161513] lg:border-b-0 lg:border-l'
            : 'bg-[#111111] text-[#EAE6DF]'
        }`}
      >
        <div className="flex flex-col items-center text-center lg:items-start lg:text-right">
          <div
            className={`rounded-xl px-4 py-3 ${
              isBranchPortal
                ? 'bg-[#111111] ring-1 ring-[#C6B697]/30'
                : 'bg-black/50 ring-1 ring-[#C6B697]/20'
            }`}
          >
            <BrandLogo className="h-20 w-auto sm:h-24 lg:h-28" />
          </div>

          <div className="mt-5 lg:mt-14">
            <p
              className={`text-[11px] font-semibold tracking-wide sm:text-xs ${
                isBranchPortal ? 'text-[#8F7748]' : 'text-[#C6B697]'
              }`}
            >
              {isBranchPortal
                ? 'بوابة الفروع اليومية · عماد رزق'
                : 'الإدارة العامة والرقابة المالية · عماد رزق'}
            </p>
            <h1
              className={`mt-2.5 text-xl font-bold leading-snug sm:text-2xl lg:text-3xl [text-wrap:balance] ${
                isBranchPortal ? 'text-[#161513]' : 'text-[#EAE6DF]'
              }`}
            >
              {isBranchPortal
                ? 'إرسال تقارير المبيعات اليومية للفرع'
                : 'لوحة الإدارة المركزية لجميع الفروع'}
            </h1>
            <p
              className={`mt-3 hidden max-w-md text-sm leading-7 lg:block ${
                isBranchPortal ? 'text-[#5A564F]' : 'text-[#CFC9BE]'
              }`}
            >
              {isBranchPortal
                ? 'واجهة مبسطة وسريعة للفروع لإدخال الكاش والشبكة والمصروفات والإيداعات يومياً ومتابعة سجل تقارير الفرع فقط.'
                : 'منصة تنفيذية لمتابعة أداء كافة الفروع لحظياً، ورصد التقارير المفقودة وفوارق الإيداع، وتصدير التقارير الرسمية.'}
            </p>
          </div>
        </div>

        <div
          className={`mt-10 hidden pt-8 lg:block ${
            isBranchPortal ? 'border-t border-[#DFD8CA]' : 'border-t border-white/10'
          }`}
        >
          {isBranchPortal ? (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
              <div className="flex items-start gap-3">
                <ClipboardCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#8F7748]" />
                <div>
                  <p className="text-xs font-bold text-[#161513]">إدخال يومي مبسط</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#6E6A63]">
                    تعبئة سريعة من الجوال أو الكمبيوتر
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Store className="mt-0.5 h-5 w-5 shrink-0 text-[#8F7748]" />
                <div>
                  <p className="text-xs font-bold text-[#161513]">مساحة خاصة بالفرع</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#6E6A63]">
                    يعرض تقارير فرعك وحده بخصوصية كاملة
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#8F7748]" />
                <div>
                  <p className="text-xs font-bold text-[#161513]">حالة تقرير اليوم</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#6E6A63]">
                    تأكيد فوري لحفظ التقرير وتوثيقه مباشرة
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#C6B697]" />
                <div>
                  <p className="text-xs font-semibold text-[#EAE6DF]">إدارة حسابات الفروع</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#A8A298]">
                    إنشاء فرع ويوزر مستقل لكل موقع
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
                    تقارير مالية رسمية بالريال السعودي
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Left Authentication Surface */}
      <div className="flex items-center justify-center px-4 py-8 sm:px-6 sm:py-12 lg:col-span-7 lg:px-16">
        <div className="w-full max-w-md rounded-2xl border border-[#E6E3DC] bg-white p-6 shadow-xs sm:p-10">
          {/* Interactive Portal Mode Switcher */}
          <div
            role="tablist"
            aria-label="نوع البوابة"
            className="mb-6 grid grid-cols-2 gap-1.5 rounded-xl bg-[#F6F5F2] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isBranchPortal}
              onClick={() => {
                setActivePortal('admin');
                setLocalError(null);
                clearAuthError();
              }}
              className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                !isBranchPortal
                  ? 'bg-[#111111] text-[#EAE6DF]'
                  : 'text-[#6E6A63] hover:text-[#161513]'
              }`}
            >
              <Shield className={`h-3.5 w-3.5 shrink-0 ${!isBranchPortal ? 'text-[#C6B697]' : ''}`} />
              <span>دخول الإدارة</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isBranchPortal}
              onClick={() => {
                setActivePortal('branch');
                setLocalError(null);
                clearAuthError();
              }}
              className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                isBranchPortal
                  ? 'bg-[#8F7748] text-white'
                  : 'text-[#6E6A63] hover:text-[#161513]'
              }`}
            >
              <Store className="h-3.5 w-3.5 shrink-0" />
              <span>بوابة الفروع</span>
            </button>
          </div>

          <div className="mb-6 sm:mb-7">
            <h2 className="text-xl font-bold text-[#161513] sm:text-2xl">
              {isBranchPortal ? 'دخول حساب الفرع' : 'دخول الإدارة العامة'}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#6E6A63] sm:text-sm">
              {isBranchPortal
                ? 'أدخل رمز الفرع (TH أو RSM أو MOA) وكلمة المرور لفتح بوابة التقارير اليومية.'
                : 'أدخل بيانات حساب الإدارة للوصول إلى لوحة التحكم الشاملة وإدارة الفروع.'}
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
                {isBranchPortal ? 'رمز الفرع (يوزر الدخول)' : 'اسم مستخدم الإدارة'}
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
                  placeholder={isBranchPortal ? 'TH / RSM / MOA' : 'Erizq'}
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
              className={`mt-2 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition-colors active:scale-[0.99] disabled:opacity-60 ${
                isBranchPortal
                  ? 'bg-[#8F7748] text-white hover:bg-[#7A643B]'
                  : 'bg-[#111111] text-[#EAE6DF] hover:bg-[#262421]'
              }`}
            >
              <KeyRound className={`h-4 w-4 ${isBranchPortal ? 'text-white' : 'text-[#C6B697]'}`} />
              <span>
                {submitting
                  ? 'جاري التحقق...'
                  : isBranchPortal
                    ? 'الدخول إلى بوابة الفرع'
                    : 'الدخول إلى لوحة الإدارة'}
              </span>
            </button>
          </form>

          <div className="mt-6 flex flex-col items-center gap-3 border-t border-[#E6E3DC] pt-5">
            <PWAInstallButton variant="login" />
            <p className="text-center text-xs leading-relaxed text-[#6E6A63]">
              يتم توجيهك تلقائياً إلى واجهة الإدارة أو بوابة الفرع حسب صلاحية حسابك المسجلة.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
