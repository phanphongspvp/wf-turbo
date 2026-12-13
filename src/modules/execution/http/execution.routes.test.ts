import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../../shared/db/prisma.js';
import { buildApp } from '../../../entrypoints/api.js';

describe('GET /executions — lịch sử xuyên workflow của user', () => {
  const app = buildApp();
  let tokenA = '';
  let tokenB = '';
  let userA = '';
  let userB = '';
  let workflowA = '';
  let workflowB = '';
  const executionIds: string[] = [];

  beforeAll(async () => {
    const suffix = Date.now();
    const regA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: `list-exec-a-${suffix}@example.com`, password: 'password123' },
    });
    const regB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: `list-exec-b-${suffix}@example.com`, password: 'password123' },
    });
    tokenA = regA.json().accessToken as string;
    tokenB = regB.json().accessToken as string;
    userA = regA.json().user.id as string;
    userB = regB.json().user.id as string;

    const workflowInput = (name: string) => ({
      name,
      concurrencyPolicy: 'ALLOW',
      steps: [{ stepKey: 'wait', type: 'delay', config: { durationMs: 100 }, nextStepKey: null }],
    });
    const wfA = await app.inject({
      method: 'POST',
      url: '/api/v1/workflows',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: workflowInput('WF A'),
    });
    const wfB = await app.inject({
      method: 'POST',
      url: '/api/v1/workflows',
      headers: { authorization: `Bearer ${tokenB}` },
      payload: workflowInput('WF B'),
    });
    workflowA = wfA.json().id as string;
    workflowB = wfB.json().id as string;

    for (const token of [tokenA, tokenA, tokenB]) {
      const workflowId = token === tokenA ? workflowA : workflowB;
      const started = await app.inject({
        method: 'POST',
        url: `/api/v1/workflows/${workflowId}/executions`,
        headers: { authorization: `Bearer ${token}` },
      });
      executionIds.push(started.json().executionId as string);
    }
  });

  afterAll(async () => {
    if (!userA || !userB) return;
    await prisma.executionLog.deleteMany({ where: { executionId: { in: executionIds } } });
    await prisma.executionStep.deleteMany({ where: { executionId: { in: executionIds } } });
    await prisma.execution.deleteMany({ where: { id: { in: executionIds } } });
    await prisma.schedule.deleteMany({ where: { workflowId: { in: [workflowA, workflowB] } } });
    await prisma.workflow.deleteMany({ where: { id: { in: [workflowA, workflowB] } } });
    await prisma.user.deleteMany({ where: { id: { in: [userA, userB] } } });
    await app.close();
    await prisma.$disconnect();
  });

  it('chỉ trả execution của user hiện tại', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/executions',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data).toHaveLength(2);
    for (const item of body.data as Array<{ workflowId: string }>) {
      expect(item.workflowId).toBe(workflowA);
    }
  });

  it('lọc theo status và phân trang cursor', async () => {
    const filtered = await app.inject({
      method: 'GET',
      url: '/api/v1/executions?status=PENDING',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(filtered.json().data).toHaveLength(2);

    const first = await app.inject({
      method: 'GET',
      url: '/api/v1/executions?limit=1',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const firstBody = first.json();
    expect(firstBody.data).toHaveLength(1);
    expect(firstBody.pagination.hasMore).toBe(true);
    expect(firstBody.pagination.nextCursor).toBeTruthy();

    const second = await app.inject({
      method: 'GET',
      url: `/api/v1/executions?limit=1&cursor=${encodeURIComponent(firstBody.pagination.nextCursor)}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const secondBody = second.json();
    expect(secondBody.data).toHaveLength(1);
    expect(secondBody.pagination.hasMore).toBe(false);
    expect(secondBody.data[0].id).not.toBe(firstBody.data[0].id);
  });

  it('không có token → 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/executions' });
    expect(res.statusCode).toBe(401);
  });
});
