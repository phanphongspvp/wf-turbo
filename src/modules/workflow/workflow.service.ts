import type { Prisma } from '@prisma/client';
import { prisma } from '../../shared/db/prisma.js';
import { NotFoundError } from '../../shared/errors/app-error.js';
import { eventBus } from '../../shared/events/event-bus.js';
import type { ConcurrencyPolicy, WorkflowDefinitionDTO, WorkflowStepDTO } from './workflow.dto.js';
import type { WorkflowInput } from './workflow.schema.js';

function mapStepsToDto(
  steps: Array<{
    stepKey: string;
    type: string;
    config: Prisma.JsonValue;
    nextStepKey: string | null;
    onTrueStepKey: string | null;
    onFalseStepKey: string | null;
    position: number;
  }>,
): WorkflowStepDTO[] {
  return steps.map((s) => {
    if (s.type === 'condition') {
      return {
        stepKey: s.stepKey,
        type: 'condition',
        config: s.config as WorkflowStepDTO['config'] & { field: string; operator: 'eq' | 'neq' | 'gt' | 'lt' | 'contains'; value: string | number | boolean },
        nextStepKey: null,
        onTrueStepKey: s.onTrueStepKey,
        onFalseStepKey: s.onFalseStepKey,
        position: s.position,
      };
    }
    if (s.type === 'delay') {
      return {
        stepKey: s.stepKey,
        type: 'delay',
        config: s.config as { durationMs: number },
        nextStepKey: s.nextStepKey,
        onTrueStepKey: null,
        onFalseStepKey: null,
        position: s.position,
      };
    }
    return {
      stepKey: s.stepKey,
      type: 'http',
      config: s.config as {
        method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
        url: string;
        headers?: Record<string, string>;
        body?: unknown;
        timeoutMs?: number;
      },
      nextStepKey: s.nextStepKey,
      onTrueStepKey: null,
      onFalseStepKey: null,
      position: s.position,
    };
  });
}

function buildStepCreateData(steps: WorkflowInput['steps']) {
  return steps.map((step, index) => ({
    stepKey: step.stepKey,
    type: step.type,
    config: step.config as Prisma.InputJsonValue,
    nextStepKey: step.type === 'condition' ? null : step.nextStepKey,
    onTrueStepKey: step.type === 'condition' ? step.onTrueStepKey : null,
    onFalseStepKey: step.type === 'condition' ? step.onFalseStepKey : null,
    position: index,
  }));
}

export class WorkflowService {
  async create(userId: string, input: WorkflowInput) {
    return prisma.workflow.create({
      data: {
        userId,
        name: input.name,
        description: input.description ?? null,
        isActive: input.isActive,
        concurrencyPolicy: input.concurrencyPolicy,
        steps: {
          create: buildStepCreateData(input.steps),
        },
      },
      include: {
        steps: { orderBy: { position: 'asc' } },
      },
    });
  }

  async listByUser(userId: string, limit = 20) {
    return prisma.workflow.findMany({
      where: { userId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 100),
      include: {
        steps: { orderBy: { position: 'asc' } },
      },
    });
  }

  async getForEdit(userId: string, workflowId: string) {
    const wf = await prisma.workflow.findFirst({
      where: { id: workflowId, userId, deletedAt: null },
      include: {
        steps: { orderBy: { position: 'asc' } },
      },
    });
    if (!wf) {
      throw new NotFoundError('Không tìm thấy Workflow.');
    }
    return wf;
  }

  // Public interface cho module Execution: chỉ trả về DTO, không lộ Prisma model
  async getDefinition(workflowId: string, userId?: string): Promise<WorkflowDefinitionDTO> {
    const wf = await prisma.workflow.findFirst({
      where: {
        id: workflowId,
        deletedAt: null,
        ...(userId ? { userId } : {}),
      },
      include: {
        steps: { orderBy: { position: 'asc' } },
      },
    });

    if (!wf) {
      throw new NotFoundError('Không tìm thấy Workflow.');
    }

    return {
      id: wf.id,
      userId: wf.userId,
      name: wf.name,
      version: wf.version,
      isActive: wf.isActive,
      concurrencyPolicy: wf.concurrencyPolicy as ConcurrencyPolicy,
      steps: mapStepsToDto(wf.steps),
    };
  }

  async update(userId: string, workflowId: string, input: WorkflowInput) {
    const existing = await prisma.workflow.findFirst({
      where: { id: workflowId, userId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundError('Không tìm thấy Workflow.');
    }

    return prisma.$transaction(async (tx) => {
      await tx.workflowStep.deleteMany({ where: { workflowId } });
      return tx.workflow.update({
        where: { id: workflowId },
        data: {
          name: input.name,
          description: input.description ?? null,
          isActive: input.isActive,
          concurrencyPolicy: input.concurrencyPolicy,
          version: { increment: 1 },
          steps: {
            create: buildStepCreateData(input.steps),
          },
        },
        include: {
          steps: { orderBy: { position: 'asc' } },
        },
      });
    });
  }

  async softDelete(userId: string, workflowId: string): Promise<void> {
    const existing = await prisma.workflow.findFirst({
      where: { id: workflowId, userId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundError('Không tìm thấy Workflow.');
    }

    await prisma.$transaction(async (tx) => {
      await tx.workflow.update({
        where: { id: workflowId },
        data: { deletedAt: new Date(), isActive: false },
      });
      await tx.schedule.updateMany({
        where: { workflowId },
        data: { isActive: false },
      });
    });

    // Phá phụ thuộc vòng: Workflow phát event để Execution tự hủy job đang chạy
    eventBus.emit('workflow.deleted', { workflowId, userId });
  }
}

export const workflowService = new WorkflowService();
