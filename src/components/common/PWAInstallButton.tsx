import React, { useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'sidebar' | 'login';
  collapsed?: boolean;
}

export function PWAInstallButton({ variant = 'header', collapsed = false }: PWAInstallButtonProps) {
  const { bi } = useLanguage();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      const result = await install();
      if (result === 'unavailable') {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  const buttonClasses =
    variant === 'sidebar'
      ? 'flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#C6B697]/30 bg-[#262421] px-3 py-2 text-xs font-semibold text-[#EAE6DF] transition-colors hover:bg-[#322F2B] whitespace-nowrap'
      : variant === 'login'
        ? 'inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-[#DFD8CA] bg-white px-4 py-2 text-xs font-semibold text-[#161513] transition-colors hover:bg-[#FAF7F0] whitespace-nowrap'
        : 'inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#DFD8CA] bg-[#FAF7F0] px-3 text-xs font-semibold text-[#161513] transition-colors hover:bg-[#F1EAE0] whitespace-nowrap';

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title={bi('تثبيت تطبيق عماد رزق على الجوال', 'Install EMAD RIZQ App')}
        className={buttonClasses}
      >
        {variant === 'sidebar' ? (
          <Smartphone className="h-4 w-4 shrink-0 text-[#C6B697]" />
        ) : (
          <Download className="h-4 w-4 shrink-0 text-[#8F7748]" />
        )}
        {(!collapsed || variant !== 'sidebar') && (
          <span className={variant === 'header' ? 'hidden sm:inline' : ''}>
            {bi('تثبيت التطبيق', 'Install App')}
          </span>
        )}
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#E6E3DC] bg-white p-6 text-start shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#E6E3DC] pb-4">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt={bi('عماد رزق', 'EMAD RIZQ')}
                  className="h-12 w-12 shrink-0 rounded-xl border border-[#E6E3DC] object-cover"
                />
                <div>
                  <h3 className="text-sm font-bold text-[#161513]">
                    {bi('تثبيت تطبيق عماد رزق', 'Install EMAD RIZQ App')}
                  </h3>
                  <p className="mt-0.5 text-xs text-[#6E6A63]">
                    {bi(
                      'وصول سريع مباشر من شاشة الجوال مثل التطبيقات الرسمية',
                      'Instant access right from your mobile home screen like a native app',
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label={bi('إغلاق', 'Close')}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#6E6A63] hover:bg-[#F6F5F2] hover:text-[#111111]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="mt-4 space-y-3 text-xs leading-relaxed text-[#161513]">
                <p className="font-semibold text-[#8F7748]">
                  {bi('خطوات التثبيت على الآيفون والآيباد (Safari):', 'How to install on iPhone & iPad (Safari):')}
                </p>
                <ol className="space-y-2.5 text-[#5A564F]">
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#111111] font-mono text-[11px] font-bold text-[#C6B697]">
                      1
                    </span>
                    <span>
                      {bi('تأكد من فتح رابط النظام في متصفح ', 'Open the system link in ')}
                      <strong>Safari</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#111111] font-mono text-[11px] font-bold text-[#C6B697]">
                      2
                    </span>
                    <span className="flex flex-wrap items-center gap-1">
                      {bi('اضغط على زر ', 'Tap the ')}
                      <strong>{bi('المشاركة', 'Share')}</strong>
                      <Share className="inline h-3.5 w-3.5 text-[#8F7748]" />
                      {bi('في الشريط السفلي للمتصفح.', 'button in the bottom bar.')}
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#111111] font-mono text-[11px] font-bold text-[#C6B697]">
                      3
                    </span>
                    <span className="flex flex-wrap items-center gap-1">
                      {bi('مرّر للأسفل واختر ', 'Scroll down and select ')}
                      <strong>{bi('«إضافة إلى الشاشة الرئيسية»', '"Add to Home Screen"')}</strong>
                      <PlusSquare className="inline h-3.5 w-3.5 text-[#8F7748]" />
                      {bi('ثم اضغط ', 'then tap ')}
                      <strong>{bi('«إضافة»', '"Add"')}</strong>.
                    </span>
                  </li>
                </ol>
              </div>
            ) : (
              <div className="mt-4 space-y-4 text-xs leading-relaxed text-[#161513]">
                <div className="space-y-2">
                  <p className="font-semibold text-[#8F7748]">
                    {bi('على الأندرويد أو الكمبيوتر (Chrome / Edge):', 'On Android or Desktop (Chrome / Edge):')}
                  </p>
                  <ol className="space-y-2 text-[#5A564F]">
                    <li className="flex items-start gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#111111] font-mono text-[11px] font-bold text-[#C6B697]">
                        1
                      </span>
                      <span>
                        {bi(
                          'اضغط على قائمة المتصفح (⋮) في أعلى الشاشة، أو أيقونة التثبيت في شريط العنوان.',
                          'Click the browser menu (⋮) at the top or the install icon in the address bar.',
                        )}
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#111111] font-mono text-[11px] font-bold text-[#C6B697]">
                        2
                      </span>
                      <span>
                        {bi('اختر ', 'Select ')}
                        <strong>{bi('«تثبيت التطبيق»', '"Install App"')}</strong>
                        {bi(' أو ', ' or ')}
                        <strong>{bi('«الإضافة إلى الشاشة الرئيسية»', '"Add to Home Screen"')}</strong>
                        {bi(' ثم أكد التثبيت.', ' and confirm.')}
                      </span>
                    </li>
                  </ol>
                </div>

                <div className="space-y-2 border-t border-[#E6E3DC] pt-3">
                  <p className="font-semibold text-[#8F7748]">
                    {bi('على الآيفون (Safari):', 'On iPhone (Safari):')}
                  </p>
                  <p className="text-[#5A564F]">
                    {bi('اضغط زر ', 'Tap the ')}
                    <strong>{bi('المشاركة (Share)', 'Share')}</strong>
                    {bi(' أسفل المتصفح ثم اختر ', ' button below, then select ')}
                    <strong>{bi('«إضافة إلى الشاشة الرئيسية»', '"Add to Home Screen"')}</strong>.
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-xl bg-[#111111] py-2.5 text-xs font-bold text-[#EAE6DF] transition-colors hover:bg-[#262421]"
            >
              {bi('حسناً، فهمت', 'Got it')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
