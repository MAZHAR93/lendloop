"use node";

import { createHmac } from "node:crypto";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { MAX_WEBHOOK_ATTEMPTS } from "./lib/constants";

function isAllowedWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "https:") return true;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export const dispatchRequestEvent = internalAction({
  args: {
    automationEventDocId: v.id("automationEvents"),
    requestId: v.id("borrowRequests"),
    loanId: v.optional(v.id("loans")),
    eventId: v.string(),
    eventType: v.string(),
    toolName: v.string(),
    category: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    status: v.string(),
    recipientRole: v.union(v.literal("owner"), v.literal("borrower")),
    recipientName: v.string(),
    recipientEmail: v.string(),
    attempt: v.number(),
  },
  handler: async (ctx, args) => {
    const webhookUrl = process.env.N8N_WEBHOOK_URL?.trim();
    const secret = process.env.WEBHOOK_HMAC_SECRET?.trim();

    if (!webhookUrl || !secret) {
      await ctx.runMutation(internal.automation.updateDeliveryStatusInternal, {
        automationEventDocId: args.automationEventDocId,
        requestId: args.requestId,
        loanId: args.loanId,
        status: "skipped_unconfigured",
        attempts: args.attempt,
        summary: "n8n webhook not configured yet (skipped safely)",
        lastError: "Missing N8N_WEBHOOK_URL or WEBHOOK_HMAC_SECRET",
      });
      return;
    }

    if (!isAllowedWebhookUrl(webhookUrl)) {
      await ctx.runMutation(internal.automation.updateDeliveryStatusInternal, {
        automationEventDocId: args.automationEventDocId,
        requestId: args.requestId,
        loanId: args.loanId,
        status: "failed",
        attempts: args.attempt,
        summary: "Notification webhook blocked (insecure URL)",
        lastError: "N8N_WEBHOOK_URL must use https:// (or http://localhost in dev)",
      });
      return;
    }

    // Minimal payload only — occurredAt is included inside the signed body
    // so n8n can verify both payload integrity and replay freshness.
    const occurredAt = new Date().toISOString();
    const rawBody = JSON.stringify({
      eventId: args.eventId,
      eventType: args.eventType,
      occurredAt,
      requestId: args.requestId,
      loanId: args.loanId ?? null,
      toolName: args.toolName,
      category: args.category,
      startDate: args.startDate,
      endDate: args.endDate,
      status: args.status,
      recipient: {
        role: args.recipientRole,
        name: args.recipientName,
        email: args.recipientEmail,
      },
    });

    const signatureHex = createHmac("sha256", secret)
      .update(rawBody, "utf8")
      .digest("hex");

    let errorMessage: string | null = null;
    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-LendLoop-Event-Id": args.eventId,
          "X-LendLoop-Event-Type": args.eventType,
          "X-LendLoop-Timestamp": occurredAt,
          "X-LendLoop-Signature": `sha256=${signatureHex}`,
        },
        body: rawBody,
        signal: AbortSignal.timeout(8000),
      });

      if (response.ok) {
        await ctx.runMutation(
          internal.automation.updateDeliveryStatusInternal,
          {
            automationEventDocId: args.automationEventDocId,
            requestId: args.requestId,
            loanId: args.loanId,
            status: "delivered",
            attempts: args.attempt,
            summary: `Notification delivered to n8n (${args.eventType})`,
          }
        );
        return;
      }

      errorMessage = `Webhook returned HTTP ${response.status}`;
    } catch (err) {
      errorMessage =
        err instanceof Error ? err.message.slice(0, 180) : "Network error";
    }

    if (args.attempt < MAX_WEBHOOK_ATTEMPTS) {
      const backoffMs = args.attempt === 1 ? 5_000 : 30_000;
      await ctx.runMutation(internal.automation.updateDeliveryStatusInternal, {
        automationEventDocId: args.automationEventDocId,
        requestId: args.requestId,
        loanId: args.loanId,
        status: "retrying",
        attempts: args.attempt,
        summary: `Webhook failed; retry ${args.attempt + 1}/${MAX_WEBHOOK_ATTEMPTS} scheduled`,
        lastError: errorMessage ?? "Delivery failed",
      });
      await ctx.scheduler.runAfter(
        backoffMs,
        internal.notifications.dispatchRequestEvent,
        {
          ...args,
          attempt: args.attempt + 1,
        }
      );
      return;
    }

    await ctx.runMutation(internal.automation.updateDeliveryStatusInternal, {
      automationEventDocId: args.automationEventDocId,
      requestId: args.requestId,
      loanId: args.loanId,
      status: "failed",
      attempts: args.attempt,
      summary: `Notification webhook failed after ${args.attempt} attempts`,
      lastError: errorMessage ?? "Exhausted retry attempts",
    });
  },
});
