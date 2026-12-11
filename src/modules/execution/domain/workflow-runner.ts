import { evaluateCondition } from './condition-evaluator.js';
import type { SnapshotStep, WorkflowSnapshot } from './execution-types.js';

export interface HttpRequestInput {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs: number;
  // ADR-003: hủy request đang bay khi execution bị hủy / mất lease
  signal?: AbortSignal;
}

export interface HttpResponseOutput {
  status: number;
  body: unknown;
}

export interface RunnerHttpClient {
  request(input: HttpRequestInput): Promise<HttpResponseOutput>;
}

export interface RunnerClock {
  // Phải reject ngay khi signal bị abort để cắt ngang bước delay dài
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

// ADR-006: resolve ${secret:<name>} trong header lúc chạy, không lưu plaintext vào snapshot
export interface RunnerSecretResolver {
  resolve(userId: string, name: string): Promise<string>;
}

const SECRET_REF = /\$\{secret:([a-zA-Z0-9_-]+)\}/g;

export interface StepExecutionHook {
  onStepStart(step: SnapshotStep, input: unknown): Promise<string>;
  onStepSuccess(stepRecordId: string, step: SnapshotStep, output: unknown): Promise<void>;
  onStepFailure(stepRecordId: string, step: SnapshotStep, errorMessage: string): Promise<void>;
  // Bước bị cắt ngang vì job không còn thuộc worker này (hủy / REPLACE / mất lease)
  onStepAborted(stepRecordId: string, errorMessage: string): Promise<void>;
  onLog(level: 'INFO' | 'WARN' | 'ERROR', message: string, stepRecordId?: string): Promise<void>;
}

const MAX_STEPS_PER_RUN = 100;

export interface RunResult {
  succeeded: boolean;
  // true: dừng giữa chừng vì job không còn thuộc worker này → caller không được ghi kết quả cuối
  aborted?: boolean;
  errorMessage?: string;
  // ADR-007: lỗi tạm thời (mạng, 5xx) được phép retry; lỗi cấu hình/4xx thì không
  retryable?: boolean;
  outputs: Record<string, unknown>;
}

// Lỗi của một bước kèm khả năng retry để use-case quyết định
class StepExecutionError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'StepExecutionError';
  }
}

const ABORTED_MESSAGE = 'Bước bị dừng: Execution đã bị hủy hoặc worker mất lease.';

// Lý do dừng: caller có thể truyền chuỗi qua abort(reason), vd: worker shutdown (ADR-004)
function abortMessage(signal: AbortSignal): string {
  return typeof signal.reason === 'string' ? signal.reason : ABORTED_MESSAGE;
}

interface StepOutcome {
  output: unknown;
  nextKey: string | null;
  logMessage: string;
}

export class WorkflowRunner {
  constructor(
    private readonly httpClient: RunnerHttpClient,
    private readonly clock: RunnerClock,
    private readonly secrets?: RunnerSecretResolver,
  ) {}

  // Vòng điều phối: gọi hook theo thứ tự start → log → success/failure → log, rồi điều hướng sang bước kế tiếp
  // signal: cooperative cancellation (ADR-003 §3.3), kiểm tra trước mỗi bước và truyền xuống HTTP/delay
  async run(
    snapshot: WorkflowSnapshot,
    hook: StepExecutionHook,
    signal?: AbortSignal,
  ): Promise<RunResult> {
    const stepMap = new Map<string, SnapshotStep>(snapshot.steps.map((s) => [s.stepKey, s]));
    const outputs: Record<string, unknown> = {};
    let currentStep: SnapshotStep | undefined = snapshot.steps[0];

    for (let executedCount = 1; currentStep; executedCount++) {
      const step: SnapshotStep = currentStep;
      const stopped = await this.checkBeforeStep(executedCount, hook, outputs, signal);
      if (stopped) return stopped;

      const stepRecordId = await hook.onStepStart(step, step.config);
      await hook.onLog('INFO', `Bắt đầu bước "${step.stepKey}" (${step.type})`, stepRecordId);

      try {
        const outcome = await this.executeStep(step, outputs, signal, snapshot.userId);
        outputs[step.stepKey] = outcome.output;
        await hook.onStepSuccess(stepRecordId, step, outcome.output);
        await hook.onLog('INFO', outcome.logMessage, stepRecordId);

        if (!outcome.nextKey) break;
        currentStep = stepMap.get(outcome.nextKey);
        if (!currentStep) {
          const msg = `Không tìm thấy bước tiếp theo "${outcome.nextKey}" trong snapshot.`;
          await hook.onLog('ERROR', msg, stepRecordId);
          return { succeeded: false, errorMessage: msg, retryable: false, outputs };
        }
      } catch (err) {
        if (signal?.aborted) {
          // Chỉ đóng bước đang chạy dở của chính mình, không ghi log/kết quả execution
          const message = abortMessage(signal);
          await hook.onStepAborted(stepRecordId, message);
          return { succeeded: false, aborted: true, errorMessage: message, outputs };
        }
        const errorMessage = err instanceof Error ? err.message : String(err);
        const retryable = err instanceof StepExecutionError ? err.retryable : true;
        await hook.onStepFailure(stepRecordId, step, errorMessage);
        await hook.onLog('ERROR', `Bước "${step.stepKey}" thất bại: ${errorMessage}`, stepRecordId);
        return { succeeded: false, errorMessage, retryable, outputs };
      }
    }

    return { succeeded: true, outputs };
  }

  // Điều kiện dừng trước khi bắt đầu một bước: bị hủy / vượt giới hạn số bước
  private async checkBeforeStep(
    executedCount: number,
    hook: StepExecutionHook,
    outputs: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<RunResult | null> {
    if (signal?.aborted) {
      return { succeeded: false, aborted: true, errorMessage: abortMessage(signal), outputs };
    }
    if (executedCount > MAX_STEPS_PER_RUN) {
      const msg = `Vượt quá giới hạn ${MAX_STEPS_PER_RUN} bước trong một lần chạy (nghi ngờ vòng lặp vô hạn).`;
      await hook.onLog('ERROR', msg);
      return { succeeded: false, errorMessage: msg, retryable: false, outputs };
    }
    return null;
  }

  // Thực thi nghiệp vụ của đúng một bước, không đụng tới hook
  // Thay giá trị tham chiếu ${secret:<name>} trong header; không resolve nếu không có tham chiếu
  private async resolveHeaders(
    headers: Record<string, string> | undefined,
    userId: string | undefined,
  ): Promise<Record<string, string> | undefined> {
    if (!headers) return headers;
    const entries = await Promise.all(
      Object.entries(headers).map(
        async ([name, value]) => [name, await this.resolveValue(value, userId)] as const,
      ),
    );
    return Object.fromEntries(entries);
  }

  private async resolveValue(value: string, userId: string | undefined): Promise<string> {
    const refs = [...value.matchAll(SECRET_REF)]
      .map((match) => match[1])
      .filter((name): name is string => name !== undefined);
    if (refs.length === 0) return value;
    if (!userId || !this.secrets) {
      throw new StepExecutionError(
        'Không resolve được ${secret:...}: thiếu userId hoặc secret resolver.',
        false,
      );
    }
    let resolved = value;
    for (const name of new Set(refs)) {
      try {
        const secret = await this.secrets.resolve(userId, name);
        resolved = resolved.split(`\${secret:${name}}`).join(secret);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // Secret thiếu/hỏng là lỗi cấu hình, retry không giúp gì (ADR-007)
        throw new StepExecutionError(`Không resolve được secret "${name}": ${message}`, false);
      }
    }
    return resolved;
  }

  private async executeStep(
    step: SnapshotStep,
    outputs: Record<string, unknown>,
    signal?: AbortSignal,
    userId?: string,
  ): Promise<StepOutcome> {
    switch (step.type) {
      case 'http': {
        const res = await this.httpClient.request({
          method: step.config.method,
          url: step.config.url,
          headers: await this.resolveHeaders(step.config.headers, userId),
          body: step.config.body,
          timeoutMs: step.config.timeoutMs ?? 5_000,
          signal,
        });
        // #6: chỉ 2xx mới là thành công; 5xx retryable, 3xx/4xx thì không (ADR-007)
        if (res.status < 200 || res.status >= 300) {
          throw new StepExecutionError(
            `HTTP ${res.status} (ngoài 2xx) từ ${step.config.url}`,
            res.status >= 500,
          );
        }
        return { output: res, nextKey: step.nextStepKey, logMessage: `HTTP ${res.status} từ ${step.config.url}` };
      }
      case 'condition': {
        const matched = evaluateCondition(step.config, { steps: outputs });
        return {
          output: { matched, branch: matched ? 'true' : 'false' },
          nextKey: matched ? step.onTrueStepKey : step.onFalseStepKey,
          logMessage: `Condition "${step.config.field}" → ${matched}`,
        };
      }
      case 'delay':
        await this.clock.sleep(step.config.durationMs, signal);
        return {
          output: { delayedMs: step.config.durationMs },
          nextKey: step.nextStepKey,
          logMessage: `Đã chờ ${step.config.durationMs}ms`,
        };
    }
  }
}
