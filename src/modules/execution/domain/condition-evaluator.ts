import type { SnapshotConditionStep } from './execution-types.js';

/**
 * Tra giá trị lồng nhau theo đường dẫn dot-notation, ví dụ: "steps.check_http.status"
 */
export function resolvePath(context: Record<string, unknown>, path: string): unknown {
  const parts = path.split('.');
  let current: unknown = context;
  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

export function evaluateCondition(
  config: SnapshotConditionStep['config'],
  context: Record<string, unknown>,
): boolean {
  const actual = resolvePath(context, config.field);
  const expected = config.value;

  switch (config.operator) {
    case 'eq':
      return actual === expected;
    case 'neq':
      return actual !== expected;
    case 'gt':
      return typeof actual === 'number' && typeof expected === 'number' && actual > expected;
    case 'lt':
      return typeof actual === 'number' && typeof expected === 'number' && actual < expected;
    case 'contains':
      if (typeof actual === 'string' && typeof expected === 'string') {
        return actual.includes(expected);
      }
      return false;
  }
}
