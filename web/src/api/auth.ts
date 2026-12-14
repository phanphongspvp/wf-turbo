import { apiFetch } from './client';
import type { LoginResponse } from './types';

interface Credentials {
  email: string;
  password: string;
}

export function login(input: Credentials): Promise<LoginResponse> {
  return apiFetch<LoginResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function register(input: Credentials): Promise<LoginResponse> {
  return apiFetch<LoginResponse>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
