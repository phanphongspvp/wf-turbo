import { apiFetch } from './client';
import type { Me } from './types';

export function getMe(): Promise<Me> {
  return apiFetch('/me');
}

export function updateTimezone(timezone: string): Promise<Me> {
  return apiFetch('/me', {
    method: 'PATCH',
    body: JSON.stringify({ timezone }),
  });
}
