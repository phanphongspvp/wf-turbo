import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { toInputJson } from '../../shared/db/json.js';
import { prisma } from '../../shared/db/prisma.js';
import { ConflictError, NotFoundError } from '../../shared/errors/app-error.js';
import { enqueueEvent } from '../../shared/events/outbox.js';
import type { WorkflowDefinitionDTO, WorkflowStepDTO } from './workflow.dto.js';
import type { WorkflowInput } from './workflow.schema.js';

// Validate config đọc từ DB thay vì ép kiểu `as` (#17)
const httpConfigSchema = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  url: z.string(),
  headers: z.record(z.string()).optional(),
  body: z.unknown().optional(),
  timeoutMs: z.number().optional(),
});
const conditionConfigSchema = z.object({
  field: z.string(),
  operator: z.enum(['eq', 'neq', 'gt', 'lt', 'contains']),
  value: z.union([z.string(), z.number(), z.boolean()]),
});
const delayConfigSchema = z.object({ durationMs: z.number() });
const concurrencyPolicySchema = z.enum(['ALLOW', 'FORBID', 'REPLACE']);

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
        config: conditionConfigSchema.parse(s.config),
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
        config: delayConfigSchema.parse(s.config),
        nextStepKey: s.nextStepKey,
        onTrueStepKey: null,
        onFalseStepKey: null,
        position: s.position,
      };
    }
    return {
      stepKey: s.stepKey,
      type: 'http',
      config: httpConfigSchema.parse(s.config),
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
    config: toInputJson(step.config),
    nextStepKey: step.type === 'condition' ? null : step.nextStepKey,
    onTrueStepKey: step.type === 'condition' ? step.onTrueStepKey : null,
    onFalseStepKey: step.type === 'condition' ? step.onFalseStepKey : null,
    position: index,
  }));
}

class WorkflowService {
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
      take: limit,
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

  // Kiểm tra quyền sở hữu nhẹ (chỉ select id) — dùng cho các endpoint chỉ đọc của module khác
  async assertOwnership(workflowId: string, userId: string): Promise<void> {
    const owned = await prisma.workflow.findFirst({
      where: { id: workflowId, userId, deletedAt: null },
      select: { id: true },
    });
    if (!owned) {
      throw new NotFoundError('Không tìm thấy Workflow.');
    }
  }

  // Public interface cho module Execution: lọc execution xuyên workflow mà không query chéo bảng
  async listIdsByUser(userId: string): Promise<string[]> {
    const rows = await prisma.workflow.findMany({
      where: { userId, deletedAt: null },
      select: { id: true },
    });
    return rows.map((row) => row.id);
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
      concurrencyPolicy: concurrencyPolicySchema.parse(wf.concurrencyPolicy),
      steps: mapStepsToDto(wf.steps),
    };
  }

  // Optimistic lock §10: đọc version TRONG transaction rồi đưa version vào WHERE.
  // Hai request sửa đồng thời: request sau nhận 409 thay vì ghi đè im lặng (lost update).
  async update(userId: string, workflowId: string, input: WorkflowInput) {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.workflow.findFirst({
        where: { id: workflowId, userId, deletedAt: null },
      });
      if (!existing) {
        throw new NotFoundError('Không tìm thấy Workflow.');
      }

      // Xóa steps cũ trước; nếu update sau đó vấp version conflict thì transaction rollback
      await tx.workflowStep.deleteMany({ where: { workflowId } });

      try {
        return await tx.workflow.update({
          where: { id: workflowId, version: existing.version },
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
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
          throw new ConflictError(
            'WORKFLOW_VERSION_CONFLICT',
            'Workflow vừa được cập nhật bởi yêu cầu khác. Hãy tải lại rồi thử lại.',
          );
        }
        throw err;
      }
    });
  }

  async softDelete(userId: string, workflowId: string): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const existing = await tx.workflow.findFirst({
        where: { id: workflowId, userId, deletedAt: null },
      });
      if (!existing) {
        throw new NotFoundError('Không tìm thấy Workflow.');
      }

      const updated = await tx.workflow.updateMany({
        where: { id: workflowId, version: existing.version, deletedAt: null },
        data: { deletedAt: new Date(), isActive: false },
      });
      if (updated.count === 0) {
        throw new ConflictError(
          'WORKFLOW_VERSION_CONFLICT',
          'Workflow vừa được cập nhật bởi yêu cầu khác. Hãy tải lại rồi thử lại.',
        );
      }

      // Phá phụ thuộc vòng: event vào outbox trong CÙNG transaction (ADR-008).
      // Dispatcher ở process API sẽ publish cho Execution hủy job và Schedule tắt lịch.
      await enqueueEvent(tx, 'workflow.deleted', { workflowId, userId });
    });
  }
}

export const workflowService = new WorkflowService();
