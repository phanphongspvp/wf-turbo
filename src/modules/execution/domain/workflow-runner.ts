import { evaluateCondition } from './condition-evaluator.js';
import type { SnapshotStep, WorkflowSnapshot } from './execution-types.js';

export interface HttpRequestInput {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs: number;
}

export interface HttpResponseOutput {
  status: number;
  body: unknown;
}

export interface RunnerHttpClient {
  request(input: HttpRequestInput): Promise<HttpResponseOutput>;
}

export interface RunnerClock {
  sleep(ms: number): Promise<void>;
}

export interface StepExecutionHook {
  onStepStart(step: SnapshotStep, input: unknown): Promise<string>;
  onStepSuccess(stepRecordId: string, step: SnapshotStep, output: unknown): Promise<void>;
  onStepFailure(stepRecordId: string, step: SnapshotStep, errorMessage: string): Promise<void>;
  onLog(level: 'INFO' | 'WARN' | 'ERROR', message: string, stepRecordId?: string): Promise<void>;
}

const MAX_STEPS_PER_RUN = 100;

export class WorkflowRunner {
  constructor(
    private readonly httpClient: RunnerHttpClient,
    private readonly clock: RunnerClock,
  ) {}

  async run(
    snapshot: WorkflowSnapshot,
    hook: StepExecutionHook,
  ): Promise<{ succeeded: boolean; errorMessage?: string; outputs: Record<string, unknown> }> {
    if (snapshot.steps.length === 0) {
      return { succeeded: true, outputs: {} };
    }

    const stepMap = new Map<string, SnapshotStep>(snapshot.steps.map((s) => [s.stepKey, s]));
    const outputs: Record<string, unknown> = {};
    let currentStep: SnapshotStep | undefined = snapshot.steps[0];
    let executedCount = 0;

    while (currentStep) {
      const step = currentStep;
      executedCount += 1;
      if (executedCount > MAX_STEPS_PER_RUN) {
        const msg = `Vượt quá giới hạn ${MAX_STEPS_PER_RUN} bước trong một lần chạy (nghi ngờ vòng lặp vô hạn).`;
        await hook.onLog('ERROR', msg);
        return { succeeded: false, errorMessage: msg, outputs };
      }

      const stepRecordId = await hook.onStepStart(step, step.config);
      await hook.onLog('INFO', `Bắt đầu bước "${step.stepKey}" (${step.type})`, stepRecordId);

      try {
        let nextKey: string | null = null;

        if (step.type === 'http') {
          const res = await this.httpClient.request({
            method: step.config.method,
            url: step.config.url,
            headers: step.config.headers,
            body: step.config.body,
            timeoutMs: step.config.timeoutMs ?? 5_000,
          });
          outputs[step.stepKey] = res;
          await hook.onStepSuccess(stepRecordId, step, res);
          await hook.onLog('INFO', `HTTP ${res.status} từ ${step.config.url}`, stepRecordId);
          nextKey = step.nextStepKey;
        } else if (step.type === 'condition') {
          const matched = evaluateCondition(step.config, { steps: outputs });
          const out = { matched, branch: matched ? 'true' : 'false' };
          outputs[step.stepKey] = out;
          await hook.onStepSuccess(stepRecordId, step, out);
          await hook.onLog('INFO', `Condition "${step.config.field}" → ${matched}`, stepRecordId);
          nextKey = matched ? step.onTrueStepKey : step.onFalseStepKey;
        } else if (step.type === 'delay') {
          await this.clock.sleep(step.config.durationMs);
          const out = { delayedMs: step.config.durationMs };
          outputs[step.stepKey] = out;
          await hook.onStepSuccess(stepRecordId, step, out);
          await hook.onLog('INFO', `Đã chờ ${step.config.durationMs}ms`, stepRecordId);
          nextKey = step.nextStepKey;
        }

        if (!nextKey) {
          break;
        }
        currentStep = stepMap.get(nextKey);
        if (!currentStep) {
          const msg = `Không tìm thấy bước tiếp theo "${nextKey}" trong snapshot.`;
          await hook.onLog('ERROR', msg, stepRecordId);
          return { succeeded: false, errorMessage: msg, outputs };
        }
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        await hook.onStepFailure(stepRecordId, step, errorMessage);
        await hook.onLog('ERROR', `Bước "${step.stepKey}" thất bại: ${errorMessage}`, stepRecordId);
        return { succeeded: false, errorMessage, outputs };
      }
    }

    return { succeeded: true, outputs };
  }
}
