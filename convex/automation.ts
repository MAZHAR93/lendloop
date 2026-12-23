import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { automationStatusValidator } from "./schema";
import { requireAdmin } from "./lib/auth";
import {
  diffDaysUtc,
  sanitizeText,
  todayUtcDateString,
} from "./lib/constants";

export const listAutomationEventsForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const events = await ctx.db
      .query("automationEvents")
      .withIndex("by_createdAt")
      .order("desc")
      .take(50);

    return events.map((ev) => ({
      _id: ev._id,
      idempotencyKey: ev.idempotencyKey,
      source: ev.source,
      eventType: ev.eventType,
      status: ev.status,
      summary: ev.summary,
      attempts: ev.attempts,
      lastError: ev.lastError ?? null,
      createdAt: ev.createdAt,
      updatedAt: ev.updatedAt,
    }));
  },
});

export const updateDeliveryStatusInternal = internalMutation({
  args: {
    automationEventDocId: v.id("automationEvents"),
    requestId: v.optional(v.id("borrowRequests")),
    loanId: v.optional(v.id("loans")),
    status: automationStatusValidator,
    attempts: v.number(),
    summary: v.string(),
    lastError: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.patch(args.automationEventDocId, {
      status: args.status,
      attempts: args.attempts,
      summary: sanitizeText(args.summary, 200),
      lastError: args.lastError ? sanitizeText(args.lastError, 240) : undefined,
      updatedAt: now,
    });

    if (args.requestId) {
      const req = await ctx.db.get(args.requestId);
      if (req) {
        await ctx.db.patch(args.requestId, {
          lastAutomationSummary: sanitizeText(args.summary, 160),
          lastAutomationAt: now,
          updatedAt: now,
        });
      }
    }

    if (args.loanId) {
      const loan = await ctx.db.get(args.loanId);
      if (loan) {
        await ctx.db.patch(args.loanId, {
          lastAutomationSummary: sanitizeText(args.summary, 160),
          lastAutomationAt: now,
          updatedAt: now,
        });
      }
    }
  },
});

/**
 * Returns currently overdue active loans with ONLY the minimal fields required
 * for n8n to send borrower reminders (no lender email, no Clerk IDs, no notes).
 */
export const getOverdueLoansInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    const today = todayUtcDateString();
    const activeLoans = await ctx.db
      .query("loans")
      .withIndex("by_status_endDate", (q) =>
        q.eq("status", "active").lt("endDate", today)
      )
      .collect();

    const rows = await Promise.all(
      activeLoans.map(async (loan) => {
        const [tool, borrower] = await Promise.all([
          ctx.db.get(loan.toolId),
          ctx.db.get(loan.borrowerId),
        ]);

        return {
          loanId: loan._id,
          toolName: tool?.name ?? "Borrowed tool",
          category: tool?.category ?? "other",
          startDate: loan.startDate,
          endDate: loan.endDate,
          daysOverdue: Math.max(1, diffDaysUtc(loan.endDate, today)),
          borrowerName: borrower?.name ?? "Neighbor",
          borrowerEmail: borrower?.email ?? "",
          lastReminderSentAt: loan.lastReminderSentAt ?? null,
          reminderCount: loan.reminderCount,
          asOfDate: today,
        };
      })
    );

    return {
      asOfDate: today,
      loans: rows,
    };
  },
});

/**
 * Idempotent write-back from the n8n Overdue Reminders workflow.
 * Repeating the same idempotencyKey returns duplicate: true with no side effects.
 */
export const recordReminderInternal = internalMutation({
  args: {
    loanId: v.string(),
    idempotencyKey: v.string(),
    channel: v.string(),
    sentAt: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const key = sanitizeText(args.idempotencyKey, 160);
    if (!key) {
      throw new ConvexError({
        code: "VALIDATION_ERROR",
        message: "idempotencyKey is required.",
      });
    }

    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", key))
      .unique();

    if (existing) {
      return {
        ok: true,
        duplicate: true,
        eventId: existing._id,
      };
    }

    const normalizedLoanId = ctx.db.normalizeId("loans", args.loanId);
    if (!normalizedLoanId) {
      throw new ConvexError({
        code: "VALIDATION_ERROR",
        message: "Invalid loanId.",
      });
    }

    const loan = await ctx.db.get(normalizedLoanId);
    if (!loan) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Loan not found.",
      });
    }

    const parsedSentAt = args.sentAt ? Date.parse(args.sentAt) : NaN;
    const timestamp = Number.isNaN(parsedSentAt) ? Date.now() : parsedSentAt;
    const channelLabel = sanitizeText(args.channel || "mock-log", 40);
    const summary = `Reminder sent via ${channelLabel}`;

    const eventId = await ctx.db.insert("automationEvents", {
      idempotencyKey: key,
      source: "n8n",
      eventType: "overdue_reminder",
      status: "recorded",
      requestId: loan.requestId,
      loanId: loan._id,
      summary,
      attempts: 1,
      createdAt: timestamp,
      updatedAt: timestamp,
    });

    await ctx.db.patch(loan._id, {
      lastReminderSentAt: timestamp,
      reminderCount: loan.reminderCount + 1,
      lastAutomationSummary: summary,
      lastAutomationAt: timestamp,
      updatedAt: Date.now(),
    });

    return {
      ok: true,
      duplicate: false,
      eventId,
      reminderCount: loan.reminderCount + 1,
    };
  },
});

/**
 * Idempotent confirmation write-back from the n8n Request Notification workflow.
 */
export const recordAutomationCallbackInternal = internalMutation({
  args: {
    idempotencyKey: v.string(),
    eventType: v.string(),
    requestId: v.optional(v.string()),
    loanId: v.optional(v.string()),
    channel: v.string(),
    status: v.string(),
  },
  handler: async (ctx, args) => {
    const key = sanitizeText(args.idempotencyKey, 180);
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", key))
      .unique();

    if (existing) {
      return { ok: true, duplicate: true, eventId: existing._id };
    }

    const normalizedRequestId = args.requestId
      ? ctx.db.normalizeId("borrowRequests", args.requestId)
      : null;
    const normalizedLoanId = args.loanId
      ? ctx.db.normalizeId("loans", args.loanId)
      : null;

    const now = Date.now();
    const channelLabel = sanitizeText(args.channel || "mock-log", 40);
    const eventLabel = sanitizeText(args.eventType || "notification", 60);
    const summary = `Notification sent via ${channelLabel} (${eventLabel})`;

    const eventId = await ctx.db.insert("automationEvents", {
      idempotencyKey: key,
      source: "n8n",
      eventType: "notification_sent",
      status: args.status === "failed" ? "failed" : "recorded",
      requestId: normalizedRequestId ?? undefined,
      loanId: normalizedLoanId ?? undefined,
      summary,
      attempts: 1,
      createdAt: now,
      updatedAt: now,
    });

    if (normalizedRequestId) {
      const req = await ctx.db.get(normalizedRequestId);
      if (req) {
        await ctx.db.patch(normalizedRequestId, {
          lastAutomationSummary: summary,
          lastAutomationAt: now,
          updatedAt: now,
        });
      }
    }

    if (normalizedLoanId) {
      const loan = await ctx.db.get(normalizedLoanId);
      if (loan) {
        await ctx.db.patch(normalizedLoanId, {
          lastAutomationSummary: summary,
          lastAutomationAt: now,
          updatedAt: now,
        });
      }
    }

    return { ok: true, duplicate: false, eventId };
  },
});

/**
 * Idempotent failure record written by the n8n Error Workflow so failed runs
 * are surfaced visibly inside the Admin Panel instead of failing silently.
 */
export const recordWorkflowErrorInternal = internalMutation({
  args: {
    idempotencyKey: v.string(),
    workflowName: v.string(),
    failedNode: v.optional(v.string()),
    errorMessage: v.string(),
  },
  handler: async (ctx, args) => {
    const key = sanitizeText(args.idempotencyKey, 180);
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", key))
      .unique();

    if (existing) {
      return { ok: true, duplicate: true, eventId: existing._id };
    }

    const now = Date.now();
    const workflow = sanitizeText(args.workflowName || "unknown-workflow", 80);
    const node = args.failedNode ? sanitizeText(args.failedNode, 80) : "unknown";
    const err = sanitizeText(args.errorMessage || "Execution failed", 240);

    const eventId = await ctx.db.insert("automationEvents", {
      idempotencyKey: key,
      source: "n8n",
      eventType: "workflow_error",
      status: "failed",
      summary: `n8n error in ${workflow} (${node})`,
      attempts: 1,
      lastError: err,
      createdAt: now,
      updatedAt: now,
    });

    return { ok: true, duplicate: false, eventId };
  },
});
