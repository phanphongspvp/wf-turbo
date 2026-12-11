import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../shared/db/prisma.js';
import { buildApp } from './api.js';

// ADR-003 §3.1–3.2: Concurrency Policy (ALLOW / FORBID / REPLACE) và API hủy Execution.
// Suite không chạy worker nên execution được tạo sẽ nằm ở PENDING (= đang hoạt động).
describe('ADR-003 — Concurrency Policy & Cancel', () => {
  const app = buildApp();
  const runId = Date.now();
  const createdEmails: string[] = [];
  let token = '';
  let otherToken = '';

  async function register(email: string): Promise<string> {
    createdEmails.push(email);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email, password: 'password123' },
    });
    return res.json().accessToken as string;
  }

  function auth(t = token) {
    return { authorization: `Bearer ${t}` };
  }

  async function createWorkflow(concurrencyPolicy?: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/workflows',
      headers: auth(),
      payload: {
        name: `Policy WF ${concurrencyPolicy ?? 'default'}`,
        ...(concurrencyPolicy ? { concurrencyPolicy } : {}),
        steps: [{ stepKey: 'wait', type: 'delay', config: { durationMs: 100 } }],
      },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string; concurrencyPolicy: string };
  }

  function start(workflowId: string, idempotencyKey?: string) {
    return app.inject({
      method: 'POST',
      url: `/api/v1/workflows/${workflowId}/executions`,
      headers: { ...auth(), ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}) },
    });
  }

  function cancel(executionId: string, t = token) {
    return app.inject({
      method: 'POST',
      url: `/api/v1/executions/${executionId}/cancel`,
      headers: auth(t),
    });
  }

  function countActive(workflowId: string) {
    return prisma.execution.count({
      where: { workflowId, status: { in: ['PENDING', 'RUNNING'] } },
    });
  }

  beforeAll(async () => {
    token = await register(`policy-${runId}@example.com`);
    otherToken = await register(`policy-other-${runId}@example.com`);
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

  describe('FORBID (mặc định)', () => {
    it('workflow không khai báo policy → FORBID', async () => {
      const wf = await createWorkflow();
      expect(wf.concurrencyPolicy).toBe('FORBID');
    });

    it('đang có execution hoạt động → 409 CONCURRENT_LIMIT_EXCEEDED kèm activeExecutionId', async () => {
      const wf = await createWorkflow();
      const first = await start(wf.id);
      expect(first.statusCode).toBe(202);

      const second = await start(wf.id);
      expect(second.statusCode).toBe(409);
      expect(second.json().error.code).toBe('CONCURRENT_LIMIT_EXCEEDED');
      expect(second.json().error.details).toEqual([
        { field: 'activeExecutionId', reason: first.json().executionId },
      ]);
    });

    it('5 request song song khác key → đúng 1 execution được tạo, còn lại 409 (không 500)', async () => {
      const wf = await createWorkflow();
      const results = await Promise.all(
        Array.from({ length: 5 }, () => start(wf.id, randomUUID())),
      );
      const codes = results.map((r) => r.statusCode).sort();
      expect(codes).toEqual([202, 409, 409, 409, 409]);
      expect(await countActive(wf.id)).toBe(1);
    });

    it('5 request song song cùng Idempotency-Key → tất cả 202 cùng executionId', async () => {
      const wf = await createWorkflow();
      const key = randomUUID();
      const results = await Promise.all(Array.from({ length: 5 }, () => start(wf.id, key)));
      expect(results.map((r) => r.statusCode)).toEqual([202, 202, 202, 202, 202]);
      expect(new Set(results.map((r) => r.json().executionId)).size).toBe(1);
    });

    it('hủy execution đang hoạt động → giải phóng slot, chạy lại được', async () => {
      const wf = await createWorkflow();
      const first = await start(wf.id);

      const cancelled = await cancel(first.json().executionId);
      expect(cancelled.statusCode).toBe(200);
      expect(cancelled.json()).toEqual({
        executionId: first.json().executionId,
        status: 'CANCELLED',
      });

      expect((await start(wf.id)).statusCode).toBe(202);
    });

    it('retry bị chặn khi đang có execution khác hoạt động; hủy xong thì retry được', async () => {
      const wf = await createWorkflow();
      const failed = await prisma.execution.create({
        data: {
          workflowId: wf.id,
          workflowVersion: 1,
          workflowSnapshot: { workflowId: wf.id, name: 'x', version: 1, steps: [] },
          triggerType: 'manual',
          concurrencyPolicy: 'FORBID',
          status: 'FAILED',
          errorMessage: 'boom',
        },
      });
      const active = await start(wf.id);

      const blocked = await app.inject({
        method: 'POST',
        url: `/api/v1/executions/${failed.id}/retry`,
        headers: auth(),
      });
      expect(blocked.statusCode).toBe(409);
      expect(blocked.json().error.code).toBe('CONCURRENT_LIMIT_EXCEEDED');

      await cancel(active.json().executionId);
      const retried = await app.inject({
        method: 'POST',
        url: `/api/v1/executions/${failed.id}/retry`,
        headers: auth(),
      });
      expect(retried.statusCode).toBe(202);
      const row = await prisma.execution.findUniqueOrThrow({
        where: { id: retried.json().executionId },
      });
      expect(row.concurrencyPolicy).toBe('FORBID');
    });
  });

  describe('ALLOW', () => {
    it('cho phép nhiều execution hoạt động cùng lúc', async () => {
      const wf = await createWorkflow('ALLOW');
      expect((await start(wf.id)).statusCode).toBe(202);
      expect((await start(wf.id)).statusCode).toBe(202);
      expect(await countActive(wf.id)).toBe(2);
    });

    it('đổi ALLOW → FORBID: execution ALLOW cũ không chặn lần trigger mới (áp từ lần sau)', async () => {
      const wf = await createWorkflow('ALLOW');
      await start(wf.id);

      const put = await app.inject({
        method: 'PUT',
        url: `/api/v1/workflows/${wf.id}`,
        headers: auth(),
        payload: {
          name: 'Policy WF switched',
          concurrencyPolicy: 'FORBID',
          steps: [{ stepKey: 'wait', type: 'delay', config: { durationMs: 100 } }],
        },
      });
      expect(put.statusCode).toBe(200);

      expect((await start(wf.id)).statusCode).toBe(202);
      expect((await start(wf.id)).statusCode).toBe(409);
    });
  });

  describe('REPLACE', () => {
    it('hủy execution cũ (tăng lock_version) và tạo execution mới', async () => {
      const wf = await createWorkflow('REPLACE');
      const first = await start(wf.id);
      const before = await prisma.execution.findUniqueOrThrow({
        where: { id: first.json().executionId },
      });

      const second = await start(wf.id);
      expect(second.statusCode).toBe(202);

      const old = await prisma.execution.findUniqueOrThrow({ where: { id: before.id } });
      expect(old.status).toBe('CANCELLED');
      expect(old.lockVersion).toBe(before.lockVersion + 1);
      expect(await countActive(wf.id)).toBe(1);
    });

    it('5 request song song → không 500 và cuối cùng chỉ còn 1 execution hoạt động', async () => {
      const wf = await createWorkflow('REPLACE');
      const results = await Promise.all(Array.from({ length: 5 }, () => start(wf.id)));
      for (const r of results) {
        expect([202, 409]).toContain(r.statusCode);
      }
      expect(await countActive(wf.id)).toBe(1);
    });
  });

  describe('Cancel', () => {
    it('hủy execution đã kết thúc → 409 EXECUTION_NOT_CANCELLABLE', async () => {
      const wf = await createWorkflow();
      const exec = await start(wf.id);
      await cancel(exec.json().executionId);

      const again = await cancel(exec.json().executionId);
      expect(again.statusCode).toBe(409);
      expect(again.json().error.code).toBe('EXECUTION_NOT_CANCELLABLE');
    });

    it('hủy execution của user khác → 404, execution không bị đổi', async () => {
      const wf = await createWorkflow();
      const exec = await start(wf.id);

      const res = await cancel(exec.json().executionId, otherToken);
      expect(res.statusCode).toBe(404);
      const row = await prisma.execution.findUniqueOrThrow({
        where: { id: exec.json().executionId },
      });
      expect(row.status).toBe('PENDING');
    });

    it('execution không tồn tại → 404', async () => {
      const res = await cancel(randomUUID());
      expect(res.statusCode).toBe(404);
    });
  });
});
