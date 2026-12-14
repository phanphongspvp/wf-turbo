import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkflow, listWorkflows } from './workflows';
import { startExecution, listExecutions } from './executions';

function ok(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('workflow/execution API', () => {
  it('listWorkflows gọi GET với limit và gắn token từ session', async () => {
    localStorage.setItem(
      'wf.session',
      JSON.stringify({
        accessToken: 'tok',
        user: { id: 'u1', email: 'a@b.com', createdAt: '2026-01-01T00:00:00.000Z' },
      }),
    );
    const fetchMock = vi.fn().mockResolvedValue(ok({ data: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await listWorkflows(50);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/workflows?limit=50');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('createWorkflow POST JSON body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok({ id: 'wf' }, 201));
    vi.stubGlobal('fetch', fetchMock);

    await createWorkflow({
      name: 'WF',
      steps: [{ stepKey: 's', type: 'delay', config: { durationMs: 100 } }],
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/workflows');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toMatchObject({ name: 'WF' });
  });

  it('startExecution gắn Idempotency-Key', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(ok({ executionId: 'e1', status: 'PENDING', statusUrl: '/x' }, 202));
    vi.stubGlobal('fetch', fetchMock);

    await startExecution('wf-1', 'key-1');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/workflows/wf-1/executions');
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toBe('key-1');
  });

  it('listExecutions dựng query status/cursor/limit', async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok({ data: [], pagination: { nextCursor: null, hasMore: false } }));
    vi.stubGlobal('fetch', fetchMock);

    await listExecutions({ status: 'FAILED', cursor: 'abc', limit: 10 });

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/executions?cursor=abc&limit=10&status=FAILED');
  });
});
