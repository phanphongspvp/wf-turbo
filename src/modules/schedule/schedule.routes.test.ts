import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../entrypoints/api.js';
import { prisma } from '../../shared/db/prisma.js';

describe('Schedule routes — AC14, AC15, AC16', () => {
  const app = buildApp();
  const runId = Date.now();
  let token = '';
  let otherToken = '';
  let userId = '';
  let otherUserId = '';
  let workflowId = '';
  let otherWorkflowId = '';

  beforeAll(async () => {
    const owner = await register(app, `sched-route-owner-${runId}@example.com`);
    token = owner.token;
    userId = owner.userId;
    const other = await register(app, `sched-route-other-${runId}@example.com`);
    otherToken = other.token;
    otherUserId = other.userId;
    workflowId = await createWorkflowViaApi(app, token, 'Route WF');
    otherWorkflowId = await createWorkflowViaApi(app, otherToken, 'Other Route WF');
  });

  afterAll(async () => {
    const wfIds = [workflowId, otherWorkflowId];
    await prisma.schedule.deleteMany({ where: { workflowId: { in: wfIds } } });
    await prisma.workflowStep.deleteMany({ where: { workflowId: { in: wfIds } } });
    await prisma.workflow.deleteMany({ where: { id: { in: wfIds } } });
    await prisma.user.deleteMany({ where: { id: { in: [userId, otherUserId] } } });
    await app.close();
    await prisma.$disconnect();
  });

  it('POST mặc định RUN_ONCE + GET list; PATCH; DELETE 204 rồi 404', async () => {
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/workflows/${workflowId}/schedules`,
      headers: auth(token),
      payload: { cronExpr: '*/5 * * * *' },
    });
    expect(created.statusCode).toBe(201);
    const schedule = created.json();
    expect(schedule).toMatchObject({
      workflowId,
      cronExpr: '*/5 * * * *',
      timezone: 'UTC',
      misfirePolicy: 'RUN_ONCE',
      isActive: true,
    });
    expect(typeof schedule.id).toBe('string');

    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/workflows/${workflowId}/schedules`,
      headers: auth(token),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().data.some((item: { id: string }) => item.id === schedule.id)).toBe(true);

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/v1/schedules/${schedule.id}`,
      headers: auth(token),
      payload: { cronExpr: '0 8 * * *', misfirePolicy: 'SKIP', isActive: false },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({
      cronExpr: '0 8 * * *',
      misfirePolicy: 'SKIP',
      isActive: false,
    });

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/schedules/${schedule.id}`,
      headers: auth(token),
    });
    expect(deleted.statusCode).toBe(204);

    const afterDelete = await app.inject({
      method: 'PATCH',
      url: `/api/v1/schedules/${schedule.id}`,
      headers: auth(token),
      payload: { isActive: true },
    });
    expect(afterDelete.statusCode).toBe(404);
    const listAfter = await app.inject({
      method: 'GET',
      url: `/api/v1/workflows/${workflowId}/schedules`,
      headers: auth(token),
    });
    expect(listAfter.json().data.some((item: { id: string }) => item.id === schedule.id)).toBe(false);
  });

  it('AC14: cron sai hoặc 6 trường → 400 VALIDATION_ERROR; lịch người khác → 404', async () => {
    const sixFields = await app.inject({
      method: 'POST',
      url: `/api/v1/workflows/${workflowId}/schedules`,
      headers: auth(token),
      payload: { cronExpr: '0 */5 * * * *' },
    });
    expect(sixFields.statusCode).toBe(400);
    expect(sixFields.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const badCron = await app.inject({
      method: 'POST',
      url: `/api/v1/workflows/${workflowId}/schedules`,
      headers: auth(token),
      payload: { cronExpr: 'not cron' },
    });
    expect(badCron.statusCode).toBe(400);

    const neverRuns = await app.inject({
      method: 'POST',
      url: `/api/v1/workflows/${workflowId}/schedules`,
      headers: auth(token),
      payload: { cronExpr: '0 0 31 2 *' },
    });
    expect(neverRuns.statusCode).toBe(400);
    expect(neverRuns.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const otherCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/workflows/${otherWorkflowId}/schedules`,
      headers: auth(token),
      payload: { cronExpr: '0 * * * *' },
    });
    expect(otherCreate.statusCode).toBe(404);

    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/workflows/${otherWorkflowId}/schedules`,
      headers: auth(otherToken),
      payload: { cronExpr: '0 * * * *' },
    });
    const id = created.json().id as string;
    const strangerPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/schedules/${id}`,
      headers: auth(token),
      payload: { isActive: false },
    });
    expect(strangerPatch.statusCode).toBe(404);
    const strangerDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/schedules/${id}`,
      headers: auth(token),
    });
    expect(strangerDelete.statusCode).toBe(404);
  });

  it('AC14: lịch thứ 11 → 422 SCHEDULE_LIMIT_EXCEEDED', async () => {
    const now = new Date();
    await prisma.schedule.createMany({
      data: Array.from({ length: 10 }, (_, i) => ({
        workflowId,
        cronExpr: `${i} * * * *`,
        misfirePolicy: 'SKIP',
        nextRunAt: now,
      })),
    });
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/workflows/${workflowId}/schedules`,
      headers: auth(token),
      payload: { cronExpr: '20 * * * *' },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ error: { code: 'SCHEDULE_LIMIT_EXCEEDED' } });
    await prisma.schedule.deleteMany({ where: { workflowId } });
  });

  it('AC16: PATCH /me timezone → lịch mới chép timezone mới, lịch cũ giữ timezone cũ', async () => {
    const change = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: auth(token),
      payload: { timezone: 'Asia/Ho_Chi_Minh' },
    });
    expect(change.statusCode).toBe(200);

    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/workflows/${workflowId}/schedules`,
      headers: auth(token),
      payload: { cronExpr: '0 8 * * *' },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ timezone: 'Asia/Ho_Chi_Minh' });
    expect(created.json().nextRunAt.endsWith('T01:00:00.000Z')).toBe(true);

    const invalid = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: auth(token),
      payload: { timezone: 'Invalid/Zone' },
    });
    expect(invalid.statusCode).toBe(400);

    await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: auth(token),
      payload: { timezone: 'America/New_York' },
    });
    const second = await app.inject({
      method: 'POST',
      url: `/api/v1/workflows/${workflowId}/schedules`,
      headers: auth(token),
      payload: { cronExpr: '0 8 * * *' },
    });
    expect(second.statusCode).toBe(201);
    expect(second.json()).toMatchObject({ timezone: 'America/New_York' });
    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/workflows/${workflowId}/schedules`,
      headers: auth(token),
    });
    const oldSchedule = list.json().data.find((item: { id: string }) => item.id !== second.json().id);
    expect(oldSchedule).toMatchObject({ timezone: 'Asia/Ho_Chi_Minh' });

    const neverRunsPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/schedules/${second.json().id}`,
      headers: auth(token),
      payload: { cronExpr: '0 0 31 2 *' },
    });
    expect(neverRunsPatch.statusCode).toBe(400);
  });
});

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

async function register(app: ReturnType<typeof buildApp>, email: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { email, password: 'password123' },
  });
  const body = res.json();
  return { token: body.accessToken as string, userId: body.user.id as string };
}

async function createWorkflowViaApi(
  app: ReturnType<typeof buildApp>,
  token: string,
  name: string,
): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/workflows',
    headers: auth(token),
    payload: {
      name,
      steps: [
        {
          stepKey: 'wait',
          type: 'delay',
          config: { durationMs: 100 },
          nextStepKey: null,
        },
      ],
    },
  });
  return res.json().id as string;
}
