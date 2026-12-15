import type { Schedule } from '@prisma/client';
import { AppError, NotFoundError } from '../../shared/errors/app-error.js';
import { prisma } from '../../shared/db/prisma.js';
import { getUserTimezone } from '../auth/index.js';
import { workflowService } from '../workflow/index.js';
import { nextRunAfter } from './schedule.cron.js';
import type { CreateScheduleInput, UpdateScheduleInput } from './schedule.schema.js';

const MAX_SCHEDULES_PER_WORKFLOW = 10;

export interface ScheduleDTO {
  id: string;
  workflowId: string;
  cronExpr: string;
  timezone: string;
  misfirePolicy: string;
  isActive: boolean;
  nextRunAt: Date;
  lastRunAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DueScheduleDTO {
  id: string;
  workflowId: string;
  cronExpr: string;
  timezone: string;
  misfirePolicy: string;
  nextRunAt: Date;
}

function toScheduleDTO(row: Schedule): ScheduleDTO {
  return {
    id: row.id,
    workflowId: row.workflowId,
    cronExpr: row.cronExpr,
    timezone: row.timezone,
    misfirePolicy: row.misfirePolicy,
    isActive: row.isActive,
    nextRunAt: row.nextRunAt,
    lastRunAt: row.lastRunAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

class ScheduleService {
  async deactivateByWorkflow(workflowId: string): Promise<number> {
    const result = await prisma.schedule.updateMany({
      where: { workflowId, isActive: true },
      data: { isActive: false },
    });
    return result.count;
  }

  async createForWorkflow(
    userId: string,
    workflowId: string,
    input: CreateScheduleInput,
  ): Promise<ScheduleDTO> {
    await workflowService.assertOwnership(workflowId, userId);
    const timezone = await getUserTimezone(userId);
    const nextRunAt = nextRunAfter(input.cronExpr, timezone, new Date());

    return prisma.$transaction(async (tx) => {
      // Tuần tự hoá tạo lịch theo workflow để chặn race vượt giới hạn 10 lịch
      await tx.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${workflowId}::text, 0::bigint))
      `;
      const count = await tx.schedule.count({ where: { workflowId, deletedAt: null } });
      if (count >= MAX_SCHEDULES_PER_WORKFLOW) {
        throw new AppError(
          422,
          'SCHEDULE_LIMIT_EXCEEDED',
          `Mỗi workflow tối đa ${MAX_SCHEDULES_PER_WORKFLOW} lịch chưa xoá.`,
        );
      }
      const row = await tx.schedule.create({
        data: {
          workflowId,
          cronExpr: input.cronExpr,
          timezone,
          misfirePolicy: input.misfirePolicy,
          nextRunAt,
        },
      });
      return toScheduleDTO(row);
    });
  }

  async listForWorkflow(userId: string, workflowId: string): Promise<ScheduleDTO[]> {
    await workflowService.assertOwnership(workflowId, userId);
    const rows = await prisma.schedule.findMany({
      where: { workflowId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toScheduleDTO);
  }

  async update(
    userId: string,
    scheduleId: string,
    input: UpdateScheduleInput,
  ): Promise<ScheduleDTO> {
    const existing = await findVisibleSchedule(scheduleId);
    await workflowService.assertOwnership(existing.workflowId, userId);

    const cronExpr = input.cronExpr ?? existing.cronExpr;
    const cronChanged = input.cronExpr !== undefined && input.cronExpr !== existing.cronExpr;
    const reactivated = input.isActive === true && !existing.isActive;
    const nextRunAt =
      cronChanged || reactivated
        ? nextRunAfter(cronExpr, existing.timezone, new Date())
        : existing.nextRunAt;

    const row = await prisma.schedule.update({
      where: { id: scheduleId },
      data: {
        ...(input.cronExpr !== undefined ? { cronExpr: input.cronExpr } : {}),
        ...(input.misfirePolicy !== undefined ? { misfirePolicy: input.misfirePolicy } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        nextRunAt,
      },
    });
    return toScheduleDTO(row);
  }

  async remove(userId: string, scheduleId: string): Promise<void> {
    const existing = await findVisibleSchedule(scheduleId);
    await workflowService.assertOwnership(existing.workflowId, userId);
    await prisma.schedule.update({
      where: { id: scheduleId },
      data: { deletedAt: new Date(), isActive: false },
    });
  }

  async findDue(now: Date, limit: number): Promise<DueScheduleDTO[]> {
    const rows = await prisma.schedule.findMany({
      where: { isActive: true, deletedAt: null, nextRunAt: { lte: now } },
      orderBy: { nextRunAt: 'asc' },
      take: limit,
    });
    return rows.map((row) => ({
      id: row.id,
      workflowId: row.workflowId,
      cronExpr: row.cronExpr,
      timezone: row.timezone,
      misfirePolicy: row.misfirePolicy,
      nextRunAt: row.nextRunAt,
    }));
  }

  async advance(scheduleId: string, nextRunAt: Date, lastRunAt: Date): Promise<void> {
    await prisma.schedule.update({
      where: { id: scheduleId },
      data: { nextRunAt, lastRunAt },
    });
  }

  async deactivate(scheduleId: string): Promise<void> {
    await prisma.schedule.updateMany({
      where: { id: scheduleId },
      data: { isActive: false },
    });
  }
}

async function findVisibleSchedule(scheduleId: string): Promise<Schedule> {
  const existing = await prisma.schedule.findFirst({
    where: { id: scheduleId, deletedAt: null },
  });
  if (!existing) {
    throw new NotFoundError('Không tìm thấy Schedule.');
  }
  return existing;
}

export const scheduleService = new ScheduleService();
