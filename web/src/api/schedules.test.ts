import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSchedule, deleteSchedule, listSchedules, updateSchedule } from './schedules';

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

describe('schedules API', () => {
  it('listSchedules gọi GET theo workflow', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ data: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await listSchedules('wf-1');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/workflows/wf-1/schedules');
    expect(init.method ?? 'GET').toBe('GET');
  });

  it('createSchedule POST JSON body và trả schedule', async () => {
    const created = {
      id: 's1',
      workflowId: 'wf-1',
      cronExpr: '*/5 * * * *',
      timezone: 'UTC',
      misfirePolicy: 'RUN_ONCE',
      isActive: true,
      nextRunAt: '2026-12-20T00:00:00.000Z',
      lastRunAt: null,
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    };
    const fetchMock = vi.fn().mockResolvedValue(json(created, 201));
    vi.stubGlobal('fetch', fetchMock);

    const result = await createSchedule('wf-1', { cronExpr: '*/5 * * * *' });

    expect(result).toEqual(created);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/workflows/wf-1/schedules');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ cronExpr: '*/5 * * * *' });
  });

  it('updateSchedule PATCH JSON body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ id: 's1', isActive: false }));
    vi.stubGlobal('fetch', fetchMock);

    await updateSchedule('s1', { isActive: false });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/schedules/s1');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(String(init.body))).toEqual({ isActive: false });
  });

  it('deleteSchedule gọi DELETE', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(deleteSchedule('s1')).resolves.toBeUndefined();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/schedules/s1');
    expect(init.method).toBe('DELETE');
  });
});
