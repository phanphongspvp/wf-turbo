export type CronMode =
  | 'minutes'
  | 'hourly'
  | 'hours'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'advanced';

export interface CronDraft {
  mode: CronMode;
  minutesInterval: number;
  minute: number;
  hoursInterval: number;
  hour: number;
  dayOfMonth: number;
  weekdays: number[];
  advanced: string;
}

export const defaultCronDraft: CronDraft = {
  mode: 'daily',
  minutesInterval: 5,
  minute: 0,
  hoursInterval: 2,
  hour: 8,
  dayOfMonth: 1,
  weekdays: [1],
  advanced: '0 8 * * *',
};

function two(value: number): string {
  return String(value).padStart(2, '0');
}

function parseNumber(value: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(value)) return null;
  const number = Number(value);
  return number >= min && number <= max ? number : null;
}

function parseWeekdays(value: string): number[] | null {
  const days: number[] = [];
  for (const item of value.split(',')) {
    const parsed = parseNumber(item, 0, 7);
    if (parsed === null) return null;
    const day = parsed === 7 ? 0 : parsed;
    if (days.includes(day)) return null;
    days.push(day);
  }
  if (days.length === 0) return null;
  return days.sort((a, b) => a - b);
}

export function buildCron(draft: CronDraft): string {
  switch (draft.mode) {
    case 'minutes':
      return draft.minutesInterval <= 1 ? '* * * * *' : `*/${draft.minutesInterval} * * * *`;
    case 'hourly':
      return `${draft.minute} * * * *`;
    case 'hours':
      return `${draft.minute} */${draft.hoursInterval} * * *`;
    case 'daily':
      return `${draft.minute} ${draft.hour} * * *`;
    case 'weekly':
      if (draft.weekdays.length === 0) return '';
      return `${draft.minute} ${draft.hour} * * ${[...draft.weekdays].sort((a, b) => a - b).join(',')}`;
    case 'monthly':
      return `${draft.minute} ${draft.hour} ${draft.dayOfMonth} * *`;
    case 'advanced':
      return draft.advanced.trim();
  }
}

function parseFiveParts(raw: string, parts: string[]): CronDraft | null {
  const [min, hour, dom, month, dow] = parts as [string, string, string, string, string];
  if (month !== '*') return null;
  if (min === '*' && hour === '*' && dom === '*' && dow === '*') {
    return { ...defaultCronDraft, mode: 'minutes', minutesInterval: 1 };
  }
  const minStep = /^\*\/(\d+)$/.exec(min);
  if (minStep && hour === '*' && dom === '*' && dow === '*') {
    const step = parseNumber(minStep[1] ?? '', 1, 59);
    if (step !== null) return { ...defaultCronDraft, mode: 'minutes', minutesInterval: step };
  }
  const minute = parseNumber(min, 0, 59);
  if (minute === null) return null;
  if (hour === '*' && dom === '*' && dow === '*') {
    return { ...defaultCronDraft, mode: 'hourly', minute };
  }
  const hourStep = /^\*\/(\d+)$/.exec(hour);
  if (hourStep && dom === '*' && dow === '*') {
    const step = parseNumber(hourStep[1] ?? '', 1, 23);
    if (step !== null) {
      return { ...defaultCronDraft, mode: 'hours', hoursInterval: step, minute };
    }
  }
  const parsedHour = parseNumber(hour, 0, 23);
  if (parsedHour === null) return null;
  if (dom === '*' && dow === '*') {
    return { ...defaultCronDraft, mode: 'daily', hour: parsedHour, minute };
  }
  if (dom === '*' && dow !== '*') {
    const weekdays = parseWeekdays(dow);
    if (!weekdays) return null;
    return { ...defaultCronDraft, mode: 'weekly', weekdays, hour: parsedHour, minute };
  }
  if (dow !== '*') return null;
  const dayOfMonth = parseNumber(dom, 1, 31);
  if (dayOfMonth === null) return null;
  return { ...defaultCronDraft, mode: 'monthly', dayOfMonth, hour: parsedHour, minute };
}

export function parseCron(cronExpr: string): CronDraft {
  const raw = cronExpr.trim();
  const parts = raw.split(/\s+/);
  if (parts.length === 5) {
    const parsed = parseFiveParts(raw, parts);
    if (parsed) return parsed;
  }
  return { ...defaultCronDraft, mode: 'advanced', advanced: raw };
}

const weekdayLabels: Record<number, string> = {
  0: 'CN',
  1: 'T2',
  2: 'T3',
  3: 'T4',
  4: 'T5',
  5: 'T6',
  6: 'T7',
};

export function describeCron(draft: CronDraft): string {
  const time = `${two(draft.hour)}:${two(draft.minute)}`;
  switch (draft.mode) {
    case 'minutes':
      return draft.minutesInterval === 1 ? 'Mỗi phút' : `Mỗi ${draft.minutesInterval} phút`;
    case 'hourly':
      return `Mỗi giờ vào phút ${draft.minute}`;
    case 'hours':
      return `Mỗi ${draft.hoursInterval} giờ vào phút ${draft.minute}`;
    case 'daily':
      return `Hằng ngày lúc ${time}`;
    case 'weekly': {
      if (draft.weekdays.length === 0) return 'Hằng tuần (chưa chọn thứ)';
      return `Hằng tuần vào ${[...draft.weekdays]
        .sort((a, b) => a - b)
        .map((day) => weekdayLabels[day] ?? '')
        .join(', ')} lúc ${time}`;
    }
    case 'monthly':
      return `Hằng tháng vào ngày ${draft.dayOfMonth} lúc ${time}`;
    case 'advanced':
      return 'Cron tùy chỉnh';
  }
}
