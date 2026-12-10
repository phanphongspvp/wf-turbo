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

export const workflowStepInputSchema = z.discriminatedUnion('type', [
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
    steps: z.array(workflowStepInputSchema).min(1, 'Workflow phải có ít nhất 1 bước'),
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

export type WorkflowInput = z.infer<typeof workflowInputSchema>;
