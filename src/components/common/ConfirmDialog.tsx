import React from 'react';
import { X } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  variant?: 'primary' | 'danger';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  variant = 'primary',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { bi } = useLanguage();
  if (!open) return null;

  const resolvedCancel = cancelLabel || bi('إلغاء', 'Cancel');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111111]/35 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-base font-bold text-[#161513]">{title}</h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            aria-label={bi('إغلاق', 'Close')}
            className="rounded-lg p-1 text-[#6E6A63] hover:bg-[#F6F5F2] hover:text-[#161513]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2.5 text-sm leading-relaxed text-[#6E6A63]">{description}</p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="rounded-lg border border-[#E6E3DC] bg-white px-4 py-2 text-sm font-medium text-[#161513] transition-colors hover:bg-[#F6F5F2] disabled:opacity-50"
          >
            {resolvedCancel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors disabled:opacity-50 ${
              variant === 'danger'
                ? 'bg-[#B91C1C] hover:bg-[#B82836]'
                : 'bg-[#111111] hover:bg-[#262421]'
            }`}
          >
            {loading ? bi('جاري التنفيذ...', 'Processing...') : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
