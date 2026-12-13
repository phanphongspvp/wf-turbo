import { apiFetch } from './client';
import type {
  ExecutionAccepted,
  ExecutionDetail,
  ExecutionLog,
  ExecutionStatus,
  ExecutionSummary,
  Page,
} from './types';

interface ListOptions {
  cursor?: string | null;
  limit?: number;
  status?: ExecutionStatus;
}

function query(options: ListOptions): string {
  const params = new URLSearchParams();
  if (options.cursor) params.set('cursor', options.cursor);
  if (options.limit) params.set('limit', String(options.limit));
  if (options.status) params.set('status', options.status);
  const value = params.toString();
  return value ? `?${value}` : '';
}

export function startExecution(workflowId: string, idempotencyKey?: string): Promise<ExecutionAccepted> {
  return apiFetch(`/workflows/${workflowId}/executions`, {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
  });
}

export function retryExecution(id: string, idempotencyKey?: string): Promise<ExecutionAccepted> {
  return apiFetch(`/executions/${id}/retry`, {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
  });
}

export function cancelExecution(id: string): Promise<{ executionId: string; status: string }> {
  return apiFetch(`/executions/${id}/cancel`, { method: 'POST' });
}

export function getExecution(id: string): Promise<ExecutionDetail> {
  return apiFetch(`/executions/${id}`);
}

export function listWorkflowExecutions(
  workflowId: string,
  options: ListOptions = {},
): Promise<Page<ExecutionSummary>> {
  return apiFetch(`/workflows/${workflowId}/executions${query(options)}`);
}

export function listExecutions(options: ListOptions = {}): Promise<Page<ExecutionSummary>> {
  return apiFetch(`/executions${query(options)}`);
}

export function listLogs(executionId: string, limit = 200): Promise<{ data: ExecutionLog[] }> {
  return apiFetch(`/executions/${executionId}/logs?limit=${limit}`);
}
