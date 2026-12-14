import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ValidationError } from '../../../shared/errors/app-error.js';
import { prisma } from '../../../shared/db/prisma.js';
import { PrismaExecutionRepository } from './prisma-execution.repository.js';

describe('PrismaExecutionRepository.listByUser', () => {
  const repo = new PrismaExecutionRepository();
  let userA = '';
  let userB = '';
  let workflowA = '';
  let workflowDeleted = '';
  let workflowB = '';
  let older = '';
  let newer = '';
  let deletedWfExecution = '';
  let otherUserExecution = '';

  beforeAll(async () => {
    const a = await prisma.user.create({
      data: { email: `list-user-a-${Date.now()}@example.com`, passwordHash: 'x' },
      select: { id: true },
    });
    const b = await prisma.user.create({
      data: { email: `list-user-b-${Date.now()}@example.com`, passwordHash: 'x' },
      select: { id: true },
    });
    userA = a.id;
    userB = b.id;

    const wfA = await prisma.workflow.create({ data: { userId: userA, name: 'A' }, select: { id: true } });
    const wfDel = await prisma.workflow.create({
      data: { userId: userA, name: 'A deleted', deletedAt: new Date() },
      select: { id: true },
    });
    const wfB = await prisma.workflow.create({ data: { userId: userB, name: 'B' }, select: { id: true } });
    workflowA = wfA.id;
    workflowDeleted = wfDel.id;
    workflowB = wfB.id;

    const base = {
      workflowVersion: 1,
      triggerType: 'manual',
      concurrencyPolicy: 'ALLOW',
      workflowSnapshot: { workflowId: 'wf', name: 'WF', version: 1, steps: [] },
    };
    const oldRow = await prisma.execution.create({
      data: { ...base, workflowId: workflowA, status: 'SUCCEEDED', createdAt: new Date('2026-01-01T00:00:00Z') },
      select: { id: true },
    });
    const newRow = await prisma.execution.create({
      data: { ...base, workflowId: workflowA, status: 'FAILED', createdAt: new Date('2026-01-02T00:00:00Z') },
      select: { id: true },
    });
    const delRow = await prisma.execution.create({
      data: { ...base, workflowId: workflowDeleted, status: 'PENDING', createdAt: new Date('2026-01-03T00:00:00Z') },
      select: { id: true },
    });
    const otherRow = await prisma.execution.create({
      data: { ...base, workflowId: workflowB, status: 'PENDING', createdAt: new Date('2026-01-04T00:00:00Z') },
      select: { id: true },
    });
    older = oldRow.id;
    newer = newRow.id;
    deletedWfExecution = delRow.id;
    otherUserExecution = otherRow.id;
  });

  afterAll(async () => {
    const workflowIds = [workflowA, workflowDeleted, workflowB];
    await prisma.executionLog.deleteMany({ where: { execution: { workflowId: { in: workflowIds } } } });
    await prisma.executionStep.deleteMany({ where: { execution: { workflowId: { in: workflowIds } } } });
    await prisma.execution.deleteMany({ where: { workflowId: { in: workflowIds } } });
    await prisma.workflow.deleteMany({ where: { id: { in: workflowIds } } });
    await prisma.user.deleteMany({ where: { id: { in: [userA, userB] } } });
    await prisma.$disconnect();
  });

  it('chỉ trả execution của user, bỏ workflow đã xóa mềm, mới nhất trước', async () => {
    const page = await repo.listByUser([workflowA], { limit: 10 });
    expect(page.data.map((row) => row.id)).toEqual([newer, older]);
    expect(page.data.map((row) => row.id)).not.toContain(deletedWfExecution);
    expect(page.data.map((row) => row.id)).not.toContain(otherUserExecution);
    expect(page.pagination).toEqual({ nextCursor: null, hasMore: false });
  });

  it('lọc theo status', async () => {
    const page = await repo.listByUser([workflowA], { limit: 10, status: 'FAILED' });
    expect(page.data.map((row) => row.id)).toEqual([newer]);
  });

  it('phân trang cursor: limit 1 rồi lấy trang kế', async () => {
    const first = await repo.listByUser([workflowA], { limit: 1 });
    expect(first.data.map((row) => row.id)).toEqual([newer]);
    expect(first.pagination.hasMore).toBe(true);
    expect(first.pagination.nextCursor).toBeTruthy();

    const second = await repo.listByUser([workflowA], { limit: 1, cursor: first.pagination.nextCursor ?? undefined });
    expect(second.data.map((row) => row.id)).toEqual([older]);
    expect(second.pagination.hasMore).toBe(false);
  });

  it('cursor sai định dạng → ValidationError', async () => {
    await expect(repo.listByUser([workflowA], { limit: 1, cursor: 'not-a-cursor' })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});
