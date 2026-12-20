import { afterEach, describe, expect, it, vi } from 'vitest';
import { getMe, updateTimezone } from './me';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('me API', () => {
  it('getMe gọi GET /me', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(json({ id: 'u1', email: 'a@b.com', timezone: 'UTC' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getMe()).resolves.toMatchObject({ timezone: 'UTC' });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/me');
    expect(init.method ?? 'GET').toBe('GET');
  });

  it('updateTimezone PATCH /me với timezone', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(json({ id: 'u1', email: 'a@b.com', timezone: 'Asia/Ho_Chi_Minh' }));
    vi.stubGlobal('fetch', fetchMock);

    await updateTimezone('Asia/Ho_Chi_Minh');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/me');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(String(init.body))).toEqual({ timezone: 'Asia/Ho_Chi_Minh' });
  });
});
