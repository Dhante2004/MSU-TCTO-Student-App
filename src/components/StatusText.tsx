import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MinusCircle,
  RotateCcw,
} from 'lucide-react';
import type { PaymentStatus } from '../types/app';

export function PaymentStatusText({ status }: { status: PaymentStatus }) {
  switch (status) {
    case 'PAID':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
          <CheckCircle2 className="w-3.5 h-3.5" />
          PAID
        </span>
      );
    case 'PENDING SYNC':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0">
          <Clock className="w-3.5 h-3.5" />
          PENDING SYNC
        </span>
      );
    case 'NEEDS REVIEW':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-400 whitespace-nowrap shrink-0">
          <AlertTriangle className="w-3.5 h-3.5" />
          NEEDS REVIEW
        </span>
      );
    case 'REVERSED':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap shrink-0">
          <RotateCcw className="w-3.5 h-3.5" />
          REVERSED
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap shrink-0">
          <MinusCircle className="w-3.5 h-3.5" />
          UNPAID
        </span>
      );
  }
}
