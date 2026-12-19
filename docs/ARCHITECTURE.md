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

## Not yet built
- Make, Buy, Money (Phase 3).
- E-invoice and e-way bill.
- Real e-mail/WhatsApp sending (today: a wa.me link and a mailto draft).
- The AI assistant (Phase 5).
