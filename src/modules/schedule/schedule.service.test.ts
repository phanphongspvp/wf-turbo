import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../shared/db/prisma.js';
import { scheduleService } from './schedule.service.js';

describe('ScheduleService', () => {
  const runId = Date.now();
  let userId = '';
  let workflowId = '';

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: { email: `schedule-${runId}@example.com`, passwordHash: 'test-hash' },
      select: { id: true },
    });
    userId = user.id;
    const workflow = await prisma.workflow.create({
      data: { userId, name: 'Schedule WF' },
      select: { id: true },
    });
    workflowId = workflow.id;
  });

  afterAll(async () => {
    await prisma.schedule.deleteMany({ where: { workflowId } });
    await prisma.workflow.delete({ where: { id: workflowId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it('deactivateByWorkflow tắt các lịch còn bật của workflow', async () => {
    await prisma.schedule.createMany({
      data: [
        { workflowId, cronExpr: '0 * * * *', nextRunAt: new Date() },
        { workflowId, cronExpr: '30 * * * *', nextRunAt: new Date(), isActive: false },
      ],
    });

    const changed = await scheduleService.deactivateByWorkflow(workflowId);

    expect(changed).toBe(1);
    const rows = await prisma.schedule.findMany({ where: { workflowId } });
    expect(rows.every((row) => row.isActive === false)).toBe(true);
  });
});
