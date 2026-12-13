import { apiFetch } from './client';
import type { Workflow, WorkflowInput } from './types';

export function listWorkflows(limit = 100): Promise<{ data: Workflow[] }> {
  return apiFetch(`/workflows?limit=${limit}`);
}

export function getWorkflow(id: string): Promise<Workflow> {
  return apiFetch(`/workflows/${id}`);
}

export function createWorkflow(input: WorkflowInput): Promise<Workflow> {
  return apiFetch('/workflows', { method: 'POST', body: JSON.stringify(input) });
}

export function updateWorkflow(id: string, input: WorkflowInput): Promise<Workflow> {
  return apiFetch(`/workflows/${id}`, { method: 'PUT', body: JSON.stringify(input) });
}

export function deleteWorkflow(id: string): Promise<void> {
  return apiFetch(`/workflows/${id}`, { method: 'DELETE' });
}
