import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireOwner, requireUser } from "./lib/auth";
import {
  dateRangesOverlap,
  diffDaysUtc,
  isValidIsoDate,
  MAX_LOAN_DAYS,
  sanitizeText,
  todayUtcDateString,
} from "./lib/constants";

function validateDateRange(startDate: string, endDate: string): void {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: "Dates must be valid YYYY-MM-DD values.",
    });
  }
  const today = todayUtcDateString();
  if (startDate < today) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: "Start date cannot be in the past.",
    });
  }
  if (endDate < startDate) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: "Return date must be on or after the start date.",
    });
  }
  if (diffDaysUtc(startDate, endDate) > MAX_LOAN_DAYS) {
    throw new ConvexError({
      code: "VALIDATION_ERROR",
      message: `Borrow requests cannot exceed ${MAX_LOAN_DAYS} days.`,
    });
  }
}

export const createRequest = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const borrower = await requireUser(ctx);
    validateDateRange(args.startDate, args.endDate);

    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Tool listing not found.",
      });
    }
    if (tool.ownerId === borrower._id) {
      throw new ConvexError({
        code: "VALIDATION_ERROR",
        message: "You cannot borrow your own tool.",
      });
    }

    const existingLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", args.toolId))
      .collect();
    const hasLoanConflict = existingLoans.some(
      (loan) =>
        loan.status === "active" &&
        dateRangesOverlap(
          args.startDate,
          args.endDate,
          loan.startDate,
          loan.endDate
        )
    );
    if (hasLoanConflict) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "This tool is already on loan during those dates.",
      });
    }

    const existingRequests = await ctx.db
      .query("borrowRequests")
      .withIndex("by_tool", (q) => q.eq("toolId", args.toolId))
      .collect();
    const hasDuplicatePending = existingRequests.some(
      (req) =>
        req.borrowerId === borrower._id &&
        req.status === "pending" &&
        dateRangesOverlap(
          args.startDate,
          args.endDate,
          req.startDate,
          req.endDate
        )
    );
    if (hasDuplicatePending) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "You already have a pending request overlapping these dates.",
      });
    }

    const owner = await ctx.db.get(tool.ownerId);
    const now = Date.now();
    const cleanNote = args.note ? sanitizeText(args.note, 240) : undefined;

    const requestId = await ctx.db.insert("borrowRequests", {
      toolId: tool._id,
      ownerId: tool.ownerId,
      borrowerId: borrower._id,
      startDate: args.startDate,
      endDate: args.endDate,
      note: cleanNote || undefined,
      status: "pending",
      lastAutomationSummary: "Notification queued",
      lastAutomationAt: now,
      createdAt: now,
      updatedAt: now,
    });

    const eventId = `request_created:${requestId}`;
    const deliveryEventId = await ctx.db.insert("automationEvents", {
      idempotencyKey: eventId,
      source: "convex",
      eventType: "request_created",
      status: "pending",
      requestId,
      summary: `Request notification queued for lender`,
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    });

    // Data minimization: send ONLY fields needed to notify the lender.
    await ctx.scheduler.runAfter(
      0,
      internal.notifications.dispatchRequestEvent,
      {
        automationEventDocId: deliveryEventId,
        requestId,
        eventId,
        eventType: "request_created",
        toolName: tool.name,
        category: tool.category,
        startDate: args.startDate,
        endDate: args.endDate,
        status: "pending",
        recipientRole: "owner",
        recipientName: owner?.name ?? "Neighbor",
        recipientEmail: owner?.email ?? "",
        attempt: 1,
      }
    );

    return requestId;
  },
});

export const cancelRequest = mutation({
  args: {
    requestId: v.id("borrowRequests"),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const request = await ctx.db.get(args.requestId);
    if (!request) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Borrow request not found.",
      });
    }
    requireOwner(user, request.borrowerId);
    if (request.status !== "pending") {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Only pending requests can be cancelled.",
      });
    }

    await ctx.db.patch(args.requestId, {
      status: "cancelled",
      updatedAt: Date.now(),
    });
    return { requestId: args.requestId, status: "cancelled" as const };
  },
});

export const approveRequest = mutation({
  args: {
    requestId: v.id("borrowRequests"),
  },
  handler: async (ctx, args) => {
    const owner = await requireUser(ctx);
    const request = await ctx.db.get(args.requestId);
    if (!request) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Borrow request not found.",
      });
    }
    requireOwner(owner, request.ownerId);
    if (request.status !== "pending") {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Only pending requests can be approved.",
      });
    }

    const tool = await ctx.db.get(request.toolId);
    if (!tool) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Tool listing no longer exists.",
      });
    }

    const existingLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", request.toolId))
      .collect();
    const hasConflict = existingLoans.some(
      (loan) =>
        loan.status === "active" &&
        dateRangesOverlap(
          request.startDate,
          request.endDate,
          loan.startDate,
          loan.endDate
        )
    );
    if (hasConflict) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Cannot approve: tool already has an active loan for those dates.",
      });
    }

    const borrower = await ctx.db.get(request.borrowerId);
    const now = Date.now();

    await ctx.db.patch(args.requestId, {
      status: "approved",
      decisionAt: now,
      lastAutomationSummary: "Approval notification queued",
      lastAutomationAt: now,
      updatedAt: now,
    });

    const loanId = await ctx.db.insert("loans", {
      requestId: request._id,
      toolId: tool._id,
      ownerId: owner._id,
      borrowerId: request.borrowerId,
      startDate: request.startDate,
      endDate: request.endDate,
      status: "active",
      reminderCount: 0,
      lastAutomationSummary: "Approval notification queued",
      lastAutomationAt: now,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.patch(tool._id, {
      isAvailable: false,
      updatedAt: now,
    });

    const eventId = `request_approved:${request._id}`;
    const deliveryEventId = await ctx.db.insert("automationEvents", {
      idempotencyKey: eventId,
      source: "convex",
      eventType: "request_approved",
      status: "pending",
      requestId: request._id,
      loanId,
      summary: "Approval notification queued for borrower",
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(
      0,
      internal.notifications.dispatchRequestEvent,
      {
        automationEventDocId: deliveryEventId,
        requestId: request._id,
        loanId,
        eventId,
        eventType: "request_approved",
        toolName: tool.name,
        category: tool.category,
        startDate: request.startDate,
        endDate: request.endDate,
        status: "approved",
        recipientRole: "borrower",
        recipientName: borrower?.name ?? "Neighbor",
        recipientEmail: borrower?.email ?? "",
        attempt: 1,
      }
    );

    return { requestId: request._id, loanId };
  },
});

export const declineRequest = mutation({
  args: {
    requestId: v.id("borrowRequests"),
  },
  handler: async (ctx, args) => {
    const owner = await requireUser(ctx);
    const request = await ctx.db.get(args.requestId);
    if (!request) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Borrow request not found.",
      });
    }
    requireOwner(owner, request.ownerId);
    if (request.status !== "pending") {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Only pending requests can be declined.",
      });
    }

    const tool = await ctx.db.get(request.toolId);
    const borrower = await ctx.db.get(request.borrowerId);
    const now = Date.now();

    await ctx.db.patch(args.requestId, {
      status: "declined",
      decisionAt: now,
      lastAutomationSummary: "Decline notification queued",
      lastAutomationAt: now,
      updatedAt: now,
    });

    const eventId = `request_declined:${request._id}`;
    const deliveryEventId = await ctx.db.insert("automationEvents", {
      idempotencyKey: eventId,
      source: "convex",
      eventType: "request_declined",
      status: "pending",
      requestId: request._id,
      summary: "Decline notification queued for borrower",
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(
      0,
      internal.notifications.dispatchRequestEvent,
      {
        automationEventDocId: deliveryEventId,
        requestId: request._id,
        eventId,
        eventType: "request_declined",
        toolName: tool?.name ?? "Tool",
        category: tool?.category ?? "other",
        startDate: request.startDate,
        endDate: request.endDate,
        status: "declined",
        recipientRole: "borrower",
        recipientName: borrower?.name ?? "Neighbor",
        recipientEmail: borrower?.email ?? "",
        attempt: 1,
      }
    );

    return { requestId: request._id, status: "declined" as const };
  },
});

export const listMyRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const requests = await ctx.db
      .query("borrowRequests")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .collect();

    const today = todayUtcDateString();
    const toolMap = new Map<Id<"tools">, string>();
    const ownerMap = new Map<
      Id<"users">,
      { name: string; isTrustedLender: boolean }
    >();

    const results = await Promise.all(
      requests.map(async (req) => {
        if (!toolMap.has(req.toolId)) {
          const tool = await ctx.db.get(req.toolId);
          toolMap.set(req.toolId, tool?.name ?? "Removed tool");
        }
        if (!ownerMap.has(req.ownerId)) {
          const owner = await ctx.db.get(req.ownerId);
          ownerMap.set(req.ownerId, {
            name: owner?.name ?? "Neighbor",
            isTrustedLender: owner?.isTrustedLender ?? false,
          });
        }
        const loan = await ctx.db
          .query("loans")
          .withIndex("by_request", (q) => q.eq("requestId", req._id))
          .unique();

        const activitySummary =
          loan?.lastAutomationSummary ?? req.lastAutomationSummary ?? null;
        const activityAt =
          loan?.lastAutomationAt ?? req.lastAutomationAt ?? null;

        return {
          _id: req._id,
          toolId: req.toolId,
          toolName: toolMap.get(req.toolId) ?? "Removed tool",
          ownerName: ownerMap.get(req.ownerId)?.name ?? "Neighbor",
          ownerIsTrustedLender:
            ownerMap.get(req.ownerId)?.isTrustedLender ?? false,
          startDate: req.startDate,
          endDate: req.endDate,
          note: req.note ?? null,
          status: req.status,
          loan: loan
            ? {
                _id: loan._id,
                status: loan.status,
                returnedAt: loan.returnedAt ?? null,
                isOverdue: loan.status === "active" && loan.endDate < today,
                lastReminderSentAt: loan.lastReminderSentAt ?? null,
                reminderCount: loan.reminderCount,
              }
            : null,
          lastAutomationSummary: activitySummary,
          lastAutomationAt: activityAt,
          createdAt: req.createdAt,
        };
      })
    );

    return results.sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const listIncomingRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const requests = await ctx.db
      .query("borrowRequests")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .collect();

    const today = todayUtcDateString();
    const results = await Promise.all(
      requests.map(async (req) => {
        const tool = await ctx.db.get(req.toolId);
        const borrower = await ctx.db.get(req.borrowerId);
        const loan = await ctx.db
          .query("loans")
          .withIndex("by_request", (q) => q.eq("requestId", req._id))
          .unique();

        const activitySummary =
          loan?.lastAutomationSummary ?? req.lastAutomationSummary ?? null;
        const activityAt =
          loan?.lastAutomationAt ?? req.lastAutomationAt ?? null;

        return {
          _id: req._id,
          toolId: req.toolId,
          toolName: tool?.name ?? "Removed tool",
          borrowerName: borrower?.name ?? "Neighbor",
          startDate: req.startDate,
          endDate: req.endDate,
          note: req.note ?? null,
          status: req.status,
          loan: loan
            ? {
                _id: loan._id,
                status: loan.status,
                returnedAt: loan.returnedAt ?? null,
                isOverdue: loan.status === "active" && loan.endDate < today,
                lastReminderSentAt: loan.lastReminderSentAt ?? null,
                reminderCount: loan.reminderCount,
              }
            : null,
          lastAutomationSummary: activitySummary,
          lastAutomationAt: activityAt,
          createdAt: req.createdAt,
        };
      })
    );

    return results.sort((a, b) => b.createdAt - a.createdAt);
  },
});
