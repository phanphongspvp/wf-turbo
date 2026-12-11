import type { ExecutionStatus } from './execution-types.js';

// State machine thực tế nằm trong điều kiện WHERE của SQL (optimistic lock + status guard).
// Ở đây chỉ giữ các business rule cần cho việc quyết định hành động của use-case.

// Business rule nằm ở Domain để mọi entrypoint (API, Worker, Scheduler) đều tuân theo
export function canRetryExecution(status: ExecutionStatus): boolean {
  return status === 'FAILED';
}

export function canCancelExecution(status: ExecutionStatus): boolean {
  return status === 'PENDING' || status === 'RUNNING';
}
