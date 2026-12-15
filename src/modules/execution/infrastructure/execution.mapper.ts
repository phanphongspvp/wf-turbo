import type { Execution } from '@prisma/client';
import { z } from 'zod';
import type { ExecutionRecord, WorkflowSnapshot } from '../domain/execution-types.js';

// Một nguồn parse duy nhất cho dữ liệu JSON/trạng thái đọc từ DB (#17):
// validate tại biên thay vì ép kiểu `as`, sai dữ liệu sẽ fail-fast.

const executionStatusSchema = z.enum([
  'PENDING',
  'RUNNING',
  'SUCCEEDED',
  'FAILED',
  'SKIPPED',
  'CANCELLED',
]);
const triggerTypeSchema = z.enum(['manual', 'schedule', 'retry']);
const concurrencyPolicySchema = z.enum(['ALLOW', 'FORBID', 'REPLACE']);

const httpConfigSchema = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  url: z.string(),
  headers: z.record(z.string()).optional(),
  body: z.unknown().optional(),
  timeoutMs: z.number().optional(),
});

const conditionConfigSchema = z.object({
  field: z.string(),
  operator: z.enum(['eq', 'neq', 'gt', 'lt', 'contains']),
  value: z.union([z.string(), z.number(), z.boolean()]),
});

const delayConfigSchema = z.object({ durationMs: z.number() });

const snapshotStepSchema = z.discriminatedUnion('type', [
  z.object({
    stepKey: z.string(),
    type: z.literal('http'),
    config: httpConfigSchema,
    nextStepKey: z.string().nullable(),
  }),
  z.object({
    stepKey: z.string(),
    type: z.literal('condition'),
    config: conditionConfigSchema,
    onTrueStepKey: z.string().nullable(),
    onFalseStepKey: z.string().nullable(),
  }),
  z.object({
    stepKey: z.string(),
    type: z.literal('delay'),
    config: delayConfigSchema,
    nextStepKey: z.string().nullable(),
  }),
]);

const workflowSnapshotSchema = z.object({
  workflowId: z.string(),
  userId: z.string().optional(),
  name: z.string(),
  version: z.number(),
  steps: z.array(snapshotStepSchema),
});

function parseWorkflowSnapshot(value: unknown): WorkflowSnapshot {
  return workflowSnapshotSchema.parse(value);
}

// Row thô của câu UPDATE ... RETURNING trong PostgresJobQueue (snake_case)
export interface RawExecutionRow {
  id: string;
  workflow_id: string;
  workflow_version: number;
  trigger_type: string;
  status: string;
  workflow_snapshot: unknown;
  concurrency_policy: string;
  attempts: number;
  failure_count: number;
  max_attempts: number;
  next_retry_at: Date | null;
  lock_version: number;
  started_at: Date | null;
  finished_at: Date | null;
  error_message: string | null;
  created_at: Date;
}

export function toExecutionRecord(row: Execution): ExecutionRecord {
  return {
    id: row.id,
    workflowId: row.workflowId,
    workflowVersion: row.workflowVersion,
    triggerType: triggerTypeSchema.parse(row.triggerType),
    status: executionStatusSchema.parse(row.status),
    workflowSnapshot: parseWorkflowSnapshot(row.workflowSnapshot),
    concurrencyPolicy: concurrencyPolicySchema.parse(row.concurrencyPolicy),
    attempts: row.attempts,
    failureCount: row.failureCount,
    maxAttempts: row.maxAttempts,
    nextRetryAt: row.nextRetryAt,
    lockVersion: row.lockVersion,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    errorMessage: row.errorMessage,
    createdAt: row.createdAt,
  };
}

export function toExecutionRecordFromRaw(row: RawExecutionRow): ExecutionRecord {
  return {
    id: row.id,
    workflowId: row.workflow_id,
    workflowVersion: row.workflow_version,
    triggerType: triggerTypeSchema.parse(row.trigger_type),
    status: executionStatusSchema.parse(row.status),
    workflowSnapshot: parseWorkflowSnapshot(row.workflow_snapshot),
    concurrencyPolicy: concurrencyPolicySchema.parse(row.concurrency_policy),
    attempts: row.attempts,
    failureCount: row.failure_count,
    maxAttempts: row.max_attempts,
    nextRetryAt: row.next_retry_at,
    lockVersion: row.lock_version,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    errorMessage: row.error_message,
    createdAt: row.created_at,
  };
}
