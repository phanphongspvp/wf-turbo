import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FetchHttpClient } from './fetch-http-client.js';

const client = new FetchHttpClient();
let server: Server;
let baseUrl = '';

beforeAll(async () => {
  server = createServer((req, res) => {
    // /slow: không phản hồi để test timeout phía client
    if (req.url === '/slow') return;
    if (req.url === '/text') {
      res.setHeader('content-type', 'text/plain');
      res.end('hello');
      return;
    }
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          method: req.method,
          header: req.headers['x-test'] ?? null,
          body: Buffer.concat(chunks).toString('utf8'),
        }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('FetchHttpClient (HTTP thật trên localhost)', () => {
  it('GET: trả status và parse JSON theo content-type', async () => {
    const res = await client.request({ method: 'GET', url: `${baseUrl}/json`, timeoutMs: 2_000 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ method: 'GET', header: null, body: '' });
  });

  it('POST: gửi header và body JSON', async () => {
    const res = await client.request({
      method: 'POST',
      url: `${baseUrl}/json`,
      headers: { 'x-test': 'abc', 'content-type': 'application/json' },
      body: { a: 1 },
      timeoutMs: 2_000,
    });
    expect(res.body).toEqual({ method: 'POST', header: 'abc', body: '{"a":1}' });
  });

  it('response không phải JSON: trả text thô', async () => {
    const res = await client.request({ method: 'GET', url: `${baseUrl}/text`, timeoutMs: 2_000 });
    expect(res.body).toBe('hello');
  });

  it('quá timeoutMs → reject', async () => {
    await expect(
      client.request({ method: 'GET', url: `${baseUrl}/slow`, timeoutMs: 100 }),
    ).rejects.toThrow();
  });
});
