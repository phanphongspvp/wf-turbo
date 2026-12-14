import type { ExecutionRecord } from '../domain/execution-types.js';

const REDACTED = '[REDACTED]';

// Response cho API: bỏ trường nội bộ (lockVersion, maxAttempts, workflowSnapshot) — #18
export interface ExecutionSummaryResponse {
  id: string;
  workflowId: string;
  workflowName: string;
  workflowVersion: number;
  triggerType: string;
  status: string;
  concurrencyPolicy: string;
  attempts: number;
  failureCount: number;
  nextRetryAt: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  errorMessage: string | null;
  createdAt: Date;
}

export interface ExecutionStepResponse {
  id: string;
  stepKey: string;
  stepType: string;
  attempt: number;
  status: string;
  input: unknown;
  output: unknown;
  errorMessage: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
}

export interface ExecutionDetailResponse extends ExecutionSummaryResponse {
  steps: ExecutionStepResponse[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Che value của header trước khi trả API (#5): giữ tên header để còn debug, không lộ secret
function redactHeaders(headers: unknown): unknown {
  if (!isRecord(headers)) return headers;
  const masked: Record<string, string> = {};
  for (const name of Object.keys(headers)) {
    masked[name] = REDACTED;
  }
  return masked;
}

function redactStepInput(input: unknown): unknown {
  if (!isRecord(input) || input.headers === undefined) return input;
  return { ...input, headers: redactHeaders(input.headers) };
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asDate(value: unknown): Date | null {
  return value instanceof Date ? value : null;
}

function toStepResponse(step: unknown): ExecutionStepResponse {
  const row = isRecord(step) ? step : {};
  return {
    id: asString(row.id, ''),
    stepKey: asString(row.stepKey, ''),
    stepType: asString(row.stepType, ''),
    attempt: typeof row.attempt === 'number' ? row.attempt : 1,
    status: asString(row.status, ''),
    input: redactStepInput(row.input),
    output: row.output ?? null,
    errorMessage: asNullableString(row.errorMessage),
    startedAt: asDate(row.startedAt),
    finishedAt: asDate(row.finishedAt),
  };
}

export function toExecutionSummary(record: ExecutionRecord): ExecutionSummaryResponse {
  return {
    id: record.id,
    workflowId: record.workflowId,
    workflowName: record.workflowSnapshot.name,
    workflowVersion: record.workflowVersion,
    triggerType: record.triggerType,
    status: record.status,
    concurrencyPolicy: record.concurrencyPolicy,
    attempts: record.attempts,
    failureCount: record.failureCount,
    nextRetryAt: record.nextRetryAt,
    startedAt: record.startedAt,
    finishedAt: record.finishedAt,
    errorMessage: record.errorMessage,
    createdAt: record.createdAt,
  };
}

export function toExecutionDetail(
  record: ExecutionRecord & { steps: unknown[] },
): ExecutionDetailResponse {
  return {
    ...toExecutionSummary(record),
    steps: record.steps.map(toStepResponse),
  };
}
