import React, { createContext, useCallback, useContext, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

type ToastVariant = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
}

interface ToastContextValue {
  notify: (variant: ToastVariant, title: string, description?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (variant: ToastVariant, title: string, description?: string) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setItems((prev) => [...prev.slice(-3), { id, variant, title, description }]);
      setTimeout(() => dismiss(id), 5000);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div
        aria-live="polite"
        className="no-print fixed bottom-5 left-5 z-50 flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2.5"
      >
        {items.map((item) => {
          const styles = {
            success: 'border-[#15803D]/30 bg-white text-[#161513]',
            error: 'border-[#B91C1C]/30 bg-white text-[#161513]',
            warning: 'border-[#D69E2E]/40 bg-white text-[#161513]',
            info: 'border-[#111111]/25 bg-white text-[#161513]',
          }[item.variant];

          const icon = {
            success: <CheckCircle2 className="h-5 w-5 shrink-0 text-[#15803D]" />,
            error: <AlertCircle className="h-5 w-5 shrink-0 text-[#B91C1C]" />,
            warning: <AlertCircle className="h-5 w-5 shrink-0 text-[#B45309]" />,
            info: <Info className="h-5 w-5 shrink-0 text-[#111111]" />,
          }[item.variant];

          return (
            <div
              key={item.id}
              className={`flex items-start gap-3 rounded-xl border p-4 shadow-lg transition-all ${styles}`}
            >
              <div className="mt-0.5">{icon}</div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#161513]">{item.title}</p>
                {item.description && (
                  <p className="mt-0.5 text-xs leading-relaxed text-[#6E6A63]">{item.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label="إغلاق الإشعار"
                className="rounded-md p-1 text-[#6E6A63] transition-colors hover:bg-[#F6F5F2] hover:text-[#161513]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
