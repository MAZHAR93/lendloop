import { ConvexError } from "convex/values";

export const CATEGORY_OPTIONS = [
  { value: "power-tools", label: "Power Tools" },
  { value: "garden", label: "Garden" },
  { value: "kitchen", label: "Kitchen" },
  { value: "camping", label: "Camping" },
  { value: "electronics", label: "Electronics" },
  { value: "sports", label: "Sports" },
  { value: "other", label: "Other" },
] as const;

export type ToolCategory = (typeof CATEGORY_OPTIONS)[number]["value"];

export const CONDITION_OPTIONS = [
  { value: "like-new", label: "Like New" },
  { value: "good", label: "Good" },
  { value: "fair", label: "Fair" },
] as const;

export type ToolCondition = (typeof CONDITION_OPTIONS)[number]["value"];

export function getCategoryLabel(category: string): string {
  return (
    CATEGORY_OPTIONS.find((item) => item.value === category)?.label ?? category
  );
}

export function getConditionLabel(condition: string): string {
  return (
    CONDITION_OPTIONS.find((item) => item.value === condition)?.label ??
    condition
  );
}

export function formatRelativeTime(timestampMs: number | null): string {
  if (!timestampMs) return "";
  const diffSec = Math.round((Date.now() - timestampMs) / 1000);
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "1 day ago";
  return `${diffDays} days ago`;
}

export function todayLocalDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    const data = error.data as { message?: string } | string | undefined;
    if (typeof data === "string") return data;
    if (data && typeof data.message === "string") return data.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Something went wrong. Please try again.";
}
