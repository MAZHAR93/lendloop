# LendLoop

> *Borrow what you need. Lend what you don’t.*

LendLoop is a neighborhood tool-lending board built with **Next.js (App Router)**, **TypeScript**, **Clerk**, **Convex**, and **n8n**. Neighbors can browse available tools publicly (with strict data minimization), sign in to list tools and borrow from each other, and receive automated notifications and overdue reminders driven by bidirectional HMAC-signed, idempotent n8n workflows.

---

## Contents

- [Requirements Coverage](#requirements-coverage)
- [Architecture & Data Flow](#architecture--data-flow)
- [Repository Structure](#repository-structure)
- [Tech Stack](#tech-stack)
- [Application Flows (Public, User, Admin)](#application-flows)
- [Data Model](#data-model)
- [Role-Based Access Control (RBAC) Matrix](#role-based-access-control-rbac-matrix)
- [n8n Integration & Webhook Contracts](#n8n-integration--webhook-contracts)
- [Environment Variables](#environment-variables)
- [Local Setup](#local-setup)
- [n8n Setup (n8n Cloud or Docker)](#n8n-setup)
- [Manual Testing Guide (Both Roles)](#manual-testing-guide-both-roles)
- [Automated Security & Idempotency Tests](#automated-security--idempotency-tests)
- [Security & Data-Minimization Decisions](#security--data-minimization-decisions)
- [What I Would Change for Production](#what-i-would-change-for-production)
- [Troubleshooting](#troubleshooting)

---

## Requirements Coverage

| Requirement | Implementation |
|---|---|
| Public page with name, tagline, read-only available tools (**name + category only**), Clerk CTA | `src/app/page.tsx`, `src/components/PublicToolBoard.tsx`, `convex/tools.ts` (`listPublicAvailableTools`) |
| Authenticated tool listing (name, category, condition, short description) | `src/components/ToolFormModal.tsx`, `convex/tools.ts` (`createTool`, `updateTool`, `deleteTool`) |
| Borrow request for date range, approve/decline, mark returned | `src/components/BorrowRequestModal.tsx`, `convex/requests.ts`, `convex/loans.ts` |
| All tools (availability + category filter), My listings, My requests, Incoming requests | `src/components/LendLoopWorkspace.tsx` |
| Two roles (`admin`, `user`) enforced inside Convex functions | `convex/lib/auth.ts`, `convex/users.ts`, `convex/tools.ts`, `convex/requests.ts`, `convex/loans.ts`, `convex/automation.ts` |
| Admin capabilities (remove any listing, view all loans, mark **Trusted Lender**) | `src/components/AdminPanel.tsx`, `convex/loans.ts`, `convex/users.ts`, `convex/tools.ts` |
| n8n Workflow 1: Request notification (signed webhook + minimal fields) | `convex/notifications.ts`, `n8n/request-notification.json` |
| n8n Workflow 2: Daily overdue reminders (fetch from Convex HTTP + write-back) | `convex/http.ts`, `convex/automation.ts`, `n8n/overdue-reminders.json` |
| Bidirectional HMAC signing, encrypted secrets, idempotency, retries, error workflow | `convex/lib/hmac.ts`, `n8n/error-workflow.json`, `automationEvents` table |
| **(Bonus)** Recent automation activity on each request/loan | `src/components/StatusBadges.tsx` (`AutomationNote`) |
| Local Docker setup + workflow JSON exports + test script + production note | `docker-compose.yml`, `.env.n8n.example`, `n8n/*.json`, `scripts/test-automation.mjs`, this README |

---

## Architecture & Data Flow

```mermaid
flowchart LR
  Browser["Next.js 16 App Router\n(Clerk UI + ConvexReactClient)"] -->|"Public query:\nname + category only"| Convex["Convex Backend\n(Queries, Mutations, RBAC)"]
  Browser -->|"Authenticated JWT\n(Clerk convex template)"| Convex
  Convex -->|"Scheduled Node Action\nHMAC-SHA256 + occurredAt"| N8NReq["n8n: Request Notification\n(Verify -> Mock Log -> Callback)"]
  N8NReq -->|"Signed POST\n/api/n8n/automation-event"| ConvexHTTP["Convex HTTP Router\n(/api/n8n/*)"]
  N8NDaily["n8n: Overdue Reminders\n(Daily 09:00 / Manual)"] -->|"Signed POST\n/api/n8n/overdue-loans"| ConvexHTTP
  N8NDaily -->|"Signed POST\n/api/n8n/reminders"| ConvexHTTP
  N8NErr["n8n: Error Workflow\n(Error Trigger)"] -->|"Sanitized signed POST\n/api/n8n/errors"| ConvexHTTP
  ConvexHTTP --> Convex
```

### How the Pieces Connect
1. **Next.js ↔ Clerk (`src/proxy.ts`, `src/app/app/page.tsx`, `src/components/ConvexClientProvider.tsx`):**
   - `src/proxy.ts` runs passive `clerkMiddleware()` (avoiding deprecated route-matcher middleware protection).
   - `src/app/app/page.tsx` enforces route protection at the resource level using an async Server Component (`WorkspaceAuthGate`) inside `<Suspense>` (required by Next.js 16 Cache Components).
   - `ConvexClientProvider.tsx` initializes `ConvexReactClient` as a module-scope singleton so SSR prerendering never triggers `Math.random()` inside render (from Convex's internal logger), then bridges Clerk auth to Convex via `ConvexProviderWithClerk`.
2. **Clerk ↔ Convex (`convex/auth.config.ts`, `convex/users.ts`):**
   - Clerk issues short-lived JWTs using the **`convex`** JWT template.
   - Convex verifies issuer and audience (`CLERK_JWT_ISSUER_DOMAIN` + `applicationID: "convex"`).
   - On entering `/app`, `LendLoopWorkspace` runs `users.syncCurrentUser`, which creates/updates the user profile from the verified JWT identity. Roles are never accepted from the client.
3. **Convex ↔ n8n (`convex/notifications.ts`, `convex/http.ts`, `convex/automation.ts`, `n8n/*.json`):**
   - Mutations cannot perform HTTP calls directly, so request/loan mutations write DB state plus an `automationEvents` record and schedule `internal.notifications.dispatchRequestEvent` (Node runtime).
   - Outbound webhooks sign the exact raw JSON body with HMAC-SHA256 (`node:crypto`) and retry up to **3 attempts** (0s, 5s, 30s backoff) with an 8s timeout.
   - Inbound n8n HTTP routes verify `X-LendLoop-Signature` in constant time via Web Crypto (`crypto.subtle`) and enforce a **±5 minute replay window** on the signed `issuedAt` timestamp inside the JSON body.
   - All n8n write-backs are **idempotent** on `automationEvents.by_idempotencyKey`.
   - Failed n8n runs trigger `LendLoop - Error Workflow`, which strips accidental tokens/signatures and writes a sanitized failure record back to Convex so errors appear visibly in **Admin → Automation & Webhook Log**.

---

## Repository Structure

```text
lendloop/
├── convex/
│   ├── _generated/                # Generated by `npx convex dev` (committed for clean typechecking)
│   ├── lib/
│   │   ├── auth.ts                # requireUser, requireAdmin, requireOwner, requireOwnerOrAdmin
│   │   ├── constants.ts           # Categories, conditions, ISO date validation, overlap checks
│   │   └── hmac.ts                # Web Crypto HMAC-SHA256, constant-time compare, replay check
│   ├── auth.config.ts             # Clerk JWT issuer configuration
│   ├── automation.ts              # Overdue query + idempotent write-backs + admin event log
│   ├── http.ts                    # Signed HTTP endpoints (/api/n8n/*)
│   ├── loans.ts                   # markReturned, admin all-loans query, internal backdate helper
│   ├── notifications.ts           # Outbound Node internal action (HMAC signing + retry backoff)
│   ├── requests.ts                # Borrow request lifecycle (create, cancel, approve, decline)
│   ├── schema.ts                  # Database tables, validators, and indexes
│   ├── tools.ts                   # Public minimal query + authenticated CRUD & availability
│   └── users.ts                   # syncCurrentUser, getMe, admin user list, Trusted Lender, role CLI
├── n8n/
│   ├── error-workflow.json        # Error Trigger -> sanitize -> HMAC sign -> /api/n8n/errors
│   ├── overdue-reminders.json     # Daily schedule / manual -> fetch overdue -> mock log -> write-back
│   └── request-notification.json  # Webhook -> verify HMAC & freshness -> mock log -> callback
├── scripts/
│   └── test-automation.mjs        # Automated HMAC, replay, invalid-sig (401), idempotency checks
├── src/
│   ├── app/
│   │   ├── app/page.tsx           # Protected workspace with Suspense + auth() redirect guard
│   │   ├── sign-in/[[...sign-in]]/page.tsx
│   │   ├── sign-up/[[...sign-up]]/page.tsx
│   │   ├── globals.css            # Warm editorial Tailwind v4 theme tokens
│   │   ├── icon.svg               # App icon
│   │   ├── layout.tsx             # RootLayout with ConvexClientProvider inside <body>
│   │   └── page.tsx               # Public LendLoop landing page
│   ├── components/
│   │   ├── AdminPanel.tsx         # All loans, Trusted Lender toggle, moderation, automation log
│   │   ├── BorrowRequestModal.tsx # Date range + optional note modal
│   │   ├── ConvexClientProvider.tsx
│   │   ├── LendLoopWorkspace.tsx  # Tabbed authenticated workspace + user sync + state guards
│   │   ├── Navbar.tsx             # Header with Clerk <Show> wrapped in <Suspense>
│   │   ├── PublicToolBoard.tsx    # Read-only public board (name + category only)
│   │   ├── StatusBadges.tsx       # Availability, status, Trusted Lender, AutomationNote
│   │   └── ToolFormModal.tsx      # Create / edit tool modal
│   ├── lib/
│   │   └── tool-meta.ts           # Labels, relative time formatting, ConvexError message extractor
│   └── proxy.ts                   # Next.js 16 passive clerkMiddleware()
├── .env.example                   # Safe Next.js + Convex env var template
├── .env.n8n.example               # Safe Docker n8n env var template
├── docker-compose.yml             # Self-hosted n8n v2 configuration (pinned image, pruned logs)
└── README.md
```

---

## Tech Stack

- **Frontend:** Next.js `16.5.3` (App Router, Cache Components, Partial Prefetching), React `19.3.1`, TypeScript `5`, Tailwind CSS `4.3.3`, `lucide-react`
- **Auth:** Clerk (`@clerk/nextjs` `^7.15.3`, Core 3 `<Show>` control component)
- **Backend & DB:** Convex (`^1.48.0`, serializable mutations, scheduled Node actions, HTTP router)
- **Automation:** n8n (compatible with n8n Cloud v3.x and self-hosted Docker `n8nio/n8n:2.12.2`)

---

## Application Flows

### 1. Public Visitor (Unauthenticated)
1. Opens `/` → sees **LendLoop**, tagline *"Borrow what you need. Lend what you don’t."*, and **"Sign in to lend or borrow"** CTA.
2. `PublicToolBoard` calls `api.tools.listPublicAvailableTools`, returning **only `{ _id, name, category }`** for available tools.
3. Visiting `/app` while signed out redirects to `/sign-in` via `WorkspaceAuthGate` (`await auth()`).

### 2. Regular User Flow (`role: "user"`)
```mermaid
sequenceDiagram
  participant Borrower
  participant Lender
  participant App as Next.js + Convex
  participant N8N as n8n Workflows

  Lender->>App: List tool (name, category, condition, description)
  App-->>Lender: Tool appears publicly (name + category only)
  Borrower->>App: Filter/search All tools & Request borrow (date range)
  App->>N8N: Signed webhook (request_created -> lender email only)
  N8N-->>App: Signed callback (automation-event)
  Lender->>App: Incoming requests -> Approve (or Decline)
  App->>App: Create active loan & mark tool unavailable
  App->>N8N: Signed webhook (request_approved -> borrower email only)
  Note over N8N,App: Daily 09:00 UTC schedule checks active overdue loans
  N8N->>App: Signed POST /api/n8n/overdue-loans
  N8N->>App: Signed idempotent POST /api/n8n/reminders
  Lender->>App: Incoming requests -> Mark returned
  App->>App: Mark loan returned & restore tool availability
  App->>N8N: Signed webhook (loan_returned -> borrower email only)
```

- **All tools:** Browse all listings with availability (`Available` / `On loan until YYYY-MM-DD`), owner display name, **Trusted Lender** badge, condition, description, category filter pills, and text search. Cannot request to borrow your own tool.
- **My listings:** Create, edit, and delete only your own listings (with pending request count badges). Deleting a tool with an active loan is blocked until returned; pending requests on a deleted tool are transitioned to `declined`.
- **My requests:** Track submitted borrow requests, cancel `pending` requests, see overdue pills, and view recent automation activity (e.g. `"Reminder sent 2 days ago"`).
- **Incoming requests:** Review requests on your tools (pending badge counter), **Approve** or **Decline**, and **Mark returned** for active loans.

### 3. Admin Flow (`role: "admin"`)
Admins have all regular user abilities plus the **Admin** tab (guarded in both UI and Convex `requireAdmin`):
- **All Loans:** Inspect every loan across the neighborhood (lender, borrower, dates, active/returned/overdue status, reminder count, automation note) and mark active loans returned if needed.
- **Members & Trusted Lenders:** View members and toggle the **`Trusted Lender`** badge (immediately reflected on that lender's tools and requests).
- **All Listings (Moderation):** Remove any listing (still protects against deleting tools with active loans).
- **Automation & Webhook Log:** Inspect the latest 50 outbound deliveries, retries, skipped-unconfigured records, reminders, and n8n error reports (emails and secrets redacted).

---

## Data Model

Defined in `convex/schema.ts`:

| Table | Purpose | Key Indexes |
|---|---|---|
| `users` | Synced Clerk profile, server-managed `role` (`"user" \| "admin"`), `isTrustedLender` | `by_token`, `by_email` |
| `tools` | Listed tools with `ownerId`, `name`, `category`, `condition`, `description`, `isAvailable` | `by_owner`, `by_availability`, `by_availability_category` |
| `borrowRequests` | Borrow lifecycle (`pending`, `approved`, `declined`, `cancelled`), dates, optional note, latest automation note | `by_tool`, `by_owner`, `by_borrower`, `by_status` |
| `loans` | Active/returned loans created upon request approval, `reminderCount`, `lastReminderSentAt`, automation summary | `by_request`, `by_tool`, `by_owner`, `by_borrower`, `by_status`, `by_status_endDate` |
| `automationEvents` | Idempotent event/delivery/error audit log (no raw emails, signatures, or secrets) | `by_idempotencyKey`, `by_request`, `by_loan`, `by_createdAt` |

**Categories:** `power-tools`, `garden`, `kitchen`, `camping`, `electronics`, `sports`, `other`  
**Conditions:** `like-new`, `good`, `fair`

---

## Role-Based Access Control (RBAC) Matrix

All checks execute inside Convex backend functions (`convex/lib/auth.ts`):

| Function | Public | Signed-in `user` | Owner / Borrower | `admin` | Internal / HMAC |
|---|---:|---:|---:|---:|---:|
| `tools.listPublicAvailableTools` | Allowed (`name`, `category` only) | Allowed | Allowed | Allowed | — |
| `users.syncCurrentUser` / `users.getMe` | Denied | Self only (no role input) | Self only | Self only | — |
| `tools.listAllTools` / `tools.listMyListings` | Denied | Allowed (no owner email) | Allowed | Allowed | — |
| `tools.createTool` | Denied | Allowed | Allowed | Allowed | — |
| `tools.updateTool` | Denied | Denied for others | Tool owner only | Tool owner only | — |
| `tools.deleteTool` | Denied | Denied for others | Tool owner only | Any listing | — |
| `requests.createRequest` | Denied | Allowed (not own tool) | — | Allowed (not own tool) | — |
| `requests.cancelRequest` | Denied | Denied for others | Borrower only (`pending`) | Denied for others | — |
| `requests.approveRequest` / `declineRequest` | Denied | Denied for others | Tool owner only (`pending`) | Denied for others | — |
| `requests.listMyRequests` / `listIncomingRequests` | Denied | Own records only | Own records only | Own records only | — |
| `loans.markReturned` | Denied | Denied for others | Tool owner only | Any active loan | — |
| `loans.listAllLoansForAdmin` | Denied | Denied | Denied | Allowed | — |
| `users.listUsersForAdmin` / `setTrustedLender` | Denied | Denied | Denied | Allowed | — |
| `automation.listAutomationEventsForAdmin` | Denied | Denied | Denied | Allowed | — |
| `users.setRoleInternal` | Denied | Denied | Denied | Denied | Convex CLI / Dashboard only |
| `loans.backdateLoanForTestingInternal` | Denied | Denied | Denied | Denied | Convex CLI / Dashboard only |
| `POST /api/n8n/*` | Denied (`401`) | Denied (`401`) | Denied (`401`) | Denied (`401`) | HMAC-SHA256 + ±5 min timestamp |

---

## n8n Integration & Webhook Contracts

### 1. Outbound: Convex → n8n (`POST $N8N_WEBHOOK_URL`)
- **Headers:** `Content-Type: application/json`, `X-LendLoop-Event-Id`, `X-LendLoop-Event-Type`, `X-LendLoop-Timestamp`, `X-LendLoop-Signature: sha256=<hex>`
- **Body (minimized fields only):** `eventId`, `eventType` (`request_created` | `request_approved` | `request_declined` | `loan_returned`), `occurredAt` (covered by HMAC), `requestId`, `loanId`, `toolName`, `category`, `startDate`, `endDate`, `status`, and `recipient: { role, name, email }` (**only the single target recipient — never the other neighbor's contact info**).
- **Reliability:** HTTPS required (allows `http://localhost` / `127.0.0.1` for local dev), 8s timeout, 3 attempts with backoff (0s, 5s, 30s). Missing env vars log `skipped_unconfigured` cleanly instead of breaking user mutations.

### 2. Inbound: n8n → Convex HTTP Endpoints (`POST https://<deployment>.convex.site/api/n8n/...`)
Every endpoint requires `X-LendLoop-Signature: sha256=<hex>` computed over the exact raw UTF-8 JSON body and a fresh `issuedAt` ISO timestamp (±5 minutes), rejecting payloads over 64 KB (`413`).

| Endpoint | Called By | Purpose | Idempotency Key |
|---|---|---|---|
| `/api/n8n/overdue-loans` | `overdue-reminders.json` | Returns active loans where `endDate < todayUtc` (borrower fields only) | Read-only |
| `/api/n8n/reminders` | `overdue-reminders.json` | Logs reminder & increments `reminderCount` / `lastReminderSentAt` | `overdue:<loanId>:<YYYY-MM-DD>` |
| `/api/n8n/automation-event` | `request-notification.json` | Logs notification delivery confirmation on request/loan | `callback:<eventId>` |
| `/api/n8n/errors` | `error-workflow.json` | Records sanitized n8n workflow failures visibly in Admin log | `workflow_error:<executionId>` |

*(Notifications default to an isolated **Mock Log** node as permitted by the assignment brief; swap that single node for Gmail, Resend, Slack, or Discord to send live messages.)*

---

## Environment Variables

### Next.js (`.env.local` — copy from `.env.example`, never committed)
| Variable | Source | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk Dashboard → API Keys | Public Clerk frontend key |
| `CLERK_SECRET_KEY` | Clerk Dashboard → API Keys | Server-only Clerk key |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` | `/sign-in` | Local sign-in route |
| `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | `/sign-up` | Local sign-up route |
| `NEXT_PUBLIC_CONVEX_URL` | Convex Dashboard → Cloud URL | Convex WebSocket URL |

### Convex Dashboard (`Settings → Environment Variables`)
| Variable | Value / Format | Purpose |
|---|---|---|
| `CLERK_JWT_ISSUER_DOMAIN` | `https://<your-app>.clerk.accounts.dev` | Verifies Clerk JWTs issued by the `convex` template |
| `WEBHOOK_HMAC_SECRET` | 64-char random hex (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) | Shared signing secret (Convex ↔ n8n **Crypto** credential) |
| `N8N_WEBHOOK_URL` | `https://<workspace>.app.n8n.cloud/webhook/lendloop-request-event` | **Production** webhook URL (not `/webhook-test/`) |
| `ADMIN_EMAILS` | `admin@example.com` (comma-separated, optional) | Verified emails promoted to `admin` on sync |

### n8n Encrypted Credential Vault (never inside workflow JSON)
- Credential type: **`Crypto`** (`credentials.crypto`, `n8n-nodes-base.crypto` v2)
- Credential name: **`LendLoop HMAC`**
- Field to fill: **`Hmac Secret`** → same `WEBHOOK_HMAC_SECRET` as Convex (leave all other fields blank)
- No `$env` variables or `NODE_FUNCTION_ALLOW_BUILTIN` flags are required, so workflows run cleanly on both **n8n Cloud** and self-hosted Docker.

---

## Local Setup

```bash
# 1. Install dependencies
npm install

# 2. Copy env template and fill Clerk + Convex keys (or use Clerk CLI)
cp .env.example .env.local
# Optional Clerk CLI shortcut:
# npx -y clerk@latest auth login
# npx -y clerk@latest link --app <your-clerk-app-id>
# npx -y clerk@latest env pull

# 3. Create the Clerk JWT template named `convex` (Template: Convex) and copy its Issuer URL
#    into Convex Dashboard -> Settings -> Environment Variables -> CLERK_JWT_ISSUER_DOMAIN

# 4. Terminal 1 — link Convex deployment & sync schema/functions
npx convex dev

# 5. Terminal 2 — run Next.js
npm run dev
```

Open `http://localhost:3000`.

To promote an existing signed-in user to `admin` without using `ADMIN_EMAILS`:
```bash
npx convex run users:setRoleInternal '{"email":"you@example.com","role":"admin"}'
```

---

## n8n Setup

All three exported workflow templates live in `n8n/` (with placeholders `https://YOUR-DEPLOYMENT.convex.site` and `REPLACE_AFTER_IMPORT` — zero secrets):
1. `n8n/error-workflow.json`
2. `n8n/request-notification.json`
3. `n8n/overdue-reminders.json`

### Option A: n8n Cloud
1. Open your n8n instance editor (**Open instance** on the Cloud dashboard).
2. Import **`error-workflow.json`**, **`request-notification.json`**, and **`overdue-reminders.json`** via **Create workflow → `⋮` → Import from File**.
3. Open any **Crypto** node → **Credential to connect with → `+ Create new credential`** → name it **`LendLoop HMAC`** → paste `WEBHOOK_HMAC_SECRET` into **Hmac Secret** → **Save**. Select **`LendLoop HMAC`** on the remaining Crypto nodes.
4. Replace `https://YOUR-DEPLOYMENT.convex.site` with your Convex **HTTP Actions URL** in:
   - *Error Workflow* → **`Sanitize & Log Error`** (line 1)
   - *Request Notification* → **`Config`** node (`convexHttpBaseUrl`)
   - *Overdue Reminders* → **`Config & Sign Request Body`** (line 1)
5. In *Request Notification* and *Overdue Reminders*, open **`⋮` → Settings → Error Workflow** and select **`LendLoop - Error Workflow`**. *(n8n assigns new workflow IDs on import, so linking happens once in the UI.)*
6. **Save and Publish / Activate** all three workflows.
7. Open the **`Webhook`** node in *Request Notification*, copy the **Production URL** (`/webhook/lendloop-request-event`), and set `N8N_WEBHOOK_URL` in Convex Dashboard.

### Option B: Self-Hosted via Docker Compose
```bash
cp .env.n8n.example .env.n8n
# Fill N8N_ENCRYPTION_KEY (64-char hex) and N8N_PUBLIC_WEBHOOK_URL (use a tunnel if connecting to Convex Cloud)
docker compose up -d
```
Open `http://localhost:5678`, complete initial owner setup, then follow steps 2–7 above. Note that `docker-compose.yml` binds strictly to `127.0.0.1:5678`, disables telemetry, and prunes execution logs after 168 hours (7 days).

---

## Manual Testing Guide (Both Roles)

Use two browser contexts:
- **Normal window:** **Admin** account (email in `ADMIN_EMAILS` or promoted via `users:setRoleInternal`).
- **Incognito window:** **Regular User** account (`role: "user"`).

1. **Public View (`/` signed out):** Confirm only tool **name** and **category** appear (no owner, email, condition, or description). Confirm **"Sign in to lend or borrow"** opens Clerk auth.
2. **Route Protection:** Visiting `/app` while signed out redirects to `/sign-in`.
3. **Regular User — Listing CRUD:** In **My listings**, create and edit a tool. Refresh `/` to confirm it shows only `name` + `category`.
4. **Regular User — Borrowing & Validation:** Switch to the second account → **All tools** → test category filter & search → confirm your own tool has no borrow button → request to borrow the other user's tool with valid dates and note → confirm it appears in **My requests** as `pending` with automation activity.
5. **Lender — Approve / Decline / Conflicts:** Back on the first account → **Incoming requests** badge shows `1` → click **Approve**. Confirm:
   - Tool switches to `On loan until YYYY-MM-DD` and disappears from public `/`.
   - Overlapping borrow requests are rejected by Convex.
   - Deleting a tool with an active loan is blocked until returned.
6. **Lender — Return:** Click **Mark returned** → tool returns to `Available` and reappears on public `/`.
7. **Negative RBAC Check:** Confirm the regular user does **not** see the **Admin** tab (and Convex denies `listAllLoansForAdmin`, `setTrustedLender`, and `listAutomationEventsForAdmin` via `requireAdmin`).
8. **Admin Role Checks:** Sign in with the admin account → open **Admin** tab:
   - View **All Loans** across users.
   - Toggle **Mark Trusted Lender** → verify the amber **`Trusted Lender`** badge appears on the other account's **All tools** view.
   - Remove another user's non-loaned listing in **All Listings (Moderation)**.
   - Inspect **Automation & Webhook Log** for deliveries, retries, skipped states, reminders, and errors.
9. **Overdue Reminders End-to-End:** Approve a loan, copy its `_id` from the Convex `loans` table, and backdate it for testing:
   ```bash
   npx convex run loans:backdateLoanForTestingInternal '{"loanId":"<loanId>","endDate":"2026-12-01"}'
   ```
   Execute **`LendLoop - Overdue Reminders`** in n8n → confirm `"Reminder sent ..."` (`reminderCount: 1`) appears in the app. Re-run the workflow the same day → confirm no duplicate reminder is created.

---

## Automated Security & Idempotency Tests

Run `scripts/test-automation.mjs` (zero extra dependencies, Node 20+):

```powershell
$env:CONVEX_SITE_URL="https://YOUR-DEPLOYMENT.convex.site"
$env:WEBHOOK_HMAC_SECRET="<your-shared-secret>"
node scripts/test-automation.mjs
```

What it verifies:
- Valid signed `POST /api/n8n/overdue-loans` → `200`
- Missing `X-LendLoop-Signature` → `401`
- Invalid / tampered signature → `401`
- Stale `issuedAt` timestamp (> 5 min old, replay attempt) → `401`
- With `--loan-id <convexLoanId>`: repeating the same `idempotencyKey` on `/api/n8n/reminders` returns `duplicate: true` without incrementing `reminderCount`.
- With `--n8n-url <productionWebhookUrl>`: sends an invalid signature (`401`) and a valid signed payload (`200`) to your live n8n workflow.

---

## Security & Data-Minimization Decisions

1. **Strict public projection:** `tools.listPublicAvailableTools` returns strictly `{ _id, name, category }` — no owner ID, name, email, condition, description, or loan timestamps.
2. **Backend-enforced RBAC:** Client role claims are ignored. Every new user starts as `"user"`; promotion requires server-side `ADMIN_EMAILS` (with verified email) or internal CLI mutation `users:setRoleInternal`. Every protected query/mutation runs `requireUser`, `requireOwner`, `requireOwnerOrAdmin`, or `requireAdmin`.
3. **Single-recipient webhook payloads:** Outbound webhooks include only the single intended recipient's name/email — never the other neighbor's email, Clerk IDs, or internal notes. `listAllTools` never returns owner emails.
4. **Redacted audit logs:** `automationEvents` stores safe status summaries and sanitized error strings (regex-redacting `sha256=...` and `Bearer ...` tokens), never raw emails, headers, signatures, or full webhook payloads.
5. **Bidirectional HMAC + replay protection:** Exact raw UTF-8 JSON bytes are signed with HMAC-SHA256 in both directions and verified in constant time (XOR loop). Timestamps are embedded inside the signed JSON body and enforced within ±5 minutes.
6. **Zero secrets in source or exported JSON:** Secrets live exclusively in `.env.local` (gitignored), Convex Dashboard env vars, `.env.n8n` (gitignored), and n8n's encrypted **Crypto** credential vault.
7. **Idempotency & observable failures:** Deterministic keys prevent duplicate events under retries. Outbound webhook calls retry with backoff and transition visibly to `failed`; n8n execution errors route to the Error Workflow and persist into the Admin log.
8. **Input & state integrity:** Strict Convex `v.*` validators, trimmed/length-capped strings, valid ISO date checks (no past dates, max 90 days), overlap checks against active loans, and blocking tool deletion while an active loan exists.
9. **HTTP security headers:** `next.config.ts` sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and restrictive `Permissions-Policy`.

---

## What I Would Change for Production

1. **Real notification channels & preferences:** Swap the isolated Mock Log nodes for Resend/SES/Postmark (with SPF/DKIM/DMARC), track bounce/complaint webhooks, and add per-user notification preferences and unsubscribe links.
2. **Secret rotation & key separation:** Use separate inbound vs. outbound HMAC secrets and dual-key verification (`CURRENT` + `PREVIOUS`) for zero-downtime key rotation, backed by AWS Secrets Manager / KMS.
3. **Durable outbox & alerting:** Add an internal outbox/dead-letter queue with Admin UI replay controls and external observability (Sentry, Datadog, or PagerDuty) alerting on repeated webhook or workflow failures.
4. **Pagination & scale:** Add Convex `.paginate()` across tools, requests, and loans, plus cursor-based batching in `/api/n8n/overdue-loans` for large neighborhoods.
5. **Hardened self-hosted n8n:** Run n8n behind TLS with PostgreSQL instead of SQLite, queue-mode workers + Redis, SSO/MFA, strict egress rules, and pinned minor upgrades.
6. **Compliance & automated CI:** Add rate limiting (`@convex-dev/rate-limiter`), retention/deletion policies for historical loans and logs, strict CSP/HSTS headers, and CI workflows for lint, typecheck, secret scanning, and Playwright E2E tests.
7. **Domain UX enhancements:** Store lender timezone for accurate local due dates (replacing UTC date strings), add Convex file storage photo uploads with MIME/size validation, dual-party return confirmation, and email verification checks before borrowing.

---

## Troubleshooting

- **`POST .../tokens/convex 404 (Not Found)`:** The Clerk JWT template named **`convex`** hasn't been created yet. In Clerk Dashboard → **JWT templates** → **+ New template** → select **Convex** → confirm Name is `convex` → **Save**.
- **`No auth provider found matching the given token`:** Convex's `CLERK_JWT_ISSUER_DOMAIN` does not match the Issuer URL shown on your Clerk JWT template. Copy the exact `https://<instance>.clerk.accounts.dev` URL into Convex Dashboard and run `npx convex dev --once`.
- **n8n webhook returns `404`:** Open **`LendLoop - Request Notification`** in n8n and make sure it is **Published / Active** (not just saved in draft). Confirm `N8N_WEBHOOK_URL` matches the **`Webhook`** node's **Production URL** (`/webhook/`, not `/webhook-test/`).
- **Clerk `ChunkLoadError` when opening `UserProfile`:** Usually a transient CDN hiccup, stale browser cache, or ad-blocker/Brave Shields intercepting `*.clerk.accounts.dev`. Try a hard refresh (`Ctrl + Shift + R`) or Incognito mode.
