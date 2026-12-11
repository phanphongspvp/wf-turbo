import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../shared/db/prisma.js';
import { buildApp } from './api.js';

describe('V1 Hardening — error format, query validation, idempotency race', () => {
  const app = buildApp();
  const runId = Date.now();
  const createdEmails: string[] = [];
  let token = '';
  let workflowId = '';

  function auth() {
    return { authorization: `Bearer ${token}` };
  }

  beforeAll(async () => {
    const email = `hardening-${runId}@example.com`;
    createdEmails.push(email);
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email, password: 'password123' },
    });
    token = reg.json().accessToken as string;

    const wf = await app.inject({
      method: 'POST',
      url: '/api/v1/workflows',
      headers: auth(),
      payload: {
        name: 'Hardening WF',
        // Suite này tạo nhiều execution liên tiếp trên cùng workflow (không có worker),
        // policy chạy chồng được test riêng ở concurrency-policy.integration.test.ts
        concurrencyPolicy: 'ALLOW',
        steps: [{ stepKey: 'wait', type: 'delay', config: { durationMs: 100 } }],
      },
    });
    workflowId = wf.json().id as string;
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { in: createdEmails } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);
    const wfIds = (
      await prisma.workflow.findMany({ where: { userId: { in: userIds } }, select: { id: true } })
    ).map((w) => w.id);
    // #25: FK history là RESTRICT → dọn logs/steps trước executions
    await prisma.executionLog.deleteMany({ where: { execution: { workflowId: { in: wfIds } } } });
    await prisma.executionStep.deleteMany({ where: { execution: { workflowId: { in: wfIds } } } });
    await prisma.execution.deleteMany({ where: { workflowId: { in: wfIds } } });
    await prisma.workflow.deleteMany({ where: { id: { in: wfIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
    await prisma.$disconnect();
  });

  describe('Error handler', () => {
    it('body JSON hỏng → 400 VALIDATION_ERROR đúng khuôn (không phải 500)', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        headers: { 'content-type': 'application/json' },
        payload: '{"email": ',
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
      expect(res.json().error.requestId).toBeTruthy();
    });

    it('route không tồn tại → 404 RESOURCE_NOT_FOUND đúng khuôn', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/khong-ton-tai' });
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe('RESOURCE_NOT_FOUND');
      expect(res.json().error.requestId).toBeTruthy();
    });
  });

  describe('Query validation', () => {
    it.each([
      ['GET /workflows?limit=abc', () => '/api/v1/workflows?limit=abc'],
      ['GET /workflows/:id/executions?limit=abc', () => `/api/v1/workflows/${workflowId}/executions?limit=abc`],
      ['GET /workflows/:id/executions?cursor=rac', () => `/api/v1/workflows/${workflowId}/executions?cursor=rac`],
    ])('%s → 400 VALIDATION_ERROR', async (_name, url) => {
      const res = await app.inject({ method: 'GET', url: url(), headers: auth() });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    });

    it('GET /executions/:id/logs?limit=abc → 400 VALIDATION_ERROR', async () => {
      const run = await app.inject({
        method: 'POST',
        url: `/api/v1/workflows/${workflowId}/executions`,
        headers: auth(),
      });
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/executions/${run.json().executionId}/logs?limit=abc`,
        headers: auth(),
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('Idempotency & race', () => {
    it('retry 2 lần cùng Idempotency-Key → cùng executionId (202), không 500', async () => {
      const failed = await prisma.execution.create({
        data: {
          workflowId,
          workflowVersion: 1,
          workflowSnapshot: { workflowId, name: 'Hardening WF', version: 1, steps: [] },
          triggerType: 'manual',
          concurrencyPolicy: 'ALLOW',
          status: 'FAILED',
          errorMessage: 'boom',
        },
      });
      const key = randomUUID();
      const retry = () =>
        app.inject({
          method: 'POST',
          url: `/api/v1/executions/${failed.id}/retry`,
          headers: { ...auth(), 'idempotency-key': key },
        });

      const r1 = await retry();
      const r2 = await retry();
      expect(r1.statusCode).toBe(202);
      expect(r2.statusCode).toBe(202);
      expect(r2.json().executionId).toBe(r1.json().executionId);
    });

    it('start song song cùng Idempotency-Key → mọi request 202 cùng 1 executionId', async () => {
      const key = randomUUID();
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          app.inject({
            method: 'POST',
            url: `/api/v1/workflows/${workflowId}/executions`,
            headers: { ...auth(), 'idempotency-key': key },
          }),
        ),
      );
      expect(results.map((r) => r.statusCode)).toEqual([202, 202, 202, 202, 202]);
      expect(new Set(results.map((r) => r.json().executionId)).size).toBe(1);
    });

    it('register song song cùng email → 1 request 201, còn lại 409 (không 500)', async () => {
      const email = `race-${runId}@example.com`;
      createdEmails.push(email);
      const results = await Promise.all(
        Array.from({ length: 3 }, () =>
          app.inject({
            method: 'POST',
            url: '/api/v1/auth/register',
            payload: { email, password: 'password123' },
          }),
        ),
      );
      const statuses = results.map((r) => r.statusCode).sort();
      expect(statuses).toEqual([201, 409, 409]);
      for (const r of results.filter((x) => x.statusCode === 409)) {
        expect(r.json().error.code).toBe('EMAIL_ALREADY_EXISTS');
      }
    });
  });
});
