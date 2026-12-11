import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../../shared/db/prisma.js';
import { eventBus } from '../../../shared/events/event-bus.js';
import { dispatchOutbox } from '../../../shared/events/outbox.js';
import { workflowService } from '../../workflow/index.js';
import type { WorkflowSnapshot } from '../domain/execution-types.js';
import { WorkflowRunner } from '../domain/workflow-runner.js';
import { FetchHttpClient, SystemClock } from '../infrastructure/fetch-http-client.js';
import { PostgresJobQueue } from '../infrastructure/postgres-job-queue.js';
import { PrismaExecutionRepository } from '../infrastructure/prisma-execution.repository.js';
import { ExecutionUseCases } from './execution.use-cases.js';

// ADR-003 §3.3: lease / heartbeat / reaper / cooperative cancellation.
// Lease rút ngắn còn 300ms (heartbeat 100ms) để test chạy nhanh.
const LEASE_MS = 300;

describe('ADR-003 — Job lifecycle: lease, heartbeat, reaper, cancel', () => {
  const repo = new PrismaExecutionRepository();
  const queue = new PostgresJobQueue(LEASE_MS);
  const useCases = new ExecutionUseCases(
    repo,
    queue,
    workflowService,
    new WorkflowRunner(new FetchHttpClient(), new SystemClock()),
  );
  const failedEvents: string[] = [];
  let userId = '';
  let workflowId = '';

  function snapshot(delayMs: number): WorkflowSnapshot {
    return {
      workflowId,
      name: 'Lifecycle WF',
      version: 1,
      steps: [{ stepKey: 'wait', type: 'delay', config: { durationMs: delayMs }, nextStepKey: null }],
    };
  }

  function insertExecution(data: { status: string; delayMs?: number; lockedAgoMs?: number }) {
    return prisma.execution.create({
      data: {
        workflowId,
        workflowVersion: 1,
        workflowSnapshot: snapshot(data.delayMs ?? 100) as object,
        triggerType: 'manual',
        concurrencyPolicy: 'ALLOW',
        status: data.status,
        ...(data.lockedAgoMs !== undefined
          ? { lockedAt: new Date(Date.now() - data.lockedAgoMs), startedAt: new Date() }
          : {}),
      },
    });
  }

  async function waitFor(check: () => Promise<boolean>, timeoutMs = 3_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!(await check())) {
      if (Date.now() > deadline) throw new Error('waitFor: hết thời gian chờ');
      await new Promise((r) => setTimeout(r, 20));
    }
  }

  // Chạy processNextJob ở nền, chờ tới khi bước delay đã bắt đầu
  async function startLongJob(delayMs: number, stopSignal?: AbortSignal) {
    const exec = await insertExecution({ status: 'PENDING', delayMs });
    const startedAt = Date.now();
    const processing = useCases.processNextJob(stopSignal);
    await waitFor(
      async () => (await prisma.executionStep.count({ where: { executionId: exec.id } })) > 0,
    );
    return { exec, processing, startedAt };
  }

  beforeAll(async () => {
    eventBus.on<{ executionId: string }>('execution.failed', ({ executionId }) => {
      failedEvents.push(executionId);
    });
    const user = await prisma.user.create({
      data: { email: `lifecycle-${Date.now()}@example.com`, passwordHash: 'x' },
    });
    userId = user.id;
    const wf = await prisma.workflow.create({
      data: { userId, name: 'Lifecycle WF', concurrencyPolicy: 'ALLOW' },
    });
    workflowId = wf.id;
  });

  afterAll(async () => {
    // #25: FK history là RESTRICT → dọn logs/steps trước executions
    await prisma.executionLog.deleteMany({ where: { execution: { workflowId } } });
    await prisma.executionStep.deleteMany({ where: { execution: { workflowId } } });
    await prisma.execution.deleteMany({ where: { workflowId } });
    await prisma.workflow.deleteMany({ where: { id: workflowId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  describe('Reaper', () => {
    it('job RUNNING hết lease → FAILED, bước dở dang FAILED, tăng lock_version, phát event', async () => {
      const stuck = await insertExecution({ status: 'RUNNING', lockedAgoMs: 60_000 });
      const step = await prisma.executionStep.create({
        data: { executionId: stuck.id, stepKey: 'wait', stepType: 'delay', status: 'RUNNING' },
      });

      await useCases.processNextJob();
      // ADR-008: event nằm trong outbox → dispatcher publish rồi listener trong test nhận
      await dispatchOutbox();

      const row = await prisma.execution.findUniqueOrThrow({ where: { id: stuck.id } });
      expect(row.status).toBe('FAILED');
      expect(row.errorMessage).toContain('hết lease');
      expect(row.lockedAt).toBeNull();
      expect(row.lockVersion).toBe(stuck.lockVersion + 1);
      const stepRow = await prisma.executionStep.findUniqueOrThrow({ where: { id: step.id } });
      expect(stepRow.status).toBe('FAILED');
      expect(failedEvents).toContain(stuck.id);
    });

    it('job RUNNING còn trong lease → không bị thu hồi', async () => {
      const alive = await insertExecution({ status: 'RUNNING', lockedAgoMs: 0 });

      await queue.reapExpiredLeases();

      const row = await prisma.execution.findUniqueOrThrow({ where: { id: alive.id } });
      expect(row.status).toBe('RUNNING');
      await prisma.execution.update({ where: { id: alive.id }, data: { status: 'CANCELLED' } });
    });
  });

  describe('Heartbeat', () => {
    it('job chạy lâu hơn lease vẫn không bị thu hồi nhờ heartbeat', async () => {
      const { exec, processing } = await startLongJob(LEASE_MS * 4);

      // Reaper của "worker khác" quét liên tục trong lúc job chạy
      let reaping = true;
      const otherWorker = (async () => {
        while (reaping) {
          await queue.reapExpiredLeases();
          await new Promise((r) => setTimeout(r, 50));
        }
      })();
      await processing;
      reaping = false;
      await otherWorker;

      const row = await prisma.execution.findUniqueOrThrow({ where: { id: exec.id } });
      expect(row.status).toBe('SUCCEEDED');
    });
  });

  describe('Cooperative cancellation', () => {
    it('hủy khi đang chạy → worker dừng trong ~1 heartbeat, không ghi đè CANCELLED', async () => {
      const { exec, processing, startedAt } = await startLongJob(5_000);

      expect(await repo.cancel(exec.id)).not.toBeNull();
      await processing;

      expect(Date.now() - startedAt).toBeLessThan(2_000);
      const row = await prisma.execution.findUniqueOrThrow({ where: { id: exec.id } });
      expect(row.status).toBe('CANCELLED');
      const steps = await prisma.executionStep.findMany({ where: { executionId: exec.id } });
      expect(steps.map((s) => s.status)).toEqual(['CANCELLED']);
      expect(steps[0]?.errorMessage).toContain('bị dừng');
    });

    it('hủy khi worker đã chết → API tự đóng bước RUNNING thành CANCELLED', async () => {
      const exec = await insertExecution({ status: 'RUNNING', lockedAgoMs: 0 });
      await prisma.executionStep.createMany({
        data: [
          { executionId: exec.id, stepKey: 'a', stepType: 'delay', status: 'SUCCEEDED' },
          { executionId: exec.id, stepKey: 'b', stepType: 'delay', status: 'RUNNING' },
        ],
      });

      expect(await repo.cancel(exec.id)).not.toBeNull();

      const steps = await prisma.executionStep.findMany({
        where: { executionId: exec.id },
        orderBy: { stepKey: 'asc' },
      });
      expect(steps.map((s) => s.status)).toEqual(['SUCCEEDED', 'CANCELLED']);
      expect(steps[1]?.finishedAt).not.toBeNull();
    });

    it('REPLACE hủy execution cũ → bước RUNNING của nó cũng thành CANCELLED', async () => {
      const old = await insertExecution({ status: 'RUNNING', lockedAgoMs: 0 });
      await prisma.execution.update({ where: { id: old.id }, data: { concurrencyPolicy: 'REPLACE' } });
      await prisma.executionStep.create({
        data: { executionId: old.id, stepKey: 'wait', stepType: 'delay', status: 'RUNNING' },
      });

      const fresh = await repo.replaceActiveAndCreatePending({
        workflowId,
        workflowVersion: 1,
        workflowSnapshot: snapshot(100),
        triggerType: 'manual',
        concurrencyPolicy: 'REPLACE',
      });

      const step = await prisma.executionStep.findFirstOrThrow({ where: { executionId: old.id } });
      expect(step.status).toBe('CANCELLED');
      await repo.cancel(fresh.id); // dọn: không để PENDING lọt sang test khác
    });

    it('worker "zombie" (job đã bị reaper thu hồi) → tự dừng, không ghi đè FAILED', async () => {
      const { exec, processing, startedAt } = await startLongJob(5_000);

      // Mô phỏng reaper của worker khác đã thu hồi job này
      await prisma.execution.update({
        where: { id: exec.id },
        data: { status: 'FAILED', errorMessage: 'reaped', lockVersion: { increment: 1 } },
      });
      await processing;

      expect(Date.now() - startedAt).toBeLessThan(2_000);
      const row = await prisma.execution.findUniqueOrThrow({ where: { id: exec.id } });
      expect(row.status).toBe('FAILED');
      expect(row.errorMessage).toBe('reaped');
      // Execution không bị hủy mà bị thu hồi → bước dở dang là FAILED, không phải CANCELLED
      const steps = await prisma.executionStep.findMany({ where: { executionId: exec.id } });
      expect(steps.map((s) => s.status)).toEqual(['FAILED']);
    });
  });

  // ADR-004: stopSignal mô phỏng "hết thời gian drain" của worker.ts
  describe('Graceful shutdown (ADR-004)', () => {
    function stepsOf(executionId: string) {
      return prisma.executionStep.findMany({
        where: { executionId },
        orderBy: [{ attempt: 'asc' }, { startedAt: 'asc' }],
      });
    }

    it('job ngắn xong trước deadline drain → SUCCEEDED, không chạy lại', async () => {
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), 1_000);
      const exec = await insertExecution({ status: 'PENDING', delayMs: 100 });

      await useCases.processNextJob(stop.signal);
      clearTimeout(timer);

      const row = await prisma.execution.findUniqueOrThrow({ where: { id: exec.id } });
      expect(row.status).toBe('SUCCEEDED');
      expect((await stepsOf(exec.id)).map((s) => [s.attempt, s.status])).toEqual([
        [1, 'SUCCEEDED'],
      ]);
    });

    it('job dài quá deadline → release về PENDING, lượt sau chạy lại với attempt 2', async () => {
      const stop = new AbortController();
      const { exec, processing } = await startLongJob(1_500, stop.signal);

      stop.abort();
      await processing;

      const released = await prisma.execution.findUniqueOrThrow({ where: { id: exec.id } });
      expect(released.status).toBe('PENDING');
      expect(released.lockedAt).toBeNull();
      expect(released.lockVersion).toBeGreaterThan(exec.lockVersion + 1);
      const log = await prisma.executionLog.findFirst({
        where: { executionId: exec.id, level: 'WARN' },
      });
      expect(log?.message).toContain('Worker shutdown');

      // Worker khác nhận lại job
      await useCases.processNextJob();

      const row = await prisma.execution.findUniqueOrThrow({ where: { id: exec.id } });
      expect(row.status).toBe('SUCCEEDED');
      expect(row.attempts).toBe(2);
      const steps = await stepsOf(exec.id);
      expect(steps.map((s) => [s.attempt, s.status])).toEqual([
        [1, 'FAILED'],
        [2, 'SUCCEEDED'],
      ]);
      expect(steps[0]?.errorMessage).toBe('Worker shutdown, job được trả về hàng đợi.');
    });

    it('job vừa bị hủy lúc shutdown → không release, giữ CANCELLED', async () => {
      const stop = new AbortController();
      const { exec, processing } = await startLongJob(5_000, stop.signal);

      expect(await repo.cancel(exec.id)).not.toBeNull();
      stop.abort();
      await processing;

      const row = await prisma.execution.findUniqueOrThrow({ where: { id: exec.id } });
      expect(row.status).toBe('CANCELLED');
      expect((await stepsOf(exec.id)).map((s) => s.status)).toEqual(['CANCELLED']);
    });
  });
});
