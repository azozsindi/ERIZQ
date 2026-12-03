import React from 'react';
import { AlertCircle, CheckCircle2, Clock, Edit3, MinusCircle } from 'lucide-react';
import { ReportStatus } from '../../types/erizq';
import { REPORT_STATUS_LABELS } from '../../utils/finance';

export function ReportStatusText({ status }: { status: ReportStatus | 'missing' }) {
  if (status === 'missing') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B91C1C] whitespace-nowrap">
        <MinusCircle className="h-3.5 w-3.5 shrink-0" />
        <span>لم يتم الإرسال</span>
      </span>
    );
  }

  const map: Record<ReportStatus, { color: string; icon: React.ReactNode }> = {
    submitted: {
      color: 'text-[#262421]',
      icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />,
    },
    approved: {
      color: 'text-[#15803D]',
      icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />,
    },
    pending_approval: {
      color: 'text-[#B45309]',
      icon: <Clock className="h-3.5 w-3.5 shrink-0" />,
    },
    needs_amendment: {
      color: 'text-[#B91C1C]',
      icon: <Edit3 className="h-3.5 w-3.5 shrink-0" />,
    },
  };

  const entry = map[status] || {
    color: 'text-[#6E6A63]',
    icon: <AlertCircle className="h-3.5 w-3.5 shrink-0" />,
  };

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${entry.color}`}>
      {entry.icon}
      <span>{REPORT_STATUS_LABELS[status]}</span>
    </span>
  );
}

export function ActiveStatusText({ status }: { status: 'active' | 'inactive' }) {
  if (status === 'active') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>نشط</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6A63] whitespace-nowrap">
      <MinusCircle className="h-3.5 w-3.5 shrink-0" />
      <span>موقوف</span>
    </span>
  );
}
