import { z } from 'zod';

const stepKeySchema = z
  .string()
  .trim()
  .min(1, 'stepKey không được để trống')
  .max(80)
  .regex(/^[a-zA-Z0-9_-]+$/, 'stepKey chỉ gồm chữ, số, dấu gạch dưới hoặc gạch ngang');

const httpStepSchema = z.object({
  stepKey: stepKeySchema,
  type: z.literal('http'),
  config: z
    .object({
      method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).default('GET'),
      url: z.string().url('Phải là URL hợp lệ (http/https)'),
      headers: z.record(z.string()).optional(),
      body: z.unknown().optional(),
      timeoutMs: z.number().int().min(100).max(30_000).default(5_000),
    })
    .strict(),
  nextStepKey: stepKeySchema.nullable().optional().default(null),
});

const conditionStepSchema = z.object({
  stepKey: stepKeySchema,
  type: z.literal('condition'),
  config: z
    .object({
      field: z.string().min(1, 'field không được để trống'),
      operator: z.enum(['eq', 'neq', 'gt', 'lt', 'contains']),
      value: z.union([z.string(), z.number(), z.boolean()]),
    })
    .strict(),
  onTrueStepKey: stepKeySchema.nullable().optional().default(null),
  onFalseStepKey: stepKeySchema.nullable().optional().default(null),
});

const delayStepSchema = z.object({
  stepKey: stepKeySchema,
  type: z.literal('delay'),
  config: z
    .object({
      durationMs: z.number().int().min(100).max(60_000),
    })
    .strict(),
  nextStepKey: stepKeySchema.nullable().optional().default(null),
});

const workflowStepInputSchema = z.discriminatedUnion('type', [
  httpStepSchema,
  conditionStepSchema,
  delayStepSchema,
]);

export const workflowInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Tên workflow không được để trống').max(150),
    description: z.string().max(1000).nullable().optional(),
    isActive: z.boolean().optional().default(true),
    // ADR-003: luật khi trigger lúc workflow đang có execution PENDING/RUNNING
    concurrencyPolicy: z.enum(['ALLOW', 'FORBID', 'REPLACE']).optional().default('FORBID'),
    // Giới hạn khớp MAX_STEPS_PER_RUN của runner, tránh input khổng lồ
    steps: z.array(workflowStepInputSchema).min(1, 'Workflow phải có ít nhất 1 bước').max(100, 'Workflow không được vượt quá 100 bước'),
  })
  .superRefine((data, ctx) => {
    const keys = new Set<string>();
    data.steps.forEach((step, i) => {
      if (keys.has(step.stepKey)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['steps', i, 'stepKey'],
          message: `stepKey "${step.stepKey}" bị trùng lặp`,
        });
      }
      keys.add(step.stepKey);
    });

    data.steps.forEach((step, i) => {
      for (const target of getTargets(step)) {
        const message = validateTarget(step.stepKey, target.key, keys);
        if (message) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['steps', i, target.field], message });
        }
      }
    });

    const cycle = findCycle(data.steps);
    if (cycle) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['steps'],
        message: `Workflow có vòng lặp: ${cycle.join(' → ')}`,
      });
    }

    for (const key of findUnreachableKeys(data.steps)) {
      const index = data.steps.findIndex((step) => step.stepKey === key);
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['steps', index, 'stepKey'],
        message: `Bước "${key}" không thể tới được từ bước đầu tiên`,
      });
    }
  });

type WorkflowStepInput = z.infer<typeof workflowStepInputSchema>;

// Các cạnh đi ra của một bước: condition có 2 nhánh, các loại khác có 1 nextStepKey
function getTargets(step: WorkflowStepInput): Array<{ field: string; key: string | null }> {
  return step.type === 'condition'
    ? [
        { field: 'onTrueStepKey', key: step.onTrueStepKey },
        { field: 'onFalseStepKey', key: step.onFalseStepKey },
      ]
    : [{ field: 'nextStepKey', key: step.nextStepKey }];
}

function validateTarget(stepKey: string, targetKey: string | null, keys: Set<string>): string | null {
  if (targetKey === null) return null;
  if (targetKey === stepKey) return `Bước "${stepKey}" không thể tự trỏ vào chính nó`;
  if (!keys.has(targetKey)) return `Bước đích "${targetKey}" không tồn tại trong workflow`;
  return null;
}

// Cạnh đi ra của mỗi stepKey; bỏ self-loop vì validateTarget đã báo lỗi riêng
function buildEdges(steps: WorkflowStepInput[]): Map<string, string[]> {
  const edges = new Map<string, string[]>();
  for (const step of steps) {
    edges.set(
      step.stepKey,
      getTargets(step)
        .map((target) => target.key)
        .filter((key): key is string => key !== null && key !== step.stepKey),
    );
  }
  return edges;
}

// DFS 3 màu: trả chuỗi vòng lặp (vd: A → B → A) hoặc null
function findCycle(steps: WorkflowStepInput[]): string[] | null {
  const edges = buildEdges(steps);
  const visiting: string[] = [];
  const visited = new Set<string>();

  const visit = (key: string): string[] | null => {
    const cycleStart = visiting.indexOf(key);
    if (cycleStart !== -1) return [...visiting.slice(cycleStart), key];
    if (visited.has(key)) return null;

    visiting.push(key);
    for (const next of edges.get(key) ?? []) {
      const cycle = visit(next);
      if (cycle) return cycle;
    }
    visiting.pop();
    visited.add(key);
    return null;
  };

  for (const step of steps) {
    const cycle = visit(step.stepKey);
    if (cycle) return cycle;
  }
  return null;
}

// Duyệt từ bước đầu tiên (runner luôn bắt đầu ở steps[0]); trả các stepKey không tới được
function findUnreachableKeys(steps: WorkflowStepInput[]): string[] {
  const first = steps[0];
  if (!first) return [];

  const edges = buildEdges(steps);
  const reachable = new Set<string>();
  const queue = [first.stepKey];

  for (let i = 0; i < queue.length; i++) {
    const key = queue[i];
    if (key === undefined || reachable.has(key)) continue;
    reachable.add(key);
    queue.push(...(edges.get(key) ?? []));
  }

  return [...new Set(steps.map((step) => step.stepKey))].filter((key) => !reachable.has(key));
}

export type WorkflowInput = z.infer<typeof workflowInputSchema>;
