import React from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import type { BadgeTone } from '@/components/ui';

export interface FeedbackState {
  type: 'success' | 'error';
  message: string;
}

export const FeedbackBanner: React.FC<{
  feedback: FeedbackState | null;
  onDismiss: () => void;
}> = ({ feedback, onDismiss }) => {
  if (!feedback) return null;
  const isSuccess = feedback.type === 'success';
  return (
    <div
      role={isSuccess ? 'status' : 'alert'}
      className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-center justify-between gap-3 ${
        isSuccess
          ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-100'
          : 'bg-rose-950/50 border-rose-500/40 text-rose-100'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {isSuccess ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
        ) : (
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
        )}
        <span className="truncate">{feedback.message}</span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        className="text-current/70 hover:text-current shrink-0"
        aria-label="Dismiss notification"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

export const ROLE_META: Record<string, { label: string; tone: BadgeTone }> = {
  SUPER_ADMIN: { label: 'SUPER ADMIN', tone: 'gold' },
  crm_operator: { label: 'Operator', tone: 'blue' },
  receipt_officer: { label: 'Receipt Officer', tone: 'teal' },
  overview_viewer: { label: 'Overview Board', tone: 'neutral' },
};

export {
  formatPrizeTierLabel,
  getPrizeTierBadgeMeta,
} from '@/utils/prizeTierCatalog';

export const PRIZE_TIER_META: Record<string, { label: string; tone: BadgeTone }> = {
  grand: { label: 'GRAND PRIZE', tone: 'gold' },
  main: { label: 'MAIN PRIZE', tone: 'blue' },
  special: { label: 'SPECIAL PRIZE', tone: 'teal' },
  lucky: { label: 'LUCKY DRAW', tone: 'neutral' },
};

export function formatDateTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatUptime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function csvEscape(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
