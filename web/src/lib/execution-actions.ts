export function isExecutionActive(status: string): boolean {
  return status === 'PENDING' || status === 'RUNNING';
}

export function canRetry(status: string): boolean {
  return status === 'FAILED';
}

export function canCancel(status: string): boolean {
  return isExecutionActive(status);
}
