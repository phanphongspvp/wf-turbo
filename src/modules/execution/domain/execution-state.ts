import type { ExecutionStatus } from './execution-types.js';

const ALLOWED_TRANSITIONS: Record<ExecutionStatus, ExecutionStatus[]> = {
  PENDING: ['RUNNING', 'CANCELLED'],
  RUNNING: ['SUCCEEDED', 'FAILED', 'CANCELLED'],
  SUCCEEDED: [],
  FAILED: [],
  CANCELLED: [],
};

export function canTransition(from: ExecutionStatus, to: ExecutionStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

// Business rule nằm ở Domain để mọi entrypoint (API, Worker, Scheduler) đều tuân theo
export function canRetryExecution(status: ExecutionStatus): boolean {
  return status === 'FAILED';
}

export function canCancelExecution(status: ExecutionStatus): boolean {
  return status === 'PENDING' || status === 'RUNNING';
}
