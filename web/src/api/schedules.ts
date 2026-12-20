import { apiFetch } from './client';
import type { CreateScheduleInput, Schedule, UpdateScheduleInput } from './types';

export function listSchedules(workflowId: string): Promise<{ data: Schedule[] }> {
  return apiFetch(`/workflows/${workflowId}/schedules`);
}

export function createSchedule(
  workflowId: string,
  input: CreateScheduleInput,
): Promise<Schedule> {
  return apiFetch(`/workflows/${workflowId}/schedules`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateSchedule(
  scheduleId: string,
  input: UpdateScheduleInput,
): Promise<Schedule> {
  return apiFetch(`/schedules/${scheduleId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteSchedule(scheduleId: string): Promise<void> {
  return apiFetch(`/schedules/${scheduleId}`, { method: 'DELETE' });
}
