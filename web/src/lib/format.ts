import dayjs from 'dayjs';
import type { ExecutionStatus } from '../api/types';

export const statusColor: Record<ExecutionStatus, string> = {
  PENDING: 'gold',
  RUNNING: 'processing',
  SUCCEEDED: 'green',
  FAILED: 'red',
  SKIPPED: 'default',
  CANCELLED: 'default',
};

export function formatDateTime(value: string | null | undefined): string {
  return value ? dayjs(value).format('HH:mm:ss DD/MM/YYYY') : '—';
}

export function formatDuration(start: string | null, end: string | null): string {
  if (!start || !end) return '—';
  const ms = dayjs(end).diff(dayjs(start));
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}
