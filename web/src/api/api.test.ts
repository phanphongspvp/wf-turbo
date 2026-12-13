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
});

describe('workflow/execution API', () => {
  it('listWorkflows gọi GET với limit', async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok({ data: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await listWorkflows(50);

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/workflows?limit=50');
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
