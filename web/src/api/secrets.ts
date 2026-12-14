import { apiFetch } from './client';
import type { Secret } from './types';

export function listSecrets(): Promise<{ data: Secret[] }> {
  return apiFetch('/secrets');
}

export function createSecret(input: { name: string; value: string }): Promise<Secret> {
  return apiFetch('/secrets', { method: 'POST', body: JSON.stringify(input) });
}

export function deleteSecret(name: string): Promise<void> {
  return apiFetch(`/secrets/${encodeURIComponent(name)}`, { method: 'DELETE' });
}
