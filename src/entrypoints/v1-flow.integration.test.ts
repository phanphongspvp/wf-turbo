import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { executionUseCases } from '../modules/execution/index.js';
import { prisma } from '../shared/db/prisma.js';
import { buildApp } from './api.js';

describe('V1 End-to-End Integration Flow (Fastify + PostgreSQL + Worker)', () => {
  const app = buildApp();
  const testEmail = `mentor-test-${Date.now()}@example.com`;
  let createdUserId = '';

  afterAll(async () => {
    if (createdUserId) {
      const wfs = await prisma.workflow.findMany({
        where: { userId: createdUserId },
        select: { id: true },
      });
      const wfIds = wfs.map((w) => w.id);
      if (wfIds.length > 0) {
        // #25: FK history là RESTRICT → dọn logs/steps trước executions
        await prisma.executionLog.deleteMany({ where: { execution: { workflowId: { in: wfIds } } } });
        await prisma.executionStep.deleteMany({ where: { execution: { workflowId: { in: wfIds } } } });
        await prisma.execution.deleteMany({ where: { workflowId: { in: wfIds } } });
        await prisma.schedule.deleteMany({ where: { workflowId: { in: wfIds } } });
        await prisma.workflow.deleteMany({ where: { id: { in: wfIds } } });
      }
      await prisma.user.delete({ where: { id: createdUserId } }).catch(() => {});
    }
    await app.close();
    await prisma.$disconnect();
  });

  it('đăng ký → tạo workflow → chạy async (202 + Idempotency-Key) → worker xử lý → chặn retry khi SUCCEEDED (409)', async () => {
    // 1. Register
    const regRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: testEmail, password: 'password123' },
    });
    expect(regRes.statusCode).toBe(201);
    const regBody = regRes.json();
    createdUserId = regBody.user.id;
    const token = regBody.accessToken as string;

    // 2. Create Workflow (dùng delay 100ms để không phụ thuộc internet trong test)
    const wfRes = await app.inject({
      method: 'POST',
      url: '/api/v1/workflows',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: 'V1 Smoke Workflow',
        steps: [
          {
            stepKey: 'short_wait',
            type: 'delay',
            config: { durationMs: 100 },
            nextStepKey: null,
          },
        ],
      },
    });
    expect(wfRes.statusCode).toBe(201);
    const wfId = wfRes.json().id as string;

    // 3. Trigger Execution với Idempotency-Key (gửi 2 lần phải trả cùng 1 executionId)
    const idemKey = randomUUID();
    const run1 = await app.inject({
      method: 'POST',
      url: `/api/v1/workflows/${wfId}/executions`,
      headers: { authorization: `Bearer ${token}`, 'idempotency-key': idemKey },
    });
    expect(run1.statusCode).toBe(202);
    expect(run1.json().status).toBe('PENDING');

    const run2 = await app.inject({
      method: 'POST',
      url: `/api/v1/workflows/${wfId}/executions`,
      headers: { authorization: `Bearer ${token}`, 'idempotency-key': idemKey },
    });
    expect(run2.statusCode).toBe(202);
    expect(run2.json().executionId).toBe(run1.json().executionId);

    const executionId = run1.json().executionId as string;

    // 4. Worker lấy job PENDING bằng SKIP LOCKED và thực thi
    const processed = await executionUseCases.processNextJob();
    expect(processed).toBe(true);

    // 5. Kiểm tra Execution đã SUCCEEDED + có log
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/executions/${executionId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().status).toBe('SUCCEEDED');
    expect(detailRes.json().steps).toHaveLength(1);

    const logsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/executions/${executionId}/logs`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logsRes.statusCode).toBe(200);
    expect(logsRes.json().data.length).toBeGreaterThanOrEqual(2);

    // 6. Cố retry Execution đã SUCCEEDED → Domain rule trả 409 Conflict
    const retryRes = await app.inject({
      method: 'POST',
      url: `/api/v1/executions/${executionId}/retry`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(retryRes.statusCode).toBe(409);
    expect(retryRes.json().error.code).toBe('EXECUTION_NOT_RETRYABLE');
  });
});
