import type { SnapshotConditionStep } from './execution-types.js';

/**
 * Tra giá trị lồng nhau theo đường dẫn dot-notation, ví dụ: "steps.check_http.status"
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function resolvePath(context: Record<string, unknown>, path: string): unknown {
  const parts = path.split('.');
  let current: unknown = context;
  for (const part of parts) {
    if (!isRecord(current)) {
      return undefined;
    }
    current = current[part];
  }
  return current;
}

type ConditionConfig = SnapshotConditionStep['config'];
type Comparator = (actual: unknown, expected: ConditionConfig['value']) => boolean;

const bothNumbers = (a: unknown, b: unknown): [number, number] | null =>
  typeof a === 'number' && typeof b === 'number' ? [a, b] : null;

// Record theo operator: TypeScript bắt buộc khai báo đủ mọi operator (thay cho switch)
const COMPARATORS: Record<ConditionConfig['operator'], Comparator> = {
  eq: (actual, expected) => actual === expected,
  neq: (actual, expected) => actual !== expected,
  gt: (actual, expected) => {
    const nums = bothNumbers(actual, expected);
    return nums !== null && nums[0] > nums[1];
  },
  lt: (actual, expected) => {
    const nums = bothNumbers(actual, expected);
    return nums !== null && nums[0] < nums[1];
  },
  contains: (actual, expected) =>
    typeof actual === 'string' && typeof expected === 'string' && actual.includes(expected),
};

export function evaluateCondition(config: ConditionConfig, context: Record<string, unknown>): boolean {
  return COMPARATORS[config.operator](resolvePath(context, config.field), config.value);
}
