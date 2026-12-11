import { prisma } from '../../shared/db/prisma.js';

// Module Schedule sở hữu bảng schedules (ADR-001); module khác chỉ gọi qua index.ts
class ScheduleService {
  async deactivateByWorkflow(workflowId: string): Promise<number> {
    const result = await prisma.schedule.updateMany({
      where: { workflowId, isActive: true },
      data: { isActive: false },
    });
    return result.count;
  }
}

export const scheduleService = new ScheduleService();
