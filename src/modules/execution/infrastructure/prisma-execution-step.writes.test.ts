import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../../shared/db/prisma.js';
import type { SnapshotStep } from '../domain/execution-types.js';
import * as stepWrites from './prisma-execution-step.writes.js';

const httpStep: SnapshotStep = {
  stepKey: 'fetch',
  type: 'http',
  config: { method: 'GET', url: 'https://example.com' },
  nextStepKey: null,
};

describe('Execution step writes (PostgreSQL)', () => {
  const runId = Date.now();
  let userId = '';
  let workflowId = '';
  let runningExecutionId = '';
  let cancelledExecutionId = '';

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: { email: `step-writes-${runId}@example.com`, passwordHash: 'test-hash' },
    });
    userId = user.id;

    const workflow = await prisma.workflow.create({
      data: { userId, name: 'Step writes WF' },
    });
    workflowId = workflow.id;

    const base = {
      workflowId,
      triggerType: 'manual',
      workflowSnapshot: {},
      workflowVersion: 1,
      concurrencyPolicy: 'ALLOW',
    };
    const running = await prisma.execution.create({ data: { ...base, status: 'RUNNING' } });
    const cancelled = await prisma.execution.create({
      data: { ...base, status: 'CANCELLED', finishedAt: new Date() },
    });
    runningExecutionId = running.id;
    cancelledExecutionId = cancelled.id;
  });

  afterAll(async () => {
    // #25: FK history là RESTRICT → dọn logs/steps trước executions
    await prisma.executionLog.deleteMany({ where: { execution: { workflowId } } });
    await prisma.executionStep.deleteMany({ where: { execution: { workflowId } } });
    await prisma.execution.deleteMany({ where: { workflowId } });
    await prisma.workflow.delete({ where: { id: workflowId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it('createStepRecord tạo bước RUNNING kèm input; completeStepRecord ghi output', async () => {
    const id = await stepWrites.createStepRecord(runningExecutionId, 1, httpStep, { q: 'x' });
    const created = await prisma.executionStep.findUniqueOrThrow({ where: { id } });
    expect(created).toMatchObject({ status: 'RUNNING', attempt: 1, stepKey: 'fetch', stepType: 'http' });
    expect(created.input).toEqual({ q: 'x' });

    await stepWrites.completeStepRecord(id, { ok: true });
    const done = await prisma.executionStep.findUniqueOrThrow({ where: { id } });
    expect(done.status).toBe('SUCCEEDED');
    expect(done.output).toEqual({ ok: true });
    expect(done.finishedAt).not.toBeNull();
  });

  it('failStepRecord ghi FAILED + errorMessage', async () => {
    const id = await stepWrites.createStepRecord(runningExecutionId, 1, httpStep, {});
    await stepWrites.failStepRecord(id, 'HTTP 500');

    const row = await prisma.executionStep.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('FAILED');
    expect(row.errorMessage).toBe('HTTP 500');
    expect(row.finishedAt).not.toBeNull();
  });

  it('abortStepRecord: execution còn chạy → FAILED, execution đã hủy → CANCELLED', async () => {
    const runningStep = await stepWrites.createStepRecord(runningExecutionId, 1, httpStep, {});
    await stepWrites.abortStepRecord(runningStep, 'worker mất lease');
    const failedRow = await prisma.executionStep.findUniqueOrThrow({ where: { id: runningStep } });
    expect(failedRow.status).toBe('FAILED');
    expect(failedRow.errorMessage).toBe('worker mất lease');

    const cancelledStep = await stepWrites.createStepRecord(cancelledExecutionId, 1, httpStep, {});
    await stepWrites.abortStepRecord(cancelledStep, 'execution bị hủy');
    const cancelledRow = await prisma.executionStep.findUniqueOrThrow({
      where: { id: cancelledStep },
    });
    expect(cancelledRow.status).toBe('CANCELLED');
  });

  it('completeStepRecord/failStepRecord không ghi đè bước đã bị đóng (status guard)', async () => {
    const id = await stepWrites.createStepRecord(cancelledExecutionId, 1, httpStep, {});
    await prisma.$transaction((tx) => stepWrites.closeCancelledSteps(tx, { id: cancelledExecutionId }));

    await stepWrites.completeStepRecord(id, { ok: true });
    await stepWrites.failStepRecord(id, 'late failure');

    const row = await prisma.executionStep.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('CANCELLED');
    // completeStepRecord/failStepRecord không ghi output/errorMessage mới lên bước đã đóng
    expect(row.output).toBeNull();
    expect(row.errorMessage).not.toBe('late failure');
  });
});
