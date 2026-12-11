import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../shared/db/prisma.js';
import { NotFoundError } from '../../shared/errors/app-error.js';
import { workflowInputSchema, type WorkflowInput } from './workflow.schema.js';
import { workflowService } from './workflow.service.js';

function makeInput(overrides: Partial<WorkflowInput> = {}): WorkflowInput {
  return workflowInputSchema.parse({
    name: 'Service Test WF',
    description: 'Mô tả',
    isActive: true,
    concurrencyPolicy: 'FORBID',
    steps: [
      {
        stepKey: 'fetch',
        type: 'http',
        config: { method: 'GET', url: 'https://example.com' },
        nextStepKey: 'wait',
      },
      { stepKey: 'wait', type: 'delay', config: { durationMs: 100 }, nextStepKey: null },
    ],
    ...overrides,
  });
}

describe('WorkflowService (PostgreSQL)', () => {
  const runId = Date.now();
  let ownerId = '';
  let strangerId = '';

  beforeAll(async () => {
    const owner = await prisma.user.create({
      data: { email: `wf-owner-${runId}@example.com`, passwordHash: 'test-hash' },
    });
    const stranger = await prisma.user.create({
      data: { email: `wf-stranger-${runId}@example.com`, passwordHash: 'test-hash' },
    });
    ownerId = owner.id;
    strangerId = stranger.id;
  });

  afterAll(async () => {
    await prisma.workflow.deleteMany({ where: { userId: { in: [ownerId, strangerId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [ownerId, strangerId] } } });
    await prisma.$disconnect();
  });

  it('create: tạo workflow + steps và getDefinition map đúng loại bước', async () => {
    const created = await workflowService.create(ownerId, makeInput());

    expect(created.steps.map((s) => s.stepKey)).toEqual(['fetch', 'wait']);

    const definition = await workflowService.getDefinition(created.id, ownerId);
    expect(definition).toMatchObject({
      name: 'Service Test WF',
      version: 1,
      concurrencyPolicy: 'FORBID',
      isActive: true,
    });
    expect(definition.steps[0]).toMatchObject({ type: 'http', nextStepKey: 'wait' });
    expect(definition.steps[1]).toMatchObject({ type: 'delay', nextStepKey: null });
  });

  it('getDefinition/update/softDelete: user khác sở hữu → NotFoundError', async () => {
    const created = await workflowService.create(ownerId, makeInput());
    await expect(workflowService.getDefinition(created.id, strangerId)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(
      workflowService.update(strangerId, created.id, makeInput({ name: 'Hijack' })),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(workflowService.softDelete(strangerId, created.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('update: tăng version và thay toàn bộ danh sách steps', async () => {
    const created = await workflowService.create(ownerId, makeInput());
    const updated = await workflowService.update(
      ownerId,
      created.id,
      makeInput({
        name: 'Updated WF',
        steps: [{ stepKey: 'only', type: 'delay', config: { durationMs: 200 }, nextStepKey: null }],
      }),
    );

    expect(updated.name).toBe('Updated WF');
    expect(updated.version).toBe(2);
    expect(updated.steps.map((s) => s.stepKey)).toEqual(['only']);
  });

  it('listByUser: tôn trọng limit', async () => {
    await workflowService.create(ownerId, makeInput({ name: 'List A' }));
    await workflowService.create(ownerId, makeInput({ name: 'List B' }));

    const page = await workflowService.listByUser(ownerId, 1);
    expect(page).toHaveLength(1);
  });

  it('softDelete: ẩn khỏi getForEdit và đánh dấu deletedAt/isActive', async () => {
    const created = await workflowService.create(ownerId, makeInput());
    await workflowService.softDelete(ownerId, created.id);

    await expect(workflowService.getForEdit(ownerId, created.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    const row = await prisma.workflow.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.deletedAt).not.toBeNull();
    expect(row.isActive).toBe(false);
  });
});
