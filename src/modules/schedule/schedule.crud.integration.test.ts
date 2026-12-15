import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../shared/db/prisma.js';
import { workflowService } from '../workflow/index.js';
import { scheduleService } from './schedule.service.js';

describe('ScheduleService CRUD — AC14, AC15, AC16', () => {
  const runId = Date.now();
  let ownerId = '';
  let otherId = '';
  let workflowId = '';
  let otherWorkflowId = '';

  beforeAll(async () => {
    const owner = await prisma.user.create({
      data: { email: `schedule-owner-${runId}@example.com`, passwordHash: 'x' },
    });
    ownerId = owner.id;
    const other = await prisma.user.create({
      data: { email: `schedule-other-${runId}@example.com`, passwordHash: 'x' },
    });
    otherId = other.id;
    workflowId = await createWorkflow(ownerId, 'Schedule CRUD WF');
    otherWorkflowId = await createWorkflow(otherId, 'Other WF');
  });

  afterAll(async () => {
    await prisma.schedule.deleteMany({ where: { workflowId: { in: [workflowId, otherWorkflowId] } } });
    await prisma.workflow.deleteMany({ where: { id: { in: [workflowId, otherWorkflowId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [ownerId, otherId] } } });
    await prisma.$disconnect();
  });

  it('AC14/15: CRUD đúng quyền sở hữu, xoá mềm ẩn khỏi list', async () => {
    const created = await scheduleService.createForWorkflow(ownerId, workflowId, {
      cronExpr: '*/5 * * * *',
      misfirePolicy: 'SKIP',
    });
    expect(created).toMatchObject({
      workflowId,
      cronExpr: '*/5 * * * *',
      misfirePolicy: 'SKIP',
      isActive: true,
      timezone: 'UTC',
    });
    expect(created.nextRunAt.getTime()).toBeGreaterThan(Date.now());

    const listed = await scheduleService.listForWorkflow(ownerId, workflowId);
    expect(listed.some((item) => item.id === created.id)).toBe(true);

    await expect(scheduleService.listForWorkflow(otherId, workflowId)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(
      scheduleService.update(otherId, created.id, { isActive: false }),
    ).rejects.toMatchObject({ statusCode: 404 });

    await scheduleService.remove(ownerId, created.id);
    const afterDelete = await scheduleService.listForWorkflow(ownerId, workflowId);
    expect(afterDelete.some((item) => item.id === created.id)).toBe(false);
    await expect(
      scheduleService.update(ownerId, created.id, { isActive: true }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('AC14: đổi cron hoặc bật lại tính lại next_run_at; đổi policy không đổi nextRunAt', async () => {
    const created = await scheduleService.createForWorkflow(ownerId, workflowId, {
      cronExpr: '0 8 * * *',
      misfirePolicy: 'SKIP',
    });
    const delayMs = 60 * 60 * 1000;
    const pastNextRun = new Date(Date.now() - delayMs);
    await prisma.schedule.update({ where: { id: created.id }, data: { nextRunAt: pastNextRun } });

    const policyOnly = await scheduleService.update(ownerId, created.id, {
      misfirePolicy: 'RUN_ONCE',
    });
    expect(policyOnly.misfirePolicy).toBe('RUN_ONCE');
    expect(policyOnly.nextRunAt.getTime()).toBe(pastNextRun.getTime());

    const cronChanged = await scheduleService.update(ownerId, created.id, {
      cronExpr: '30 9 * * *',
    });
    expect(cronChanged.cronExpr).toBe('30 9 * * *');
    expect(cronChanged.nextRunAt.getTime()).toBeGreaterThan(Date.now());

    await scheduleService.update(ownerId, created.id, { isActive: false });
    await prisma.schedule.update({ where: { id: created.id }, data: { nextRunAt: pastNextRun } });
    const reactivated = await scheduleService.update(ownerId, created.id, { isActive: true });
    expect(reactivated.isActive).toBe(true);
    expect(reactivated.nextRunAt.getTime()).toBeGreaterThan(Date.now());
    await scheduleService.remove(ownerId, created.id);
  });

  it('AC16: lịch chép timezone lúc tạo, đổi timezone tài khoản không ảnh hưởng lịch cũ', async () => {
    await prisma.user.update({
      where: { id: ownerId },
      data: { timezone: 'Asia/Ho_Chi_Minh' },
    });
    const oldSchedule = await scheduleService.createForWorkflow(ownerId, workflowId, {
      cronExpr: '0 8 * * *',
      misfirePolicy: 'RUN_ONCE',
    });
    expect(oldSchedule.timezone).toBe('Asia/Ho_Chi_Minh');
    expect(oldSchedule.nextRunAt.toISOString().endsWith('.000Z')).toBe(true);
    expect(oldSchedule.nextRunAt.getUTCHours()).toBe(1);

    await prisma.user.update({
      where: { id: ownerId },
      data: { timezone: 'America/New_York' },
    });
    const newSchedule = await scheduleService.createForWorkflow(ownerId, workflowId, {
      cronExpr: '0 8 * * *',
      misfirePolicy: 'RUN_ONCE',
    });
    expect(newSchedule.timezone).toBe('America/New_York');
    const refreshed = await prisma.schedule.findUniqueOrThrow({ where: { id: oldSchedule.id } });
    expect(refreshed.timezone).toBe('Asia/Ho_Chi_Minh');
    await scheduleService.remove(ownerId, oldSchedule.id);
    await scheduleService.remove(ownerId, newSchedule.id);
  });

  it('AC14: lịch thứ 11 kể cả hai request song song → 422 và chỉ còn 10 lịch', async () => {
    for (let i = 0; i < 9; i++) {
      await scheduleService.createForWorkflow(ownerId, workflowId, {
        cronExpr: `${i} * * * *`,
        misfirePolicy: 'SKIP',
      });
    }
    const results = await Promise.allSettled([
      scheduleService.createForWorkflow(ownerId, workflowId, {
        cronExpr: '10 * * * *',
        misfirePolicy: 'SKIP',
      }),
      scheduleService.createForWorkflow(ownerId, workflowId, {
        cronExpr: '11 * * * *',
        misfirePolicy: 'SKIP',
      }),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const reason = rejected[0]?.status === 'rejected' ? rejected[0].reason : null;
    expect(reason).toMatchObject({ statusCode: 422, code: 'SCHEDULE_LIMIT_EXCEEDED' });

    const active = await prisma.schedule.count({ where: { workflowId, deletedAt: null } });
    expect(active).toBe(10);
  });
});

async function createWorkflow(userId: string, name: string): Promise<string> {
  const wf = await workflowService.create(userId, {
    name,
    isActive: true,
    concurrencyPolicy: 'FORBID',
    steps: [
      {
        stepKey: 'wait',
        type: 'delay',
        config: { durationMs: 100 },
        nextStepKey: null,
      },
    ],
  });
  return wf.id;
}
