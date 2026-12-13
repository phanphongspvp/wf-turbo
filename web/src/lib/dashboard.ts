import type { ExecutionSummary } from '../api/types';

export interface DashboardSummary {
  active: number;
  last24h: number;
  failed24h: number;
  recent: ExecutionSummary[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function summarize(executions: ExecutionSummary[], now: Date = new Date()): DashboardSummary {
  const cutoff = now.getTime() - DAY_MS;
  const last24h = executions.filter((row) => new Date(row.createdAt).getTime() >= cutoff);

  return {
    active: executions.filter((row) => row.status === 'PENDING' || row.status === 'RUNNING').length,
    last24h: last24h.length,
    failed24h: last24h.filter((row) => row.status === 'FAILED').length,
    recent: executions.slice(0, 20),
  };
}
