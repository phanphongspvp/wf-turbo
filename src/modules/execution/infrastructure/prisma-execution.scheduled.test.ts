import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../../shared/db/prisma.js';
import {
  createScheduledPending,
  createScheduledSkipped,
} from './prisma-execution.scheduled.js';

describe('Prisma scheduled execution writes — G6', () => {
  const runId = Date.now();
  let userId = '';
  let allowWorkflowId = '';
  let forbidWorkflowId = '';
  let allowScheduleId = '';
  let forbidScheduleId = '';

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: { email: `scheduled-repo-${runId}@example.com`, passwordHash: 'x' },
    });
    userId = user.id;
    const allow = await prisma.workflow.create({
      data: { userId, name: 'Allow WF', concurrencyPolicy: 'ALLOW' },
    });
    allowWorkflowId = allow.id;
    const forbid = await prisma.workflow.create({
      data: { userId, name: 'Forbid WF', concurrencyPolicy: 'FORBID' },
    });
    forbidWorkflowId = forbid.id;
    const now = new Date('2026-12-15T10:00:00.000Z');
    const allowSchedule = await prisma.schedule.create({
      data: { workflowId: allowWorkflowId, cronExpr: '* * * * *', nextRunAt: now },
    });
    allowScheduleId = allowSchedule.id;
    const forbidSchedule = await prisma.schedule.create({
      data: { workflowId: forbidWorkflowId, cronExpr: '* * * * *', nextRunAt: now },
    });
    forbidScheduleId = forbidSchedule.id;
  });

  afterAll(async () => {
    await prisma.execution.deleteMany({ where: { workflowId: { in: [allowWorkflowId, forbidWorkflowId] } } });
    await prisma.schedule.deleteMany({ where: { workflowId: { in: [allowWorkflowId, forbidWorkflowId] } } });
    await prisma.workflow.deleteMany({ where: { id: { in: [allowWorkflowId, forbidWorkflowId] } } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  function snapshot(workflowId: string) {
    return { workflowId, name: 'WF', version: 1, steps: [] };
  }

  it('tạo PENDING trigger schedule; cùng slot lần 2 → DUPLICATE_SLOT', async () => {
    const scheduledAt = new Date('2026-12-15T10:00:00.000Z');
    const params = {
      workflowId: allowWorkflowId,
      workflowVersion: 1,
      workflowSnapshot: snapshot(allowWorkflowId),
      concurrencyPolicy: 'ALLOW' as const,
      scheduleId: allowScheduleId,
      scheduledAt,
    };
    const first = await createScheduledPending(params);
    expect(first.outcome).toBe('CREATED');
    if (first.outcome === 'CREATED') {
      expect(first.execution).toMatchObject({
        status: 'PENDING',
        triggerType: 'schedule',
      });
    }
    const row = await prisma.execution.findFirst({ where: { scheduleId: allowScheduleId, scheduledAt } });
    expect(row?.scheduledAt?.toISOString()).toBe(scheduledAt.toISOString());

    const second = await createScheduledPending(params);
    expect(second.outcome).toBe('DUPLICATE_SLOT');
  });

  it('FORBID đang có execution hoạt động → FORBIDDEN_BY_POLICY', async () => {
    await prisma.execution.create({
      data: {
        workflowId: forbidWorkflowId,
        workflowVersion: 1,
        workflowSnapshot: snapshot(forbidWorkflowId),
        triggerType: 'manual',
        concurrencyPolicy: 'FORBID',
        status: 'PENDING',
      },
    });
    const result = await createScheduledPending({
      workflowId: forbidWorkflowId,
      workflowVersion: 1,
      workflowSnapshot: snapshot(forbidWorkflowId),
      concurrencyPolicy: 'FORBID',
      scheduleId: forbidScheduleId,
      scheduledAt: new Date('2026-12-15T10:00:00.000Z'),
    });
    expect(result.outcome).toBe('FORBIDDEN_BY_POLICY');
  });

  it('tạo SKIPPED lý do; cùng slot lần 2 → DUPLICATE_SLOT', async () => {
    const scheduledAt = new Date('2026-12-15T10:05:00.000Z');
    const params = {
      workflowId: allowWorkflowId,
      workflowVersion: 1,
      workflowSnapshot: snapshot(allowWorkflowId),
      concurrencyPolicy: 'ALLOW' as const,
      scheduleId: allowScheduleId,
      scheduledAt,
      reason: 'Bỏ qua 2 lần hẹn',
    };
    const first = await createScheduledSkipped(params);
    expect(first.outcome).toBe('CREATED');
    const row = await prisma.execution.findFirst({ where: { scheduleId: allowScheduleId, scheduledAt } });
    expect(row).toMatchObject({ status: 'SKIPPED', errorMessage: 'Bỏ qua 2 lần hẹn' });

    const second = await createScheduledSkipped(params);
    expect(second.outcome).toBe('DUPLICATE_SLOT');
  });
});
