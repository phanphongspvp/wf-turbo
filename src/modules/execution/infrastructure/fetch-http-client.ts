import { lookup } from 'node:dns/promises';
import type {
  HttpRequestInput,
  HttpResponseOutput,
  RunnerClock,
  RunnerHttpClient,
} from '../domain/workflow-runner.js';

const MAX_REDIRECTS = 3;
const MAX_RESPONSE_BYTES = 1_048_576; // 1 MiB
const REDIRECT_STATUSES = [301, 302, 303, 307, 308];

// IPv4 CIDR không được phép gọi ra (loopback, private, link-local/metadata, multicast...)
const FORBIDDEN_V4_RANGES: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

export interface FetchHttpClientOptions {
  // Chỉ dùng cho test với server 127.0.0.1; production để false
  allowPrivateHosts?: boolean;
}

function ipv4ToInt(address: string): number | null {
  const parts = address.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = value * 256 + n;
  }
  return value;
}

function isForbiddenIpv4(address: string): boolean {
  const value = ipv4ToInt(address);
  if (value === null) return true;
  return FORBIDDEN_V4_RANGES.some(([base, prefix]) => {
    const baseInt = ipv4ToInt(base);
    if (baseInt === null) return false;
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    return (value & mask) === (baseInt & mask);
  });
}

const FORBIDDEN_V6_PREFIXES = ['fc', 'fd', 'ff', '2001:db8', '64:ff9b', '2001:0:'];

function isForbiddenIpv6(address: string): boolean {
  const addr = address.toLowerCase();
  if (addr === '::' || addr === '::1') return true;
  // IPv4-mapped (::ffff:a.b.c.d): kiểm tra phần IPv4; không parse được thì chặn
  if (addr.startsWith('::ffff:')) {
    const mapped = addr.slice('::ffff:'.length);
    return ipv4ToInt(mapped) === null || isForbiddenIpv4(mapped);
  }
  if (FORBIDDEN_V6_PREFIXES.some((prefix) => addr.startsWith(prefix))) return true;
  return /^fe[89ab]/.test(addr); // link-local fe80::/10
}

async function assertSafeHost(hostname: string, allowPrivateHosts: boolean): Promise<void> {
  if (allowPrivateHosts) return;
  const addresses = await lookup(hostname, { all: true, verbatim: true });
  if (addresses.length === 0) {
    throw new Error(`Không resolve được host "${hostname}".`);
  }
  for (const { address, family } of addresses) {
    const forbidden = family === 4 ? isForbiddenIpv4(address) : isForbiddenIpv6(address);
    if (forbidden) {
      throw new Error(`Chặn SSRF: "${hostname}" trỏ tới địa chỉ không công khai (${address}).`);
    }
  }
}

async function assertSafeUrl(rawUrl: string, allowPrivateHosts: boolean): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`URL không hợp lệ: "${rawUrl}".`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Chỉ cho phép http/https, nhận "${url.protocol}".`);
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  await assertSafeHost(hostname, allowPrivateHosts);
  return url;
}

// Đọc body theo stream và cắt khi vượt giới hạn, tránh response lớn làm tràn bộ nhớ Worker
async function readBodyWithLimit(res: Response): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw new Error(`Response vượt quá giới hạn ${MAX_RESPONSE_BYTES} byte.`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8');
}

function parseBody(text: string, contentType: string): unknown {
  if (text.length === 0) return null;
  return contentType.includes('application/json') ? JSON.parse(text) : text;
}

function buildSignal(input: HttpRequestInput): AbortSignal {
  const timeout = AbortSignal.timeout(input.timeoutMs);
  return input.signal ? AbortSignal.any([timeout, input.signal]) : timeout;
}

function serializeBody(input: HttpRequestInput): string | undefined {
  return input.body === undefined ? undefined : JSON.stringify(input.body);
}

function isRedirect(status: number): boolean {
  return REDIRECT_STATUSES.includes(status);
}

// 301/302/303: chuyển sang GET không body; 307/308: giữ nguyên method/body
function switchesToGet(status: number): boolean {
  return status === 301 || status === 302 || status === 303;
}

export class FetchHttpClient implements RunnerHttpClient {
  constructor(private readonly options: FetchHttpClientOptions = {}) {}

  async request(input: HttpRequestInput): Promise<HttpResponseOutput> {
    const allowPrivateHosts = this.options.allowPrivateHosts ?? false;
    let url = await assertSafeUrl(input.url, allowPrivateHosts);
    let method = input.method;
    let body = serializeBody(input);

    for (let redirects = 0; ; redirects++) {
      const res = await fetch(url, {
        method,
        headers: input.headers,
        body,
        redirect: 'manual',
        signal: buildSignal(input),
      });

      if (!isRedirect(res.status)) {
        const contentType = res.headers.get('content-type') ?? '';
        const text = await readBodyWithLimit(res);
        return { status: res.status, body: parseBody(text, contentType) };
      }

      if (redirects >= MAX_REDIRECTS) {
        throw new Error(`Vượt quá ${MAX_REDIRECTS} lần redirect.`);
      }
      await res.body?.cancel();
      const location = res.headers.get('location');
      if (!location) {
        throw new Error('Response redirect thiếu header Location.');
      }
      url = await assertSafeUrl(new URL(location, url).toString(), allowPrivateHosts);
      if (switchesToGet(res.status)) {
        method = 'GET';
        body = undefined;
      }
    }
  }
}

export class SystemClock implements RunnerClock {
  sleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      const timer = setTimeout(resolve, ms);
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(signal.reason);
        },
        { once: true },
      );
    });
  }
}
