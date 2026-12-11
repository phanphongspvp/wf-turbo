import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FetchHttpClient } from './fetch-http-client.js';

// Server test chạy trên 127.0.0.1 → bật allowPrivateHosts cho phép loopback
const client = new FetchHttpClient({ allowPrivateHosts: true });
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
    if (req.url === '/redirect-loop') {
      res.statusCode = 302;
      res.setHeader('location', '/redirect-loop');
      res.end();
      return;
    }
    if (req.url === '/big') {
      res.setHeader('content-type', 'text/plain');
      res.end('x'.repeat(1_100_000));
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

  it('chặn SSRF tới loopback khi không bật allowPrivateHosts (ADR-005)', async () => {
    const strict = new FetchHttpClient();
    await expect(
      strict.request({ method: 'GET', url: `${baseUrl}/json`, timeoutMs: 2_000 }),
    ).rejects.toThrow(/SSRF/);
  });

  it('chặn metadata cloud, IP nội bộ và IPv6 loopback', async () => {
    const strict = new FetchHttpClient();
    for (const url of [
      'http://169.254.169.254/latest/meta-data',
      'http://10.0.0.5/',
      'http://192.168.1.1/',
      'http://[::1]/',
    ]) {
      await expect(strict.request({ method: 'GET', url, timeoutMs: 1_000 })).rejects.toThrow(
        /SSRF/,
      );
    }
  });

  it('chặn scheme không phải http/https', async () => {
    const strict = new FetchHttpClient();
    await expect(
      strict.request({ method: 'GET', url: 'file:///etc/passwd', timeoutMs: 1_000 }),
    ).rejects.toThrow(/http\/https/);
  });

  it('giới hạn số lần redirect', async () => {
    await expect(
      client.request({ method: 'GET', url: `${baseUrl}/redirect-loop`, timeoutMs: 2_000 }),
    ).rejects.toThrow(/redirect/);
  });

  it('giới hạn kích thước response (1 MiB)', async () => {
    await expect(
      client.request({ method: 'GET', url: `${baseUrl}/big`, timeoutMs: 2_000 }),
    ).rejects.toThrow(/giới hạn/);
  });
});
