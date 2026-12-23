import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import {
  requireAdmin,
  requireOwnerOrAdmin,
  requireUser,
} from "./lib/auth";
import { todayUtcDateString } from "./lib/constants";

export const markReturned = mutation({
  args: {
    loanId: v.id("loans"),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Loan record not found.",
      });
    }
    requireOwnerOrAdmin(user, loan.ownerId);

    if (loan.status !== "active") {
      throw new ConvexError({
        code: "CONFLICT",
        message: "This loan has already been marked as returned.",
      });
    }

    const now = Date.now();
    await ctx.db.patch(args.loanId, {
      status: "returned",
      returnedAt: now,
      lastAutomationSummary: "Return notification queued",
      lastAutomationAt: now,
      updatedAt: now,
    });

    await ctx.db.patch(loan.requestId, {
      lastAutomationSummary: "Return notification queued",
      lastAutomationAt: now,
      updatedAt: now,
    });

    const otherLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", loan.toolId))
      .collect();
    const stillActive = otherLoans.some(
      (l) => l._id !== args.loanId && l.status === "active"
    );

    const tool = await ctx.db.get(loan.toolId);
    if (tool && !stillActive) {
      await ctx.db.patch(tool._id, {
        isAvailable: true,
        updatedAt: now,
      });
    }

    const borrower = await ctx.db.get(loan.borrowerId);
    const eventId = `loan_returned:${loan._id}`;
    const deliveryEventId = await ctx.db.insert("automationEvents", {
      idempotencyKey: eventId,
      source: "convex",
      eventType: "loan_returned",
      status: "pending",
      requestId: loan.requestId,
      loanId: loan._id,
      summary: "Return confirmation queued for borrower",
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(
      0,
      internal.notifications.dispatchRequestEvent,
      {
        automationEventDocId: deliveryEventId,
        requestId: loan.requestId,
        loanId: loan._id,
        eventId,
        eventType: "loan_returned",
        toolName: tool?.name ?? "Tool",
        category: tool?.category ?? "other",
        startDate: loan.startDate,
        endDate: loan.endDate,
        status: "returned",
        recipientRole: "borrower",
        recipientName: borrower?.name ?? "Neighbor",
        recipientEmail: borrower?.email ?? "",
        attempt: 1,
      }
    );

    return { loanId: args.loanId, status: "returned" as const };
  },
});

export const listAllLoansForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").collect();
    const today = todayUtcDateString();

    const rows = await Promise.all(
      loans.map(async (loan) => {
        const [tool, owner, borrower] = await Promise.all([
          ctx.db.get(loan.toolId),
          ctx.db.get(loan.ownerId),
          ctx.db.get(loan.borrowerId),
        ]);

        return {
          _id: loan._id,
          toolName: tool?.name ?? "Removed tool",
          category: tool?.category ?? "other",
          ownerName: owner?.name ?? "Neighbor",
          borrowerName: borrower?.name ?? "Neighbor",
          startDate: loan.startDate,
          endDate: loan.endDate,
          status: loan.status,
          isOverdue: loan.status === "active" && loan.endDate < today,
          returnedAt: loan.returnedAt ?? null,
          lastReminderSentAt: loan.lastReminderSentAt ?? null,
          reminderCount: loan.reminderCount,
          lastAutomationSummary: loan.lastAutomationSummary ?? null,
          lastAutomationAt: loan.lastAutomationAt ?? null,
          createdAt: loan.createdAt,
        };
      })
    );

    return rows.sort((a, b) => b.createdAt - a.createdAt);
  },
});

/**
 * Internal-only evaluation helper to make testing the daily Overdue Reminders workflow easy:
 * npx convex run loans:backdateLoanForTestingInternal '{"loanId":"...","endDate":"2026-12-20"}'
 */
export const backdateLoanForTestingInternal = internalMutation({
  args: {
    loanId: v.id("loans"),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Loan not found.",
      });
    }
    await ctx.db.patch(args.loanId, {
      endDate: args.endDate,
      updatedAt: Date.now(),
    });
    return { loanId: args.loanId, endDate: args.endDate };
  },
});
