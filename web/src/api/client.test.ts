import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, setUnauthorizedHandler } from './client';
import type { LoginResponse } from './types';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  setUnauthorizedHandler(null);
});

describe('apiFetch', () => {
  it('gắn Authorization và Content-Type, trả JSON', async () => {
    const user = { id: 'u1', email: 'a@b.c', createdAt: '2026-01-01T00:00:00.000Z' };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ user, accessToken: 'tok' }));
    vi.stubGlobal('fetch', fetchMock);

    const body = await apiFetch<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'a@b.c', password: 'password123' }),
      token: 'tok',
    });

    expect(body.accessToken).toBe('tok');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/auth/login');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tok');
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('204 trả undefined', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    await expect(apiFetch('/secrets/x', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it('lỗi backend → ApiError đúng code/message/details/requestId', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Dữ liệu đầu vào không hợp lệ.',
              details: [{ field: 'name', reason: 'bắt buộc' }],
              requestId: 'req-1',
            },
          },
          400,
        ),
      ),
    );

    const error = (await apiFetch('/workflows', { method: 'POST', body: '{}' }).catch((err) => err)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.details).toEqual([{ field: 'name', reason: 'bắt buộc' }]);
    expect(error.requestId).toBe('req-1');
  });

  it('401 gọi handler unauthorized và vẫn ném ApiError', async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'hết hạn' } }, 401)),
    );

    await expect(apiFetch('/workflows', { token: 'tok' })).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it('response lỗi không phải JSON vẫn tạo ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('oops', { status: 502 })));
    const error = (await apiFetch('/health').catch((err) => err)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(502);
    expect(error.code).toBe('HTTP_502');
  });
});
