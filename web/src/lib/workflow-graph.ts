export interface GraphStep {
  stepKey: string;
  type: string;
  nextStepKey?: string | null;
  onTrueStepKey?: string | null;
  onFalseStepKey?: string | null;
}

export interface GraphIssue {
  stepKey?: string;
  field?: string;
  message: string;
}

type Edge = { field: string; key: string | null | undefined };

function outgoing(step: GraphStep): Edge[] {
  if (step.type === 'condition') {
    return [
      { field: 'onTrueStepKey', key: step.onTrueStepKey },
      { field: 'onFalseStepKey', key: step.onFalseStepKey },
    ];
  }
  return [{ field: 'nextStepKey', key: step.nextStepKey }];
}

function findCycle(steps: GraphStep[]): string[] | null {
  const byKey = new Map(steps.map((step) => [step.stepKey, step]));
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];

  const visit = (key: string): string[] | null => {
    const current = state.get(key) ?? 0;
    if (current === 1) {
      const start = stack.indexOf(key);
      return [...stack.slice(start), key];
    }
    if (current === 2) return null;
    state.set(key, 1);
    stack.push(key);
    for (const edge of outgoing(byKey.get(key) ?? { stepKey: key, type: 'http' })) {
      if (!edge.key || !byKey.has(edge.key)) continue;
      const cycle = visit(edge.key);
      if (cycle) return cycle;
    }
    stack.pop();
    state.set(key, 2);
    return null;
  };

  for (const step of steps) {
    const cycle = visit(step.stepKey);
    if (cycle) return cycle;
  }
  return null;
}

function reachableKeys(steps: GraphStep[]): Set<string> {
  const byKey = new Map(steps.map((step) => [step.stepKey, step]));
  const seen = new Set<string>();
  const start = steps[0];
  if (!start) return seen;
  const queue = [start.stepKey];
  while (queue.length > 0) {
    const key = queue.shift() as string;
    if (seen.has(key)) continue;
    seen.add(key);
    const step = byKey.get(key);
    if (!step) continue;
    for (const edge of outgoing(step)) {
      if (edge.key && byKey.has(edge.key) && !seen.has(edge.key)) queue.push(edge.key);
    }
  }
  return seen;
}

export function validateWorkflowGraph(steps: GraphStep[]): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const keys = new Set<string>();

  for (const step of steps) {
    if (!step.stepKey.trim()) {
      issues.push({ stepKey: step.stepKey, field: 'stepKey', message: 'stepKey không được để trống' });
    }
    if (keys.has(step.stepKey)) {
      issues.push({
        stepKey: step.stepKey,
        field: 'stepKey',
        message: `stepKey "${step.stepKey}" bị trùng lặp`,
      });
    }
    keys.add(step.stepKey);
  }

  for (const step of steps) {
    for (const edge of outgoing(step)) {
      if (!edge.key) continue;
      if (edge.key === step.stepKey) {
        issues.push({
          stepKey: step.stepKey,
          field: edge.field,
          message: `Bước "${step.stepKey}" không thể trỏ tới chính nó`,
        });
      } else if (!keys.has(edge.key)) {
        issues.push({
          stepKey: step.stepKey,
          field: edge.field,
          message: `Bước "${step.stepKey}" trỏ tới "${edge.key}" không tồn tại`,
        });
      }
    }
  }

  const cycle = findCycle(steps);
  if (cycle) {
    issues.push({ field: 'steps', message: `Workflow có vòng lặp: ${cycle.join(' → ')}` });
  }

  const reachable = reachableKeys(steps);
  for (const step of steps) {
    if (!reachable.has(step.stepKey)) {
      issues.push({
        stepKey: step.stepKey,
        field: 'stepKey',
        message: `Bước "${step.stepKey}" không thể tới được từ bước đầu tiên`,
      });
    }
  }

  return issues;
}
