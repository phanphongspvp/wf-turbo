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

export interface RunResult {
  succeeded: boolean;
  errorMessage?: string;
  outputs: Record<string, unknown>;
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
  ) {}

  // Vòng điều phối: gọi hook theo thứ tự start → log → success/failure → log, rồi điều hướng sang bước kế tiếp
  async run(snapshot: WorkflowSnapshot, hook: StepExecutionHook): Promise<RunResult> {
    const stepMap = new Map<string, SnapshotStep>(snapshot.steps.map((s) => [s.stepKey, s]));
    const outputs: Record<string, unknown> = {};
    let currentStep: SnapshotStep | undefined = snapshot.steps[0];

    for (let executedCount = 1; currentStep; executedCount++) {
      const step: SnapshotStep = currentStep;
      if (executedCount > MAX_STEPS_PER_RUN) {
        const msg = `Vượt quá giới hạn ${MAX_STEPS_PER_RUN} bước trong một lần chạy (nghi ngờ vòng lặp vô hạn).`;
        await hook.onLog('ERROR', msg);
        return { succeeded: false, errorMessage: msg, outputs };
      }

      const stepRecordId = await hook.onStepStart(step, step.config);
      await hook.onLog('INFO', `Bắt đầu bước "${step.stepKey}" (${step.type})`, stepRecordId);

      try {
        const outcome = await this.executeStep(step, outputs);
        outputs[step.stepKey] = outcome.output;
        await hook.onStepSuccess(stepRecordId, step, outcome.output);
        await hook.onLog('INFO', outcome.logMessage, stepRecordId);

        if (!outcome.nextKey) break;
        currentStep = stepMap.get(outcome.nextKey);
        if (!currentStep) {
          const msg = `Không tìm thấy bước tiếp theo "${outcome.nextKey}" trong snapshot.`;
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

  // Thực thi nghiệp vụ của đúng một bước, không đụng tới hook
  private async executeStep(
    step: SnapshotStep,
    outputs: Record<string, unknown>,
  ): Promise<StepOutcome> {
    switch (step.type) {
      case 'http': {
        const res = await this.httpClient.request({
          method: step.config.method,
          url: step.config.url,
          headers: step.config.headers,
          body: step.config.body,
          timeoutMs: step.config.timeoutMs ?? 5_000,
        });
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
        await this.clock.sleep(step.config.durationMs);
        return {
          output: { delayedMs: step.config.durationMs },
          nextKey: step.nextStepKey,
          logMessage: `Đã chờ ${step.config.durationMs}ms`,
        };
    }
  }
}
