"use client";

import { BellRing, ShieldCheck } from "lucide-react";
import { formatRelativeTime } from "@/lib/tool-meta";

export function TrustedLenderBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
      Trusted Lender
    </span>
  );
}

export function AvailabilityBadge({
  isAvailable,
  returnDate,
}: {
  isAvailable: boolean;
  returnDate?: string | null;
}) {
  if (isAvailable) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ecf4ef] px-2.5 py-0.5 text-xs font-medium text-[#1f513b]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#1f513b]" />
        Available
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">
      <span className="h-1.5 w-1.5 rounded-full bg-stone-400" />
      {returnDate ? `On loan until ${returnDate}` : "On loan"}
    </span>
  );
}

export function StatusPill({ status }: { status: string }) {
  const styles: Record<string, string> = {
    pending: "border-slate-200 bg-slate-50 text-slate-700",
    approved: "border-emerald-200 bg-emerald-50 text-emerald-800",
    declined: "border-stone-200 bg-stone-100 text-stone-600",
    cancelled: "border-stone-200 bg-stone-50 text-stone-500",
    active: "border-sky-200 bg-sky-50 text-sky-800",
    returned: "border-emerald-200 bg-emerald-50 text-emerald-800",
    overdue: "border-red-200 bg-red-50 text-red-800",
    delivered: "border-emerald-200 bg-emerald-50 text-emerald-800",
    recorded: "border-emerald-200 bg-emerald-50 text-emerald-800",
    retrying: "border-amber-200 bg-amber-50 text-amber-800",
    skipped_unconfigured: "border-stone-200 bg-stone-100 text-stone-600",
    failed: "border-red-200 bg-red-50 text-red-800",
  };
  const label = status.replace(/_/g, " ");
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize ${
        styles[status] ?? "border-stone-200 bg-stone-50 text-stone-700"
      }`}
    >
      {label}
    </span>
  );
}

export function AutomationNote({
  summary,
  timestampMs,
  lastReminderSentAt,
}: {
  summary: string | null;
  timestampMs: number | null;
  lastReminderSentAt?: number | null;
}) {
  if (!summary && !lastReminderSentAt) return null;
  const label = lastReminderSentAt
    ? `Reminder sent ${formatRelativeTime(lastReminderSentAt)}`
    : `${summary}${timestampMs ? ` · ${formatRelativeTime(timestampMs)}` : ""}`;

  return (
    <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#5f5d56]">
      <BellRing className="h-3.5 w-3.5 shrink-0 text-[#1f513b]" aria-hidden="true" />
      <span>{label}</span>
    </p>
  );
}
