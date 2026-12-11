import type { Prisma } from '@prisma/client';
import { prisma } from '../../../shared/db/prisma.js';
import type { SnapshotStep } from '../domain/execution-types.js';

// Các thao tác ghi bảng execution_steps, tách khỏi PrismaExecutionRepository để giữ file gọn.

const CANCELLED_STEP_MESSAGE = 'Bước bị dừng vì execution đã bị hủy.';

// Đóng các bước còn RUNNING của execution vừa bị hủy, trong cùng transaction với lệnh hủy.
// Không phụ thuộc worker: worker có thể đã chết và không còn ai đóng hộ.
export function closeCancelledSteps(
  tx: Prisma.TransactionClient,
  executionWhere: Prisma.ExecutionWhereInput,
) {
  return tx.executionStep.updateMany({
    where: { status: 'RUNNING', execution: { ...executionWhere, status: 'CANCELLED' } },
    data: { status: 'CANCELLED', errorMessage: CANCELLED_STEP_MESSAGE, finishedAt: new Date() },
  });
}

export async function createStepRecord(
  executionId: string,
  attempt: number,
  step: SnapshotStep,
  input: unknown,
): Promise<string> {
  const row = await prisma.executionStep.create({
    data: {
      executionId,
      attempt,
      stepKey: step.stepKey,
      stepType: step.type,
      status: 'RUNNING',
      input: input as Prisma.InputJsonValue,
      startedAt: new Date(),
    },
    select: { id: true },
  });
  return row.id;
}

// status = 'RUNNING': không ghi đè bước mà API hủy / reaper đã đóng trước đó
export async function completeStepRecord(stepRecordId: string, output: unknown): Promise<void> {
  await prisma.executionStep.updateMany({
    where: { id: stepRecordId, status: 'RUNNING' },
    data: {
      status: 'SUCCEEDED',
      output: output as Prisma.InputJsonValue,
      finishedAt: new Date(),
    },
  });
}

// Điều kiện status = 'RUNNING': không ghi đè bước mà API hủy / reaper đã đóng trước đó
export async function abortStepRecord(stepRecordId: string, errorMessage: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE execution_steps s
    SET status = CASE WHEN e.status = 'CANCELLED' THEN 'CANCELLED' ELSE 'FAILED' END,
        error_message = ${errorMessage},
        finished_at = NOW()
    FROM executions e
    WHERE s.id = ${stepRecordId}::uuid AND e.id = s.execution_id AND s.status = 'RUNNING'
  `;
}

// status = 'RUNNING': bước đã bị đóng (CANCELLED/FAILED) thì giữ nguyên, không ghi đè
export async function failStepRecord(stepRecordId: string, errorMessage: string): Promise<void> {
  await prisma.executionStep.updateMany({
    where: { id: stepRecordId, status: 'RUNNING' },
    data: {
      status: 'FAILED',
      errorMessage,
      finishedAt: new Date(),
    },
  });
}

