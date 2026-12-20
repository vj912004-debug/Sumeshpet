# Architecture (Phase 2)

## Layers
- **`lib/`** holds pure, unit-tested domain logic with no database access: `tax.ts` (GST split, line and document totals), `conversions.ts` (what converts into what, remaining balances), `doc-status.ts` (status machine, type-specific labels), `approvals.ts` (rule matching), `configurator.ts`, `gstin.ts`, `format.ts`, plus the zod schemas in `lib/schemas/*`, shared by forms and the server.
- **`server/services/`** holds business operations. Each takes `ServiceCtx {companyId, user, branchId, fyId}` and an optional Prisma transaction, re-validates input with the shared schema, writes the audit log, and throws `BusinessError(message, {fieldErrors, warnings})` in plain language.
- **`server/actions/`** are thin server actions: `requirePermission(module, action)` → `serviceCtx(user)` → service, wrapped by `run()`, which returns an `ActionResult` the UI can show directly.
- **`server/queries/`** are page loaders. They shape data for one screen and **remove hidden fields** (cost, margin) before anything is serialised to the client.

## Request flow
- **Middleware** (`middleware.ts`) redirects to `/login` when no session cookie exists. This is a convenience only, not security.
- **Every page** calls `requirePagePermission(module, action)`. **Every action and API route** calls `requirePermission` (or `moduleFor(entity)` for attachments).
- `getCurrentUser()` (`server/session.ts`) loads the user, role, grants and hidden fields once per request (React `cache`).

## Sales document engine
- One table, `SalesDoc`, with `docType` ∈ QTN | CPO | PI | SO and `SalesDocLine`. Money is `Decimal(18,2)`, quantity `Decimal(18,3)`. All arithmetic uses decimal.js.
- **Numbering:** `nextDocNo()` takes a row lock on `NumberSeries` inside the same transaction that inserts the document. It runs on first save, so drafts get a number too.
- **Status machine** (`lib/doc-status.ts`): `submit` goes to *Pending approval* when any approval rule matches, otherwise to *Approved* (shown as "Confirmed" for an SO, "Accepted" for a customer PO). Posted documents are cancelled with a reason, never deleted. `revise` creates R1, R2 … and marks the old version *Revised*.
- **Links:** `DocumentLink(parent → child)` records the chain (the lead is the first parent). The Chain Strip walks it both ways.
- **Convert** (`convertDoc`): copies the header fields in `HEADER_COPY_FIELDS` and creates lines with `sourceLineId`. The remaining quantity of a source line is its quantity minus the quantities of all non-cancelled child lines. Asking for more is refused, so a quantity can never be converted twice. The source becomes *Partially converted* or *Converted*. When an SO is created, the originating lead is marked Won.
- **Tax:** the place of supply is the shipping address state. A different state from the supplier's branch means IGST; the same state means CGST+SGST. The split happens per line and is summarised by rate.
- **Approvals:** `ApprovalRule(module, condition, threshold, approverRoleKey)`, with conditions DISCOUNT_PCT, BELOW_FLOOR, CREDIT_LIMIT and DOC_VALUE. Submitting creates `Approval` rows and notifies the role. Approve needs the module `approve` grant plus the matching role, or owner. Reject requires a comment and returns the document to Draft. Credit exposure = opening balance + open SOs (Approved/Sent/Partially converted) + this document.
- **An approved price carries down the chain:** discount and floor-price rules skip a converted line whose discount is not higher, and whose net rate is not lower, than its source line's (`priceMetrics` / `keepsApprovedPrice` in `lib/approvals.ts`). New lines and worsened prices are checked again. Credit-limit and order-value rules always run, because they depend on the moment the order is placed. The editor marks carried lines "approved price", and the audit entry records how many lines carried their price.

## Files, PDFs, import
- **Storage** (`server/storage.ts`): S3-compatible when `S3_BUCKET` is set, otherwise `LOCAL_STORAGE_DIR` (default `./storage`), with a path-traversal guard. `/api/attachments` handles upload (15 MB, whitelisted types), inline download (`nosniff`) and archive. Each is permission-checked against the record's module and audited.
- **PDFs** (`server/pdf/sales-doc-pdf.tsx`, `@react-pdf/renderer`): `/api/docs/[id]/pdf` renders on demand and audits `print`. Inter latin + latin-ext (for ₹) and JetBrains Mono are bundled in `public/fonts/pdf`.
- **Import** (`server/actions/import.ts`): parse (xlsx/csv, max 5000 rows) → auto-map headers (`lib/import-specs.ts`) → dry run → commit. Every row runs through the real service in its own transaction, so validation and duplicate checks match manual entry exactly. The dry run rolls each row back.

## Permissions
- Module × action grants (`Permission`), where module keys come from the nav registry (`lib/nav.ts`). One registry drives the rail, the ⌘K palette and the permission matrix.
- Field-level hiding (`HiddenField`, e.g. `Item.standardCost`, `SalesDoc.estimatedMargin`, `SalesDocLine.unitCost`) is enforced in loaders, action inputs and audit diffs, not just the UI.
- The `owner` role bypasses all checks.

## Auth, audit, numbering, context, jobs
Unchanged from Phase 0:
- Better Auth email/password; admin-created users only; rate-limited sign-in.
- Append-only `AuditLog` with field diffs.
- Forward-only `NumberSeries` per (company, docType, FY, branch).
- Branch/FY working context stored in a cookie.
- pg-boss worker with schedules in Asia/Kolkata.

## Rent + Serve (Phase 2)
- **Availability**: `RentalBooking` rows (contract hires and maintenance blocks) are the single source for clashes. `lib/availability` finds overlaps and the next free date; the same check runs in the editor, on the timeline and inside the confirm/extend transaction.
- **Rental billing**: `lib/rental-billing` is pure. Rent runs from dispatch to return, months are pro-rata by days, and the minimum period is charged once (`minChargeBilled`). Each line keeps `billedUpTo`, so a period is never invoiced twice. Extensions are `RentalAmendment` rows; the original contract dates never change.
- **Service calls**: coverage and SLA due times are computed on create (`lib/sla`). The response SLA is met at arrival (start of visit or site report), not at scheduling. Visits are job cards; the site report closes a visit.
- **Oil**: `OilTestParameter` holds the limits; `lib/oil` turns readings into pass/watch/fail and a recommendation. The latest verdict is cached on the equipment for alerts and list filters.
- **AMC**: `lib/amc` generates the visit schedule and billing periods. The daily job raises calls for due visits, drafts period invoices and a renewal quotation 30 days before expiry.
- **Technician PWA**: `/tech` is a client app over `/api/tech/jobs` and `/api/tech/sync`. `public/sw.js` caches the shell and the job list. The outbox (IndexedDB, `lib/tech-outbox` for ordering) sends arrivals first and one report per batch. The server is idempotent on the client id and accepts only visits assigned to the signed-in technician.
- **Jobs (Asia/Kolkata)**: `rental-monthly-invoices` (1st, 06:00), `rental-daily-fleet` (idle and overdue flags, 06:10), `amc-daily` (06:20), `service-sla-alerts` (hourly).
- **QR**: each fleet machine and equipment has an unguessable `qrToken`. `/q/[token]` is public and only creates a rate-limited request.

## Make + Buy + Dispatch + Money (Phase 3)
- **Stock**: `StockLedger` rows are the ledger; `StockBalance` keeps quantity and value per item and location. `lib/stock` is pure (weighted average in, average out, no negative stock unless allowed). Every GRN, issue, return, transfer, adjustment, production receipt and dispatch writes moves in the same transaction as the document.
- **BOM and ECN**: `BomTemplate` (versioned) and `BomChange` (the ECN, a line diff). A work order copies the template into `OrderBomLine`, so later ECNs never change an open order. `lib/mrp` nets requirements against free stock and open POs.
- **Costing**: `lib/costing` builds actual vs standard from issues at moving average, labour hours, job work and overhead. The `WorkOrder.cost` field permission decides who sees it; queries strip it with `isFieldHidden`, so it never reaches the browser.
- **Purchase engine**: `lib/purchase` holds the status machine and conversions (IND → RFQ → PO → GRN → BILL), `threeWayMatch` (PO rate × GRN accepted qty × bill) and `tdsFor`. A failed match puts the bill on hold through the approval engine.
- **Accounts**: `lib/accounts` defines the chart and the posting rules. Every posting (invoice, credit note, bill, receipt, payment, journal, contra) is a balanced `JournalEntry` with `JournalLine`s (cost centre, party) on `LedgerAccount`s, posted in the document's own transaction. A cancel posts a reversal and never deletes. Party balances come from the DEBTORS/CREDITORS control accounts with a party id.
- **E-invoice / EWB**: `lib/einvoice` builds the NIC payload and checks the 24-hour cancel window and EWB validity. `server/integrations/einvoice.ts` is the provider seam: `sandbox` (default, offline, deterministic IRN) or a real GSP via `EINVOICE_PROVIDER=gsp`. Failures are stored on the invoice and retried by `einvoice-retry`.
- **Bank reco**: `lib/bank-reco` parses statements (date formats, Dr/Cr or signed amount columns), scores matches (amount, date distance, reference) and guesses the party. Uploads keep their lines; matches are confirmed by a person.
- **GST returns**: `lib/gst-returns` builds GSTR-1, 3B, HSN and TDS from posted documents. `/api/money/gst` returns the portal JSON or an Excel workbook, and the download is audited.
- **Credit control**: the approval rules `CREDIT_LIMIT` and `OVERDUE_DAYS` apply to machine SOs and TIs (outstanding + this document against the limit). Rental and service billing runs are not held.
- **Jobs (Asia/Kolkata)**: `einvoice-retry` (*/20 min), `stock-reorder-check` (07:50), `work-order-late` (08:35), `payment-reminders` (09:40), Monday to Saturday.

## Phase 4: platform
- **Portal sessions**: a `User` with `customerId` is a portal user. `getCurrentUser()` returns null for them, so every staff page, action and API refuses them. `requirePortalUser()` guards `/portal/*`, and `server/queries/portal.ts` scopes every query to the customer. Portal PDFs (`/api/portal/pdf/[kind]/[id]`) check ownership with `portalCanSee` and are audited.
- **Share links**: `lib/platform` signs `kind:id:expiry` with HMAC using `BETTER_AUTH_SECRET`. `/api/public/share/[token]` serves the PDF and returns 410 once the link has expired.
- **Messaging**: `MessageLog` is the outbox. `queueMessage` renders a `MessageTemplate`, validates the address (a bad one is logged SKIPPED with the reason), and `deliver` sends through `server/integrations/messaging.ts` (SMTP / Meta WhatsApp / sandbox; `MESSAGING_DISABLED` turns sending off). Failures retry on `RETRY_MINUTES`. Staff notifications fan out to e-mail/WhatsApp by each user's `notifyPrefs`.
- **PDFs**: `server/pdf/any-pdf.ts` renders any document kind for sending, portal and share links. `server/print.ts` resolves the default `PrintTemplate` per group; `lib/print-template` normalises settings so a bad value cannot break a PDF.
- **People**: `lib/people` holds the pure rules (leave days and entitlement, PF/ESI/PT/TDS, `computePay`, payroll journal lines). `server/services/people.ts` does attendance, leave and the payroll lifecycle: an approved or posted run locks that month's attendance. Salary fields are gated by `canSeeSalary` in queries and actions.
- **Insights**: `server/queries/insights.ts` (cockpit, forecast, Customer 360, machine history). The report catalogue `server/reports/catalog.ts` is shared by the screen, the Excel route and the worker. `sensitive` reports name the hidden field they expose, and `canRunReport` checks it.
- **Backups**: `server/services/backup.ts` runs `pg_dump -Fc` into storage (`PG_DUMP_PATH` to override) and prunes by `backupsToPrune`. Restore is a manual, confirmed `scripts/restore.sh`.
- **Tally**: `lib/tally` maps ledger kinds to Tally groups and builds the import XML; `server/queries/tally.ts` reads posted vouchers.
- **Jobs**: `message-dispatch` (*/2 min), `backup-nightly` (02:30), `scheduled-reports` (:05 hourly), `tender-alerts` (09:10).

## Phase 5: AI
- **Critical rule 9**: every AI action is read-only or creates a DRAFT. The assistant never submits, approves, posts, sends or deletes anything. Drafts go through the same services a person uses (`saveSalesDoc`, `savePurchaseDoc`), so numbering, tax and validation are identical. Drafts are flagged `isAiDrafted` (an "AI draft" badge on the document and an "AI" tag in lists) and audited as `ai_draft`.
- **Tools** (`server/ai/tools.ts`): typed functions over Prisma; the model never writes SQL. They cover customers, outstanding, free machines, order status, overdue rentals, service history, service calls / AMC visits, business snapshot, plant models, and `draft_quotation` (the only writer). Each tool declares the modules that grant it, and `runTool` checks the signed-in user's permissions on the server before running. Inputs are zod-validated, and every call is logged in `AiToolCall` with status `OK | DENIED | ERROR`.
- **Chat** (`server/ai/chat.ts`, `POST /api/ai/chat`, NDJSON stream, 30 requests a minute per user):
  - The Claude path runs a manual tool loop: streaming, adaptive thinking, effort from `AI_EFFORT`, server-side refusal fallback, a cached static system prompt, and at most 6 rounds.
  - The sandbox path (`lib/ai.parseIntent`) is a deterministic keyword router for English, Hindi and Gujarati. It is used for tests, offline use, and when Claude fails before any tool has run.
  - Conversations and messages (with tokens, latency and stop reason) are stored in `AiConversation` / `AiMessage`.
- **Config** (`server/ai/config.ts`): `AI_PROVIDER` = claude | sandbox | off. Claude needs `ANTHROPIC_API_KEY` (or `ANTHROPIC_AUTH_TOKEN`) and `AI_MODEL`; the model ID is not hard-coded.
- **Bill scan** (`server/ai/jobs.scanVendorBill`): the file is stored under `{company}/ai-scans/`.
  - Claude reads PDFs and photos into `billExtractionSchema` (structured output). The sandbox reads only the text layer of a PDF.
  - The vendor is matched by GSTIN, then by name; items by HSN and name words. A duplicate invoice number is flagged.
  - Nothing is written until the user reviews the result and clicks *Create draft bill*. The scan is then attached to the bill.
- **Enquiry → quote** (`quoteFromEnquiry`): the e-mail is treated as data (the prompt tells the model to ignore instructions inside it). The result is a draft quotation with a covering letter and open questions.
- **Owner briefing** (`server/ai/briefing.ts`, worker-safe): code computes the figures (orders won, dues, fleet, overdue returns, SLA, AMC). Claude may add a short "needs attention" note.
  - It is sent by e-mail/WhatsApp only on the schedule the owner saves (`ScheduledReport` with key `owner-briefing`, run by the `scheduled-reports` job) or when the owner clicks *Send now*.
- **Audit UI**: `/settings/ai` (owner only) shows provider status (never the keys), tool calls and jobs, conversations, and the tool list with the permissions each one needs.

## Not yet built
- A live GSP connection (the sandbox stands in until credentials are provided).
- Live e-mail/WhatsApp credentials: providers are wired, and the sandbox logs messages until SMTP or WhatsApp keys are set.
- Biometric attendance import and Form 16 / statutory returns filing (payroll produces the registers only).
- Live Claude calls are not exercised in CI (the sandbox provider is used); set `ANTHROPIC_API_KEY` and `AI_MODEL` to enable them.
