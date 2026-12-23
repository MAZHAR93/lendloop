import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { isFreshTimestamp, verifyWebhookSignature } from "./lib/hmac";

const http = httpRouter();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function readAndVerifySignedJson(
  request: Request
): Promise<
  | { ok: true; payload: Record<string, unknown> }
  | { ok: false; response: Response }
> {
  const secret = process.env.WEBHOOK_HMAC_SECRET?.trim();
  if (!secret) {
    return {
      ok: false,
      response: jsonResponse(
        { ok: false, error: "Webhook secret is not configured on Convex." },
        503
      ),
    };
  }

  const rawBody = await request.text();
  if (rawBody.length > 64_000) {
    return {
      ok: false,
      response: jsonResponse({ ok: false, error: "Payload too large." }, 413),
    };
  }

  const signatureHeader = request.headers.get("X-LendLoop-Signature");
  const isValid = await verifyWebhookSignature({
    secret,
    rawBody,
    signatureHeader,
  });
  if (!isValid) {
    return {
      ok: false,
      response: jsonResponse({ ok: false, error: "Invalid signature." }, 401),
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return {
      ok: false,
      response: jsonResponse({ ok: false, error: "Invalid JSON body." }, 400),
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      response: jsonResponse(
        { ok: false, error: "JSON body must be an object." },
        400
      ),
    };
  }

  const payload = parsed as Record<string, unknown>;
  if (!isFreshTimestamp(payload.issuedAt)) {
    return {
      ok: false,
      response: jsonResponse(
        { ok: false, error: "Missing or expired issuedAt timestamp." },
        401
      ),
    };
  }

  return { ok: true, payload };
}

/**
 * Signed POST endpoint called daily by n8n Overdue Reminders workflow.
 * Returns only the minimal fields needed to send borrower reminders.
 */
http.route({
  path: "/api/n8n/overdue-loans",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const verified = await readAndVerifySignedJson(request);
    if (!verified.ok) return verified.response;

    const result = await ctx.runQuery(
      internal.automation.getOverdueLoansInternal,
      {}
    );

    return jsonResponse({
      ok: true,
      asOfDate: result.asOfDate,
      overdueCount: result.loans.length,
      loans: result.loans,
    });
  }),
});

/**
 * Idempotent reminder write-back called by n8n after sending an overdue reminder.
 */
http.route({
  path: "/api/n8n/reminders",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const verified = await readAndVerifySignedJson(request);
    if (!verified.ok) return verified.response;

    const { loanId, idempotencyKey, channel, sentAt } = verified.payload;
    if (typeof loanId !== "string" || typeof idempotencyKey !== "string") {
      return jsonResponse(
        { ok: false, error: "loanId and idempotencyKey are required strings." },
        400
      );
    }

    try {
      const result = await ctx.runMutation(
        internal.automation.recordReminderInternal,
        {
          loanId,
          idempotencyKey,
          channel: typeof channel === "string" ? channel : "mock-log",
          sentAt: typeof sentAt === "string" ? sentAt : undefined,
        }
      );
      return jsonResponse(result, 200);
    } catch {
      return jsonResponse(
        { ok: false, error: "Could not record reminder for this loan." },
        400
      );
    }
  }),
});

/**
 * Idempotent confirmation write-back called by n8n Request Notification workflow.
 */
http.route({
  path: "/api/n8n/automation-event",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const verified = await readAndVerifySignedJson(request);
    if (!verified.ok) return verified.response;

    const { idempotencyKey, eventType, requestId, loanId, channel, status } =
      verified.payload;

    if (typeof idempotencyKey !== "string" || typeof eventType !== "string") {
      return jsonResponse(
        {
          ok: false,
          error: "idempotencyKey and eventType are required strings.",
        },
        400
      );
    }

    const result = await ctx.runMutation(
      internal.automation.recordAutomationCallbackInternal,
      {
        idempotencyKey,
        eventType,
        requestId: typeof requestId === "string" ? requestId : undefined,
        loanId: typeof loanId === "string" ? loanId : undefined,
        channel: typeof channel === "string" ? channel : "mock-log",
        status: typeof status === "string" ? status : "sent",
      }
    );

    return jsonResponse(result, 200);
  }),
});

/**
 * Signed error sink called by the n8n Error Workflow so failures never fail silently.
 */
http.route({
  path: "/api/n8n/errors",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const verified = await readAndVerifySignedJson(request);
    if (!verified.ok) return verified.response;

    const { idempotencyKey, workflowName, failedNode, errorMessage } =
      verified.payload;

    if (typeof idempotencyKey !== "string" || typeof workflowName !== "string") {
      return jsonResponse(
        {
          ok: false,
          error: "idempotencyKey and workflowName are required strings.",
        },
        400
      );
    }

    const result = await ctx.runMutation(
      internal.automation.recordWorkflowErrorInternal,
      {
        idempotencyKey,
        workflowName,
        failedNode: typeof failedNode === "string" ? failedNode : undefined,
        errorMessage:
          typeof errorMessage === "string"
            ? errorMessage
            : "Workflow execution failed",
      }
    );

    return jsonResponse(result, 200);
  }),
});

export default http;
