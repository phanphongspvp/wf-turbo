import { beforeEach, describe, expect, it } from 'vitest';
import { tokenStore } from './token';
import type { AuthUser } from '../api/types';

const user: AuthUser = { id: 'u1', email: 'a@b.c', createdAt: '2026-01-01T00:00:00.000Z' };

function base64url(value: object): string {
  return btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function jwt(expSeconds: number): string {
  return `${base64url({ alg: 'HS256' })}.${base64url({ sub: user.id, exp: expSeconds })}.sig`;
}

beforeEach(() => {
  localStorage.clear();
});

describe('tokenStore', () => {
  it('lưu, đọc token và user', () => {
    tokenStore.set(jwt(Math.floor(Date.now() / 1000) + 3600), user);
    expect(tokenStore.get()).toBeTruthy();
    expect(tokenStore.user()).toEqual(user);
    expect(tokenStore.isValid()).toBe(true);
  });

  it('token hết hạn → isValid false', () => {
    tokenStore.set(jwt(Math.floor(Date.now() / 1000) - 10), user);
    expect(tokenStore.isValid()).toBe(false);
  });

  it('token rác → isValid false, không throw', () => {
    tokenStore.set('not-a-jwt', user);
    expect(tokenStore.isValid()).toBe(false);
  });

  it('clear xóa toàn bộ session', () => {
    tokenStore.set(jwt(Math.floor(Date.now() / 1000) + 3600), user);
    tokenStore.clear();
    expect(tokenStore.get()).toBeNull();
    expect(tokenStore.user()).toBeNull();
  });
});
