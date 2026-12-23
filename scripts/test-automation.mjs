#!/usr/bin/env node
/**
 * End-to-end HMAC security & idempotency test script for LendLoop <-> n8n.
 *
 * Usage (PowerShell):
 *   $env:CONVEX_SITE_URL="https://different-kiwi-249.convex.site"
 *   $env:WEBHOOK_HMAC_SECRET="<your-shared-secret>"
 *   node scripts/test-automation.mjs
 *
 * Optional flags:
 *   --loan-id <convexLoanId>   Also tests idempotent reminder write-back twice
 *   --n8n-url <webhookUrl>     Also tests valid vs invalid HMAC on your n8n webhook
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

const args = process.argv.slice(2);
function getFlag(name) {
  const idx = args.indexOf(name);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const convexSiteUrl = (process.env.CONVEX_SITE_URL ?? "").replace(/\/$/, "");
const secret = (process.env.WEBHOOK_HMAC_SECRET ?? "").trim();
const loanId = getFlag("--loan-id");
const n8nUrl = getFlag("--n8n-url");

if (!convexSiteUrl || !secret) {
  console.error(
    "Missing CONVEX_SITE_URL or WEBHOOK_HMAC_SECRET env vars.\n" +
      "Example:\n" +
      '  $env:CONVEX_SITE_URL="https://your-deployment.convex.site"\n' +
      '  $env:WEBHOOK_HMAC_SECRET="your-secret"\n' +
      "  node scripts/test-automation.mjs"
  );
  process.exit(1);
}

function sign(rawBody) {
  return `sha256=${createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")}`;
}

async function post(url, rawBody, headers = {}) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: rawBody,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

async function main() {
  console.log("Testing Convex HTTP endpoints at:", convexSiteUrl);

  // 1. Valid signed overdue-loans fetch
  {
    const raw = JSON.stringify({
      action: "list_overdue",
      issuedAt: new Date().toISOString(),
    });
    const r = await post(`${convexSiteUrl}/api/n8n/overdue-loans`, raw, {
      "X-LendLoop-Signature": sign(raw),
    });
    assert.equal(r.status, 200, `Expected 200, got ${r.status}: ${JSON.stringify(r.json)}`);
    assert.equal(r.json.ok, true);
    assert.ok(Array.isArray(r.json.loans));
    console.log(`[PASS] Valid signed /api/n8n/overdue-loans -> 200 (overdueCount=${r.json.overdueCount})`);
  }

  // 2. Missing signature -> 401
  {
    const raw = JSON.stringify({
      action: "list_overdue",
      issuedAt: new Date().toISOString(),
    });
    const r = await post(`${convexSiteUrl}/api/n8n/overdue-loans`, raw);
    assert.equal(r.status, 401, `Expected 401 for missing signature, got ${r.status}`);
    console.log("[PASS] Missing signature -> 401");
  }

  // 3. Invalid/tampered signature -> 401
  {
    const raw = JSON.stringify({
      action: "list_overdue",
      issuedAt: new Date().toISOString(),
    });
    const r = await post(`${convexSiteUrl}/api/n8n/overdue-loans`, raw, {
      "X-LendLoop-Signature": "sha256=" + "0".repeat(64),
    });
    assert.equal(r.status, 401, `Expected 401 for invalid signature, got ${r.status}`);
    console.log("[PASS] Invalid signature -> 401");
  }

  // 4. Stale timestamp (>5 min) -> 401
  {
    const stale = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const raw = JSON.stringify({
      action: "list_overdue",
      issuedAt: stale,
    });
    const r = await post(`${convexSiteUrl}/api/n8n/overdue-loans`, raw, {
      "X-LendLoop-Signature": sign(raw),
    });
    assert.equal(r.status, 401, `Expected 401 for stale timestamp, got ${r.status}`);
    console.log("[PASS] Stale timestamp replay check -> 401");
  }

  // 5. Optional idempotent reminder write-back test
  if (loanId) {
    const key = `test-idempotency:${loanId}:${new Date().toISOString().slice(0, 10)}`;
    const raw1 = JSON.stringify({
      issuedAt: new Date().toISOString(),
      loanId,
      idempotencyKey: key,
      channel: "mock-test",
    });
    const first = await post(`${convexSiteUrl}/api/n8n/reminders`, raw1, {
      "X-LendLoop-Signature": sign(raw1),
    });
    assert.equal(first.status, 200, `First write-back failed: ${JSON.stringify(first.json)}`);

    const raw2 = JSON.stringify({
      issuedAt: new Date().toISOString(),
      loanId,
      idempotencyKey: key,
      channel: "mock-test",
    });
    const second = await post(`${convexSiteUrl}/api/n8n/reminders`, raw2, {
      "X-LendLoop-Signature": sign(raw2),
    });
    assert.equal(second.status, 200);
    assert.equal(second.json.duplicate, true, "Expected second call with same key to return duplicate: true");
    console.log(`[PASS] Idempotent reminder write-back verified (duplicate=${second.json.duplicate})`);
  }

  // 6. Optional live n8n webhook test
  if (n8nUrl) {
    console.log("\nTesting n8n webhook at:", n8nUrl);
    const badRaw = JSON.stringify({
      eventId: "smoke-bad-sig",
      eventType: "request_created",
      occurredAt: new Date().toISOString(),
      toolName: "Smoke Test Drill",
      category: "power-tools",
      startDate: "2026-12-24",
      endDate: "2026-12-25",
      status: "pending",
      recipient: { role: "owner", name: "Test", email: "test@example.com" },
    });
    const badRes = await post(n8nUrl, badRaw, {
      "X-LendLoop-Signature": "sha256=" + "f".repeat(64),
    });
    assert.equal(badRes.status, 401, `Expected n8n 401 for bad signature, got ${badRes.status}`);
    console.log("[PASS] n8n rejects invalid HMAC signature -> 401");

    const goodRaw = JSON.stringify({
      eventId: `smoke-ok-${Date.now()}`,
      eventType: "request_created",
      occurredAt: new Date().toISOString(),
      toolName: "Smoke Test Drill",
      category: "power-tools",
      startDate: "2026-12-24",
      endDate: "2026-12-25",
      status: "pending",
      recipient: { role: "owner", name: "Test", email: "test@example.com" },
    });
    const goodRes = await post(n8nUrl, goodRaw, {
      "X-LendLoop-Signature": sign(goodRaw),
    });
    assert.equal(goodRes.status, 200, `Expected n8n 200 for valid signature, got ${goodRes.status}: ${JSON.stringify(goodRes.json)}`);
    console.log("[PASS] n8n accepts valid HMAC signature -> 200");
  }

  console.log("\nAll security & automation checks passed.");
}

main().catch((err) => {
  console.error("[FAIL]", err.message);
  process.exit(1);
});
