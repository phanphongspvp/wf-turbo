import { toInputJson } from '../../../shared/db/json.js';
import { prisma } from '../../../shared/db/prisma.js';
import type { JobQueue } from '../application/ports.js';
import type { ExecutionRecord } from '../domain/execution-types.js';
import { toExecutionRecordFromRaw, type RawExecutionRow } from './execution.mapper.js';

const REAPED_MESSAGE = 'Worker mất kết nối (hết lease), job bị đánh dấu thất bại.';

/**
 * V1 Postgres Job Queue (ADR-002):
 * Dùng Pessimistic Locking (FOR UPDATE SKIP LOCKED) để nhiều Worker lấy job không bị trùng.
 */
export class PostgresJobQueue implements JobQueue {
  constructor(readonly leaseMs = 30_000) {}

  async claimNextPendingJob(): Promise<ExecutionRecord | null> {
    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<RawExecutionRow[]>`
        WITH next_job AS (
          SELECT id
          FROM executions
          WHERE status = 'PENDING'
            AND (next_retry_at IS NULL OR next_retry_at <= NOW())
          ORDER BY next_retry_at ASC NULLS FIRST, created_at ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED
        )
        UPDATE executions e
        SET status = 'RUNNING',
            attempts = e.attempts + 1,
            locked_at = NOW(),
            started_at = COALESCE(e.started_at, NOW()),
            lock_version = e.lock_version + 1,
            updated_at = NOW()
        FROM next_job
        WHERE e.id = next_job.id
        RETURNING
          e.id, e.workflow_id, e.workflow_version, e.trigger_type, e.status,
          e.workflow_snapshot, e.concurrency_policy, e.attempts, e.failure_count,
          e.max_attempts, e.next_retry_at, e.lock_version,
          e.started_at, e.finished_at, e.error_message, e.created_at;
      `;

      const row = rows[0];
      if (!row) return null;

      return toExecutionRecordFromRaw(row);
    });
  }

  async release(executionId: string, lockVersion: number): Promise<boolean> {
    // Tăng lock_version: heartbeat / markFinished của lượt cũ (nếu còn) không ghi đè được
    const count = await prisma.$executeRaw`
      UPDATE executions
      SET status = 'PENDING',
          locked_at = NULL,
          lock_version = lock_version + 1,
          updated_at = NOW()
      WHERE id = ${executionId}::uuid AND status = 'RUNNING' AND lock_version = ${lockVersion}
    `;
    return count === 1;
  }

  async reapExpiredLeases(): Promise<Array<{ id: string; workflowId: string }>> {
    return prisma.$transaction(async (tx) => {
      // SKIP LOCKED: nhiều worker cùng quét không thu hồi trùng; tăng lock_version để
      // worker "zombie" (còn sống nhưng mất lease) không ghi đè được kết quả
      const reaped = await tx.$queryRaw<Array<{ id: string; workflow_id: string }>>`
        WITH stuck AS (
          SELECT id
          FROM executions
          WHERE status = 'RUNNING'
            AND locked_at < NOW() - make_interval(secs => ${this.leaseMs / 1000})
          FOR UPDATE SKIP LOCKED
        )
        UPDATE executions e
        SET status = 'FAILED',
            finished_at = NOW(),
            locked_at = NULL,
            failure_count = e.failure_count + 1,
            lock_version = e.lock_version + 1,
            error_message = ${REAPED_MESSAGE},
            updated_at = NOW()
        FROM stuck
        WHERE e.id = stuck.id
        RETURNING e.id, e.workflow_id;
      `;
      if (reaped.length === 0) return [];

      const ids = reaped.map((r) => r.id);
      await tx.executionStep.updateMany({
        where: { executionId: { in: ids }, status: 'RUNNING' },
        data: { status: 'FAILED', errorMessage: REAPED_MESSAGE, finishedAt: new Date() },
      });
      // Event vào outbox trong cùng transaction với việc thu hồi (ADR-008)
      await tx.eventOutbox.createMany({
        data: reaped.map((r) => ({
          topic: 'execution.failed',
          payload: toInputJson({
            executionId: r.id,
            workflowId: r.workflow_id,
            errorMessage: REAPED_MESSAGE,
          }),
        })),
      });
      return reaped.map((r) => ({ id: r.id, workflowId: r.workflow_id }));
    });
  }
}
