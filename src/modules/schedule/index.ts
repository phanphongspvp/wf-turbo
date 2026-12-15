import { eventBus } from '../../shared/events/event-bus.js';
import { scheduleService } from './schedule.service.js';

// Phản ứng phụ xuyên module qua event (ADR-001): workflow bị xóa mềm → tắt lịch của nó.
// Import module này ở composition root (API) để đăng ký listener.
eventBus.on<{ workflowId: string }>('workflow.deleted', async ({ workflowId }) => {
  await scheduleService.deactivateByWorkflow(workflowId);
});

export { scheduleService } from './schedule.service.js';
export {
  listScheduleSlots,
  nextRunAfter,
  validateCronExpr,
  validateTimezone,
} from './schedule.cron.js';
