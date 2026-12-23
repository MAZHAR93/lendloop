"use client";

import { useMutation, useQuery } from "convex/react";
import { ShieldCheck, Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  formatRelativeTime,
  getCategoryLabel,
  getErrorMessage,
} from "@/lib/tool-meta";
import {
  AutomationNote,
  StatusPill,
  TrustedLenderBadge,
} from "./StatusBadges";

export function AdminPanel() {
  const allLoans = useQuery(api.loans.listAllLoansForAdmin);
  const allUsers = useQuery(api.users.listUsersForAdmin);
  const allTools = useQuery(api.tools.listAllTools, {});
  const automationEvents = useQuery(api.automation.listAutomationEventsForAdmin);

  const setTrustedLender = useMutation(api.users.setTrustedLender);
  const deleteTool = useMutation(api.tools.deleteTool);
  const markReturned = useMutation(api.loans.markReturned);

  const [feedback, setFeedback] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  async function runAction(fn: () => Promise<void>, okText: string) {
    setFeedback(null);
    try {
      await fn();
      setFeedback({ kind: "ok", text: okText });
    } catch (err) {
      setFeedback({ kind: "error", text: getErrorMessage(err) });
    }
  }

  return (
    <div className="space-y-8">
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.kind === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* All Loans */}
      <section className="rounded-2xl border border-[#e7e5df] bg-white p-6">
        <h3 className="text-base font-semibold tracking-tight text-[#1c1b18]">
          All Loans
        </h3>
        <p className="mt-0.5 text-xs text-[#5f5d56]">
          Admin-only view enforced by Convex (
          <code className="rounded bg-[#f3f1eb] px-1 py-0.5 text-[11px]">
            requireAdmin
          </code>
          ).
        </p>

        {allLoans === undefined ? (
          <div className="mt-4 h-20 animate-pulse rounded-lg bg-[#f3f1eb]" />
        ) : allLoans.length === 0 ? (
          <p className="mt-4 text-sm text-[#5f5d56]">No loans recorded yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="border-b border-[#e7e5df] text-xs font-medium text-[#5f5d56]">
                  <th className="py-2.5 pr-4">Tool</th>
                  <th className="py-2.5 pr-4">Lender → Borrower</th>
                  <th className="py-2.5 pr-4">Dates</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-4">Reminders</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f3f1eb]">
                {allLoans.map((loan) => (
                  <tr key={loan._id} className="align-top">
                    <td className="py-3 pr-4">
                      <div className="font-medium text-[#1c1b18]">
                        {loan.toolName}
                      </div>
                      <AutomationNote
                        summary={loan.lastAutomationSummary}
                        timestampMs={loan.lastAutomationAt}
                        lastReminderSentAt={loan.lastReminderSentAt}
                      />
                    </td>
                    <td className="py-3 pr-4 text-xs text-[#5f5d56]">
                      {loan.ownerName} → {loan.borrowerName}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-[#5f5d56]">
                      {loan.startDate} to {loan.endDate}
                    </td>
                    <td className="py-3 pr-4">
                      <StatusPill
                        status={loan.isOverdue ? "overdue" : loan.status}
                      />
                    </td>
                    <td className="py-3 pr-4 text-xs text-[#5f5d56]">
                      {loan.reminderCount}
                    </td>
                    <td className="py-3 text-right">
                      {loan.status === "active" && (
                        <button
                          type="button"
                          onClick={() =>
                            runAction(async () => {
                              await markReturned({
                                loanId: loan._id as Id<"loans">,
                              });
                            }, "Loan marked as returned.")
                          }
                          className="cursor-pointer rounded-lg border border-[#e7e5df] px-3 py-1 text-xs font-medium text-[#1c1b18] transition hover:bg-[#f3f1eb]"
                        >
                          Mark returned
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Trusted Lenders */}
      <section className="rounded-2xl border border-[#e7e5df] bg-white p-6">
        <h3 className="text-base font-semibold tracking-tight text-[#1c1b18]">
          Members &amp; Trusted Lenders
        </h3>
        {allUsers === undefined ? (
          <div className="mt-4 h-16 animate-pulse rounded-lg bg-[#f3f1eb]" />
        ) : (
          <div className="mt-4 divide-y divide-[#f3f1eb]">
            {allUsers.map((user) => (
              <div
                key={user._id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-[#1c1b18]">
                    {user.name}
                  </span>
                  <span className="text-xs text-[#5f5d56]">{user.email}</span>
                  {user.role === "admin" && (
                    <span className="rounded-full bg-[#1c1b18] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-white">
                      Admin
                    </span>
                  )}
                  {user.isTrustedLender && <TrustedLenderBadge />}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    runAction(async () => {
                      await setTrustedLender({
                        userId: user._id,
                        isTrustedLender: !user.isTrustedLender,
                      });
                    }, user.isTrustedLender ? "Removed Trusted Lender status." : "Marked as Trusted Lender.")
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#e7e5df] px-3 py-1.5 text-xs font-medium text-[#1c1b18] transition hover:bg-[#f3f1eb]"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-700" />
                  {user.isTrustedLender
                    ? "Remove Trusted"
                    : "Mark Trusted Lender"}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Moderation: Remove any listing */}
      <section className="rounded-2xl border border-[#e7e5df] bg-white p-6">
        <h3 className="text-base font-semibold tracking-tight text-[#1c1b18]">
          All Listings (Moderation)
        </h3>
        {allTools === undefined ? (
          <div className="mt-4 h-16 animate-pulse rounded-lg bg-[#f3f1eb]" />
        ) : allTools.length === 0 ? (
          <p className="mt-4 text-sm text-[#5f5d56]">No listings yet.</p>
        ) : (
          <div className="mt-4 divide-y divide-[#f3f1eb]">
            {allTools.map((tool) => (
              <div
                key={tool._id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <span className="text-sm font-medium text-[#1c1b18]">
                    {tool.name}
                  </span>
                  <span className="ml-2 text-xs text-[#5f5d56]">
                    {getCategoryLabel(tool.category)} · {tool.ownerName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        `Remove "${tool.name}" from LendLoop?`
                      )
                    ) {
                      void runAction(async () => {
                        await deleteTool({ toolId: tool._id });
                      }, `Removed "${tool.name}".`);
                    }
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Automation Activity & Failures */}
      <section className="rounded-2xl border border-[#e7e5df] bg-white p-6">
        <h3 className="text-base font-semibold tracking-tight text-[#1c1b18]">
          Automation &amp; Webhook Log
        </h3>
        <p className="mt-0.5 text-xs text-[#5f5d56]">
          Latest 50 idempotent events, retries, and n8n error reports (emails and
          secrets redacted).
        </p>

        {automationEvents === undefined ? (
          <div className="mt-4 h-20 animate-pulse rounded-lg bg-[#f3f1eb]" />
        ) : automationEvents.length === 0 ? (
          <p className="mt-4 text-sm text-[#5f5d56]">
            No automation events recorded yet.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-[#f3f1eb]">
            {automationEvents.map((ev) => (
              <div
                key={ev._id}
                className="flex flex-wrap items-start justify-between gap-2 py-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill status={ev.status} />
                    <span className="text-xs font-medium uppercase tracking-wide text-[#5f5d56]">
                      {ev.source}
                    </span>
                    <span className="text-sm text-[#1c1b18]">{ev.summary}</span>
                  </div>
                  {ev.lastError && (
                    <p className="mt-1 text-xs text-red-700">{ev.lastError}</p>
                  )}
                  <p className="mt-0.5 font-mono text-[11px] text-[#5f5d56]">
                    key: {ev.idempotencyKey} · attempts: {ev.attempts}
                  </p>
                </div>
                <span className="shrink-0 text-xs text-[#5f5d56]">
                  {formatRelativeTime(ev.updatedAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
