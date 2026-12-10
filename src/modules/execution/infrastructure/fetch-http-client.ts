import type {
  HttpRequestInput,
  HttpResponseOutput,
  RunnerClock,
  RunnerHttpClient,
} from '../domain/workflow-runner.js';

export class FetchHttpClient implements RunnerHttpClient {
  async request(input: HttpRequestInput): Promise<HttpResponseOutput> {
    const res = await fetch(input.url, {
      method: input.method,
      headers: input.headers,
      body: input.body !== undefined ? JSON.stringify(input.body) : undefined,
      signal: input.signal
        ? AbortSignal.any([AbortSignal.timeout(input.timeoutMs), input.signal])
        : AbortSignal.timeout(input.timeoutMs),
    });

    const contentType = res.headers.get('content-type') ?? '';
    const body = contentType.includes('application/json') ? await res.json() : await res.text();

    return {
      status: res.status,
      body,
    };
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
