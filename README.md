# LendLoop

> *Borrow what you need. Lend what you don’t.*

LendLoop is a neighborhood tool-lending board built with **Next.js (App Router)**, **TypeScript**, **Clerk**, **Convex**, and **n8n**. Neighbors can browse available tools publicly (with minimal data exposure), sign in to list tools and borrow from each other, and receive automated notifications and overdue reminders driven by HMAC-signed, idempotent n8n workflows.

---

## Architecture

```mermaid
flowchart LR
  Browser["Next.js App Router\n(Clerk UI)"] -->|Public query:\nname + category only| Convex["Convex Backend\n(Queries, Mutations, RBAC)"]
  Browser -->|Authenticated JWT\n(Clerk -> Convex)| Convex
  Convex -->|Internal Action\nHMAC-SHA256 + timestamp| N8NReq["n8n: Request Notification\n(Webhook -> Verify -> Mock Log)"]
  N8NReq -->|Signed callback\n(idempotencyKey)| ConvexHTTP["Convex HTTP Router\n(/api/n8n/*)"]
  N8NDaily["n8n: Overdue Reminders\n(Daily Schedule / Manual)"] -->|Signed POST\n/api/n8n/overdue-loans| ConvexHTTP
  N8NDaily -->|Signed write-back\n/api/n8n/reminders| ConvexHTTP
  N8NErr["n8n: Error Workflow\n(Error Trigger)"] -->|Sanitized signed alert\n/api/n8n/errors| ConvexHTTP
  ConvexHTTP --> Convex
```

### Key Layers
- **Public view (`/`):** Calls `tools.listPublicAvailableTools`, which returns strictly `{ _id, name, category }` for currently available tools—zero owner IDs, names, emails, descriptions, or internal fields.
- **Authenticated workspace (`/app`):** Tabs for **All Tools** (with category filtering and Trusted Lender badges), **My Listings**, **My Requests**, **Incoming Requests**, and (for admins only) **Admin** (all loans, Trusted Lender toggles, remove any listing, automation delivery/error log).
- **Server-side RBAC (`convex/lib/auth.ts`):** Every query/mutation validates `ctx.auth.getUserIdentity()`, maps `tokenIdentifier` to a Convex `users` row, and enforces ownership or `admin` role inside Convex functions—never only in the UI.
- **Bidirectional HMAC automation (`convex/notifications.ts`, `convex/http.ts`, `n8n/*.json`):**
  - Outbound Convex → n8n webhooks run via a scheduled Node internal action with 3 retry attempts (0s, 5s, 30s backoff), `AbortSignal.timeout(8000)`, HTTPS enforcement, and HMAC-SHA256 signatures.
  - Inbound n8n → Convex HTTP routes verify `X-LendLoop-Signature` in constant time via Web Crypto (`crypto.subtle`) plus a ±5 minute replay window over the signed payload timestamp (`issuedAt`).
  - All write-backs (`reminders`, `automation-event`, `errors`) are **idempotent** via `automationEvents.by_idempotencyKey`.
  - Failed n8n executions route to the **Error Workflow**, which sanitizes messages and writes them back to Convex so failures surface visibly in the Admin panel instead of failing silently.

---

## Tech Stack
- **Frontend:** Next.js (App Router), React, TypeScript, Tailwind CSS
- **Auth:** Clerk (`@clerk/nextjs` + `ConvexProviderWithClerk`)
- **Database & Backend:** Convex (schema, indexes, RBAC functions, scheduled internal actions, HTTP router)
- **Automation:** n8n (exported workflows in `n8n/`, works on both **n8n Cloud** and **Docker self-hosted**)

---

## Environment Variables

### 1. Next.js (`.env.local` — copy from `.env.example`)
| Variable | Where to find it | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk Dashboard → API Keys | Public key for Clerk frontend |
| `CLERK_SECRET_KEY` | Clerk Dashboard → API Keys | Server-only Clerk key (never exposed to browser) |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` | Set to `/sign-in` | Local sign-in route |
| `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | Set to `/sign-up` | Local sign-up route |
| `NEXT_PUBLIC_CONVEX_URL` | Convex Dashboard → Cloud URL | Convex client WebSocket URL |

### 2. Convex Dashboard (`Settings → Environment Variables`)
| Variable | Example / Source | Purpose |
|---|---|---|
| `CLERK_JWT_ISSUER_DOMAIN` | `https://<your-app>.clerk.accounts.dev` | Verifies Clerk JWTs issued for the `convex` template |
| `N8N_WEBHOOK_URL` | `https://<workspace>.app.n8n.cloud/webhook/lendloop-request-event` | Production Webhook URL of the **Request Notification** workflow |
| `WEBHOOK_HMAC_SECRET` | 64-char random hex (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) | Shared secret used in both directions (Convex & n8n **Crypto** credential) |
| `ADMIN_EMAILS` | `admin@example.com` (comma-separated, optional) | Verified emails promoted to `admin` during profile sync |

### 3. n8n Credentials (stored encrypted in n8n, never in workflow JSON)
- Create a **Crypto** credential named **`LendLoop HMAC`** and paste the same `WEBHOOK_HMAC_SECRET` into the **Hmac Secret** field.
- Note: n8n workflow JSONs use `n8n-nodes-base.crypto` v2 (`credentials.crypto`). No `$env` variables or `NODE_FUNCTION_ALLOW_BUILTIN` flags are required, so workflows run cleanly on **n8n Cloud** and self-hosted Docker alike.

---

## Local Setup

### Step 1: Install dependencies
```bash
npm install
```

### Step 2: Configure Clerk & `.env.local`
1. Copy `.env.example` to `.env.local` (or link via Clerk CLI):
   ```bash
   npx -y clerk@latest auth login
   npx -y clerk@latest link --app <your-clerk-app-id>
   npx -y clerk@latest env pull
   ```
2. In Clerk Dashboard, enable the **Convex** JWT template (or Convex integration) and copy its **Issuer URL** into Convex's `CLERK_JWT_ISSUER_DOMAIN` env var.
3. Fill `NEXT_PUBLIC_CONVEX_URL` in `.env.local`.

### Step 3: Push Convex schema & functions
```bash
npx convex dev
```
Keep `npx convex dev` running in one terminal while developing.

### Step 4: Start Next.js
```bash
npm run dev
```
Open `http://localhost:3000`.

### Step 5: Promote an Admin User (optional)
Either set `ADMIN_EMAILS` in Convex Dashboard **before** signing in, or promote an existing user from your terminal:
```bash
npx convex run users:setRoleInternal '{"email":"you@example.com","role":"admin"}'
```

---

## n8n Setup (2 Options)

Exported workflows live in `n8n/`:
1. `n8n/error-workflow.json`
2. `n8n/request-notification.json`
3. `n8n/overdue-reminders.json`

> **Note:** Notifications default to a single isolated **Mock Log** node (`console.log` + structured output), matching the assignment allowance. To deliver real emails or chat messages, replace that one node with Gmail/Resend/Slack/Discord.

### Option A: n8n Cloud (fastest)
1. Create a workspace on https://n8n.io.
2. Go to **Credentials → Create credential → Crypto** (name: `LendLoop HMAC`), paste `WEBHOOK_HMAC_SECRET` into **Hmac Secret**, and save.
3. Import all 3 JSON files via **Workflows → Create workflow → `⋮` → Import from File**.
4. In each workflow:
   - Open the **Config** node and replace `https://YOUR-DEPLOYMENT.convex.site` with your Convex **HTTP Actions URL**.
   - Select your **`LendLoop HMAC`** credential on each **Crypto** node.
5. In **Request Notification** and **Overdue Reminders**, open **Workflow Settings → Error Workflow** and select **`LendLoop - Error Workflow`**. *(n8n assigns new workflow IDs on import, so linking happens once in the UI.)*
6. **Activate / Publish** all 3 workflows.
7. Copy the **Production Webhook URL** from the `Webhook` node in **Request Notification** and set it as `N8N_WEBHOOK_URL` in Convex Dashboard.

### Option B: Self-Hosted n8n via Docker Compose
1. Copy `.env.n8n.example` to `.env.n8n` and set `N8N_ENCRYPTION_KEY` (64-char hex) and `N8N_PUBLIC_WEBHOOK_URL` (use a tunnel like Cloudflare Tunnel or ngrok if connecting to Convex Cloud).
2. Start n8n:
   ```bash
   docker compose up -d
   ```
3. Open `http://localhost:5678`, complete owner account setup, and follow Steps 2–7 from Option A above.

---

## Testing End-to-End & Security Checks

### Automated HMAC, Replay, and Idempotency Script
```powershell
$env:CONVEX_SITE_URL="https://YOUR-DEPLOYMENT.convex.site"
$env:WEBHOOK_HMAC_SECRET="<your-shared-secret>"
node scripts/test-automation.mjs
```
Optional flags:
- `--loan-id <convexLoanId>`: verifies duplicate reminder write-backs return `duplicate: true` without incrementing `reminderCount`.
- `--n8n-url <webhookUrl>`: sends both an invalid signature (expects `401`) and a valid signed payload (expects `200`) to your live n8n workflow.

### Testing Overdue Reminders Immediately
After approving a borrow request in the UI, copy the loan ID from the Convex Dashboard (`loans` table) and run:
```bash
npx convex run loans:backdateLoanForTestingInternal '{"loanId":"<loanId>","endDate":"2026-12-01"}'
```
Then click **Test workflow / Execute** on **`LendLoop - Overdue Reminders`** in n8n. Re-running it the same day will skip creating duplicate reminders thanks to the `overdue:<loanId>:<YYYY-MM-DD>` idempotency key.

---

## Security & Data-Minimization Decisions

1. **Strict public minimization:** The unauthenticated landing page only queries `tools.listPublicAvailableTools`, which projects `{ _id, name, category }`. No owner identity, email, description, condition, or loan metadata leaves the backend.
2. **Backend-enforced RBAC:** Client role claims are never accepted. `syncCurrentUser` defaults every account to `"user"` and only promotes emails listed in Convex's server-side `ADMIN_EMAILS` env var (or via internal CLI mutation `users:setRoleInternal`). Every mutation checks `requireUser`, `requireOwner`, `requireOwnerOrAdmin`, or `requireAdmin`.
3. **Preventing cross-user data leaks:** `listAllTools` never exposes owner emails. Webhook payloads sent to n8n include only the single intended recipient's email/name (never the other neighbor's contact info, never Clerk IDs, never internal notes).
4. **Minimized persistence of PII in logs:** `automationEvents` stores safe human-readable summaries (e.g. `"Reminder sent via mock-log"`) and redacted error messages—never raw email addresses, headers, signatures, or full webhook payloads.
5. **Bidirectional HMAC + replay defense:** Requests in both directions are signed with HMAC-SHA256 over exact raw UTF-8 JSON bytes and verified using constant-time XOR comparison. Timestamps (`occurredAt` / `issuedAt`) are embedded inside the signed JSON body and enforced within a ±5 minute skew window.
6. **Zero secrets in code or workflow JSON:** All keys live in `.env.local`, Convex env vars, `.env.n8n`, or n8n's encrypted **Crypto** credential vault. No secrets are committed or exported in `n8n/*.json`.
7. **Idempotency & visible failure handling:** Deterministic keys (`request_created:<id>`, `callback:<eventId>`, `overdue:<loanId>:<YYYY-MM-DD>`, `workflow_error:<executionId>`) prevent duplicates under retries. Failed outbound webhook calls retry with backoff (up to 3 attempts) and transition visibly to `failed`; n8n errors invoke the Error Workflow and persist sanitized failure records into the Admin panel.
8. **Input validation & state integrity:** Strict Convex `v.*` validators, trimmed/length-capped strings, valid ISO date range checks (no past dates, max 90-day loans), conflict detection against overlapping active loans, and blocking tool deletion while an active loan exists.

---

## What I Would Change to Run This in Production

1. **Real notification provider + bounce handling:** Swap the mock-log nodes for Resend/SES/Postmark (with SPF/DKIM/DMARC), track delivery/bounce webhooks, and add per-user notification preferences and unsubscribe links.
2. **Webhook key rotation & per-integration secrets:** Support dual active signing keys (`WEBHOOK_HMAC_SECRET_CURRENT` + `WEBHOOK_HMAC_SECRET_PREVIOUS`) so secrets can rotate without downtime, and separate outbound vs. inbound signing secrets.
3. **Durable outbox + dead-letter queue:** Move outbound webhook payloads to an internal outbox table with lease-based workers, dead-letter inspection/replay controls in the Admin UI, and external alerting (Sentry/Datadog/PagerDuty) on repeated failures.
4. **Database-level uniqueness for concurrency:** Convex mutations are serializable (preventing check-then-insert races today), and I would add pagination (`paginate`) across tools/requests/loans plus cursor-based batching in `/api/n8n/overdue-loans` for large datasets.
5. **Hardened self-hosted n8n & network isolation:** Run n8n behind TLS (reverse proxy/ingress) with PostgreSQL instead of SQLite, queue mode workers + Redis, SSO/MFA, strict egress firewall rules, and external secret management (AWS Secrets Manager / KMS).
6. **Privacy & compliance controls:** Add explicit consent/audit trails, rate limiting (e.g. `@convex-dev/rate-limiter`), retention/deletion policies for historical loans and `automationEvents`, CSP/HSTS headers in `next.config`, and automated CI checks (ESLint, TypeScript, secret scanning, and Playwright E2E tests).
7. **Domain UX polish:** Add timezone-aware due dates (storing lender neighborhood timezone instead of UTC date strings), photo uploads via Convex file storage with MIME/size validation, dual-confirmation return handoff, and email verification checks before borrowing.
