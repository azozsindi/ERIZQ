import React, { useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'sidebar' | 'login';
  collapsed?: boolean;
}

export function PWAInstallButton({ variant = 'header', collapsed = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Automatically suppress once running inside the installed standalone app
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
        title="تثبيت تطبيق عماد رزق على الجوال"
        className={buttonClasses}
      >
        {variant === 'sidebar' ? (
          <Smartphone className="h-4 w-4 shrink-0 text-[#C6B697]" />
        ) : (
          <Download className="h-4 w-4 shrink-0 text-[#8F7748]" />
        )}
        {(!collapsed || variant !== 'sidebar') && (
          <span className={variant === 'header' ? 'hidden sm:inline' : ''}>تثبيت التطبيق</span>
        )}
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#E6E3DC] bg-white p-6 text-right shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#E6E3DC] pb-4">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="عماد رزق"
                  className="h-12 w-12 shrink-0 rounded-xl border border-[#E6E3DC] object-cover"
                />
                <div>
                  <h3 className="text-sm font-bold text-[#161513]">تثبيت تطبيق عماد رزق</h3>
                  <p className="mt-0.5 text-xs text-[#6E6A63]">
                    وصول سريع مباشر من شاشة الجوال مثل التطبيقات الرسمية
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="إغلاق"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#6E6A63] hover:bg-[#F6F5F2] hover:text-[#111111]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="mt-4 space-y-3 text-xs leading-relaxed text-[#161513]">
                <p className="font-semibold text-[#8F7748]">خطوات التثبيت على الآيفون والآيباد (Safari):</p>
                <ol className="space-y-2.5 text-[#5A564F]">
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#111111] font-mono text-[11px] font-bold text-[#C6B697]">
                      1
                    </span>
                    <span>تأكد من فتح رابط النظام في متصفح <strong>Safari</strong>.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#111111] font-mono text-[11px] font-bold text-[#C6B697]">
                      2
                    </span>
                    <span className="flex flex-wrap items-center gap-1">
                      اضغط على زر <strong>المشاركة</strong>
                      <Share className="inline h-3.5 w-3.5 text-[#8F7748]" />
                      في الشريط السفلي للمتصفح.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#111111] font-mono text-[11px] font-bold text-[#C6B697]">
                      3
                    </span>
                    <span className="flex flex-wrap items-center gap-1">
                      مرّر للأسفل واختر <strong>«إضافة إلى الشاشة الرئيسية»</strong>
                      <PlusSquare className="inline h-3.5 w-3.5 text-[#8F7748]" />
                      ثم اضغط <strong>«إضافة»</strong>.
                    </span>
                  </li>
                </ol>
              </div>
            ) : (
              <div className="mt-4 space-y-4 text-xs leading-relaxed text-[#161513]">
                <div className="space-y-2">
                  <p className="font-semibold text-[#8F7748]">على الأندرويد أو الكمبيوتر (Chrome / Edge):</p>
                  <ol className="space-y-2 text-[#5A564F]">
                    <li className="flex items-start gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#111111] font-mono text-[11px] font-bold text-[#C6B697]">
                        1
                      </span>
                      <span>اضغط على قائمة المتصفح (⋮) في أعلى الشاشة، أو أيقونة التثبيت في شريط العنوان.</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#111111] font-mono text-[11px] font-bold text-[#C6B697]">
                        2
                      </span>
                      <span>اختر <strong>«تثبيت التطبيق»</strong> أو <strong>«الإضافة إلى الشاشة الرئيسية»</strong> ثم أكد التثبيت.</span>
                    </li>
                  </ol>
                </div>

                <div className="border-t border-[#E6E3DC] pt-3 space-y-2">
                  <p className="font-semibold text-[#8F7748]">على الآيفون (Safari):</p>
                  <p className="text-[#5A564F]">
                    اضغط زر <strong>المشاركة (Share)</strong> أسفل المتصفح ثم اختر{' '}
                    <strong>«إضافة إلى الشاشة الرئيسية»</strong>.
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-xl bg-[#111111] py-2.5 text-xs font-bold text-[#EAE6DF] transition-colors hover:bg-[#262421]"
            >
              حسناً، فهمت
            </button>
          </div>
        </div>
      )}
    </>
  );
}
