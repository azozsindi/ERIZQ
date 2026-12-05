import React from 'react';
import { WifiOff } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { useOnlineStatus } from '../../hooks/usePWAInstall';

export function OfflineIndicator() {
  const { bi } = useLanguage();
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed bottom-20 end-4 z-50 flex items-center gap-2 rounded-xl border border-[#D69E2E]/40 bg-[#111111] px-3.5 py-2.5 text-xs font-medium text-[#EAE6DF] shadow-xl lg:bottom-5"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-[#C6B697]" />
      <span>{bi('لا يوجد اتصال بالإنترنت — وضع التصفح المؤقت', 'Offline — Viewing cached data')}</span>
    </div>
  );
}
