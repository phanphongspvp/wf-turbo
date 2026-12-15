import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../shared/db/prisma.js';
import { runSchedulerTick } from './scheduler-core.js';

describe('Scheduler process — integration AC5–AC12', () => {
  const runId = Date.now();
  let userId = '';
  const workflowIds: string[] = [];

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: { email: `scheduler-${runId}@example.com`, passwordHash: 'x' },
    });
    userId = user.id;
  });

  afterEach(async () => {
    if (workflowIds.length === 0) return;
    const where = { workflowId: { in: workflowIds } };
    await prisma.executionLog.deleteMany({ where: { execution: where } });
    await prisma.executionStep.deleteMany({ where: { execution: where } });
    await prisma.execution.deleteMany({ where });
    await prisma.schedule.deleteMany({ where });
    await prisma.workflow.deleteMany({ where: { id: { in: workflowIds } } });
    workflowIds.length = 0;
  });

  afterAll(async () => {
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  async function setup(options: {
    cronExpr?: string;
    nextRunAt: Date;
    misfirePolicy?: 'SKIP' | 'RUN_ONCE';
    isActive?: boolean;
    workflowActive?: boolean;
    concurrencyPolicy?: 'ALLOW' | 'FORBID' | 'REPLACE';
  }) {
    const workflow = await prisma.workflow.create({
      data: {
        userId,
        name: `Scheduler WF ${runId}`,
        isActive: options.workflowActive ?? true,
        concurrencyPolicy: options.concurrencyPolicy ?? 'ALLOW',
      },
    });
    workflowIds.push(workflow.id);
    const schedule = await prisma.schedule.create({
      data: {
        workflowId: workflow.id,
        cronExpr: options.cronExpr ?? '* * * * *',
        timezone: 'UTC',
        misfirePolicy: options.misfirePolicy ?? 'RUN_ONCE',
        isActive: options.isActive ?? true,
        nextRunAt: options.nextRunAt,
      },
    });
    return { workflowId: workflow.id, scheduleId: schedule.id };
  }

  function executionsFor(workflowId: string) {
    return prisma.execution.findMany({
      where: { workflowId },
      orderBy: { scheduledAt: 'asc' },
    });
  }

  it('AC5: lịch đến hạn → 1 PENDING trigger schedule, scheduled_at=slot, next_run_at > now', async () => {
    const now = new Date('2026-12-15T10:00:30.000Z');
    const { workflowId, scheduleId } = await setup({
      nextRunAt: new Date('2026-12-15T10:00:00.000Z'),
    });

    const stats = await runSchedulerTick(now);
    expect(stats.locked).toBe(true);
    expect(stats.executionsCreated).toBeGreaterThanOrEqual(1);

    const rows = await executionsFor(workflowId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      scheduleId,
      triggerType: 'schedule',
      status: 'PENDING',
    });
    expect(rows[0]?.scheduledAt?.toISOString()).toBe('2026-12-15T10:00:00.000Z');
    const schedule = await prisma.schedule.findUniqueOrThrow({ where: { id: scheduleId } });
    expect(schedule.nextRunAt.getTime()).toBeGreaterThan(now.getTime());
    expect(schedule.lastRunAt?.toISOString()).toBe(now.toISOString());
  });

  it('AC6: hai vòng quét song song → đúng 1 execution cho slot', async () => {
    const now = new Date('2026-12-15T10:00:10.000Z');
    const { workflowId, scheduleId } = await setup({
      nextRunAt: new Date('2026-12-15T10:00:00.000Z'),
    });

    const results = await Promise.all([runSchedulerTick(now), runSchedulerTick(now)]);
    expect(results.some((r) => r.locked)).toBe(true);
    const rows = await executionsFor(workflowId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.scheduleId).toBe(scheduleId);
  });

  it('AC7: đã có execution cho slot nhưng chưa dời lịch → không tạo thêm, chỉ dời lịch', async () => {
    const now = new Date('2026-12-15T10:00:10.000Z');
    const slot = new Date('2026-12-15T10:00:00.000Z');
    const { workflowId, scheduleId } = await setup({ nextRunAt: slot });
    await prisma.execution.create({
      data: {
        workflowId,
        scheduleId,
        scheduledAt: slot,
        workflowVersion: 1,
        workflowSnapshot: { workflowId, name: 'Scheduler WF', version: 1, steps: [] },
        triggerType: 'schedule',
        concurrencyPolicy: 'ALLOW',
        status: 'PENDING',
      },
    });

    await runSchedulerTick(now);
    expect(await executionsFor(workflowId)).toHaveLength(1);
    const schedule = await prisma.schedule.findUniqueOrThrow({ where: { id: scheduleId } });
    expect(schedule.nextRunAt.toISOString()).toBe('2026-12-15T10:01:00.000Z');
  });

  it('AC8: SKIP, trễ 3 giờ, cron */5 → 1 SKIPPED gộp 36 lần, 0 PENDING', async () => {
    const now = new Date('2026-12-15T09:59:59.000Z');
    const { workflowId } = await setup({
      cronExpr: '*/5 * * * *',
      nextRunAt: new Date('2026-12-15T07:00:00.000Z'),
      misfirePolicy: 'SKIP',
    });

    await runSchedulerTick(now);
    const rows = await executionsFor(workflowId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe('SKIPPED');
    expect(rows[0]?.errorMessage).toContain('36 lần');
    expect(rows[0]?.errorMessage).toContain('07:00–09:55');
    expect(rows[0]?.scheduledAt?.toISOString()).toBe('2026-12-15T09:55:00.000Z');
  });

  it('AC9: RUN_ONCE lỡ 3 lần hằng ngày → 1 PENDING gần nhất + 1 SKIPPED gộp 2 lần', async () => {
    const now = new Date('2026-12-17T08:00:30.000Z');
    const { workflowId } = await setup({
      cronExpr: '0 8 * * *',
      nextRunAt: new Date('2026-12-15T08:00:00.000Z'),
      misfirePolicy: 'RUN_ONCE',
    });

    await runSchedulerTick(now);
    const rows = await executionsFor(workflowId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ status: 'SKIPPED' });
    expect(rows[0]?.errorMessage).toContain('2 lần');
    expect(rows[0]?.scheduledAt?.toISOString()).toBe('2026-12-16T08:00:00.000Z');
    expect(rows[1]).toMatchObject({ status: 'PENDING', triggerType: 'schedule' });
    expect(rows[1]?.scheduledAt?.toISOString()).toBe('2026-12-17T08:00:00.000Z');
  });

  it('AC10: trễ ≤ 5 phút → chạy bình thường, không có SKIPPED', async () => {
    const now = new Date('2026-12-15T10:04:59.000Z');
    const { workflowId } = await setup({
      cronExpr: '0 10 * * *',
      nextRunAt: new Date('2026-12-15T10:00:00.000Z'),
      misfirePolicy: 'SKIP',
    });

    await runSchedulerTick(now);
    const rows = await executionsFor(workflowId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe('PENDING');
  });

  it('AC11: FORBID đang có execution RUNNING → 1 SKIPPED lý do FORBID', async () => {
    const now = new Date('2026-12-15T10:00:10.000Z');
    const slot = new Date('2026-12-15T10:00:00.000Z');
    const { workflowId, scheduleId } = await setup({
      nextRunAt: slot,
      concurrencyPolicy: 'FORBID',
    });
    await prisma.execution.create({
      data: {
        workflowId,
        workflowVersion: 1,
        workflowSnapshot: { workflowId, name: 'Scheduler WF', version: 1, steps: [] },
        triggerType: 'manual',
        concurrencyPolicy: 'FORBID',
        status: 'RUNNING',
        lockedAt: now,
        startedAt: now,
      },
    });

    await runSchedulerTick(now);
    const rows = await executionsFor(workflowId);
    expect(rows).toHaveLength(2);
    const skipped = rows.find((row) => row.status === 'SKIPPED');
    expect(skipped).toMatchObject({ scheduleId, triggerType: 'schedule' });
    expect(skipped?.scheduledAt?.toISOString()).toBe(slot.toISOString());
    expect(skipped?.errorMessage).toContain('FORBID');
  });

  it('AC12: workflow đang tắt → không ghi dòng nào, vẫn dời next_run_at; bật lại không misfire', async () => {
    const now = new Date('2026-12-15T10:00:10.000Z');
    const { workflowId, scheduleId } = await setup({
      nextRunAt: new Date('2026-12-15T10:00:00.000Z'),
      workflowActive: false,
    });

    await runSchedulerTick(now);
    expect(await executionsFor(workflowId)).toHaveLength(0);
    const schedule = await prisma.schedule.findUniqueOrThrow({ where: { id: scheduleId } });
    expect(schedule.nextRunAt.getTime()).toBeGreaterThan(now.getTime());

    await prisma.workflow.update({ where: { id: workflowId }, data: { isActive: true } });
    await runSchedulerTick(now);
    expect(await executionsFor(workflowId)).toHaveLength(0);
  });

  it('workflow đã bị xoá (không tìm thấy) → tắt lịch, không ghi execution', async () => {
    const now = new Date('2026-12-15T10:00:10.000Z');
    const { workflowId, scheduleId } = await setup({
      nextRunAt: new Date('2026-12-15T10:00:00.000Z'),
    });
    await prisma.workflow.update({ where: { id: workflowId }, data: { deletedAt: now } });

    await runSchedulerTick(now);
    expect(await executionsFor(workflowId)).toHaveLength(0);
    const schedule = await prisma.schedule.findUniqueOrThrow({ where: { id: scheduleId } });
    expect(schedule.isActive).toBe(false);
  });

  it('downtime dài quá 1000 slot — RUN_ONCE chạy slot gần nhất, gộp phần trước', async () => {
    const now = new Date('2026-12-17T10:00:30.000Z');
    const { workflowId } = await setup({
      cronExpr: '* * * * *',
      nextRunAt: new Date('2026-12-15T10:00:00.000Z'),
      misfirePolicy: 'RUN_ONCE',
    });

    await runSchedulerTick(now);
    const rows = await executionsFor(workflowId);
    expect(rows).toHaveLength(2);
    const pending = rows.find((row) => row.status === 'PENDING');
    expect(pending?.scheduledAt?.toISOString()).toBe('2026-12-17T10:00:00.000Z');
    const skipped = rows.find((row) => row.status === 'SKIPPED');
    expect(skipped?.errorMessage).toContain('hơn');
    expect(skipped?.errorMessage).toContain('lần hẹn');
  });

  it('downtime dài quá 1000 slot — SKIP gộp tại slot gần nhất', async () => {
    const now = new Date('2026-12-17T10:00:30.000Z');
    const { workflowId } = await setup({
      cronExpr: '* * * * *',
      nextRunAt: new Date('2026-12-15T10:00:00.000Z'),
      misfirePolicy: 'SKIP',
    });

    await runSchedulerTick(now);
    const rows = await executionsFor(workflowId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe('SKIPPED');
    expect(rows[0]?.scheduledAt?.toISOString()).toBe('2026-12-17T10:00:00.000Z');
    expect(rows[0]?.errorMessage).toContain('hơn 1000 lần hẹn');
  });

  it('không lấy được advisory lock → bỏ vòng, không tạo execution', async () => {
    const now = new Date('2026-12-15T10:00:10.000Z');
    const { workflowId } = await setup({
      nextRunAt: new Date('2026-12-15T10:00:00.000Z'),
    });

    const stats = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(918273645::bigint)`;
      return runSchedulerTick(now);
    });
    expect(stats.locked).toBe(false);
    expect(stats.dueCount).toBe(0);
    expect(await executionsFor(workflowId)).toHaveLength(0);
  });

  it('lịch đã xoá mềm bị scheduler bỏ qua', async () => {
    const now = new Date('2026-12-15T10:00:10.000Z');
    const { workflowId, scheduleId } = await setup({
      nextRunAt: new Date('2026-12-15T10:00:00.000Z'),
    });
    await prisma.schedule.update({
      where: { id: scheduleId },
      data: { deletedAt: now, isActive: false },
    });
    await runSchedulerTick(now);
    expect(await executionsFor(workflowId)).toHaveLength(0);
  });
});
