export const TOOL_CATEGORIES = [
  "power-tools",
  "garden",
  "kitchen",
  "camping",
  "electronics",
  "sports",
  "other",
] as const;

export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

export const TOOL_CONDITIONS = ["like-new", "good", "fair"] as const;
export type ToolCondition = (typeof TOOL_CONDITIONS)[number];

export const MAX_LOAN_DAYS = 90;
export const MAX_WEBHOOK_SKEW_MS = 5 * 60 * 1000;
export const MAX_WEBHOOK_ATTEMPTS = 3;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function todayUtcDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

export function diffDaysUtc(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

export function dateRangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

export function sanitizeText(input: string, maxLength: number): string {
  return input.trim().replace(/\s+/g, " ").slice(0, maxLength);
}
