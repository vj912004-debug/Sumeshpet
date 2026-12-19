# Changelog

## Phase 1.1: Approved price carries down the chain (2026-12-19)
- A discount or below-floor price approved on a quotation is not asked for again on the proforma or sales order, as long as that line's discount is not higher and its net rate not lower. New lines and worsened prices still go to approval. Credit-limit and order-value rules are unchanged.
- The editor marks converted lines "approved price" or "price changed, approval rules apply".
- Fixed: the "Waiting for … to approve" hint now shows when the viewer has no action to take.

## Phase 1: Masters + Sell (2026-12-19)

### Added
- **Masters**:
  - Customers: multiple addresses and contacts, credit limit, opening balance.
  - Items: machine models with configurator attributes, options, spares, consumables, services, rentals; price-list rates and floor price.
  - Vendors, UoMs, GST rates, locations, price lists, terms templates, approval rules.
  - GSTIN checksum validation, with state and PAN filled from it. An optional live GSTIN lookup can be switched on with `GST_LOOKUP_URL`.
  - Duplicate checks: an existing GSTIN is a hard stop; a GSTIN that does not match the PAN is refused; a similar name (pg_trgm) is a warning, with an explicit "it is a different customer" override.
  - Masters are soft-deleted (active/inactive with undo).
- **Document engine**:
  - One `SalesDoc` model for quotations, customer POs, proforma invoices and sales orders.
  - FY number series and a status machine (Draft → Pending approval → Approved/Confirmed → Sent → Partially converted/Converted; Lost, Revised, Closed, Cancelled with a reason).
  - Quotation revisions (R1, R2 …).
  - `DocumentLink` chain and line-level `sourceLineId`.
- **Convert**:
  - One click opens a pre-filled draft.
  - Partial quantities are supported.
  - Already-converted quantity can never be converted again.
  - Winning an SO marks the originating lead Won.
- **Document Chain Strip and Next Best Action bar** on leads and every sales document.
- **Tax engine**:
  - CGST+SGST vs IGST from the supplier state and the place of supply.
  - Per-line HSN/SAC and rate, GST summary by rate, rounding, amount in words (Indian system).
- **Leads**:
  - Kanban or list view, activities with follow-ups, lead score.
  - Lost reasons.
  - Create customer or create quotation from a lead.
- **Quotation editor**:
  - Keyboard-first line grid (Alt+N, Ctrl+D, Ctrl+Del, Ctrl+S, Ctrl+Enter).
  - Price-list pricing and a below-floor hint.
  - Machine configurator (capacity, stages, vacuum, heater, mounting, options).
  - Terms templates.
  - Live totals and a credit-limit banner.
- **Approvals**:
  - Rules on discount %, below floor price, credit-limit breach and order value, each routed to a role.
  - Approve or reject with a comment; a rejected document returns to Draft.
  - The Today desk lists pending approvals, expiring quotes and overdue follow-ups.
- **Payment plan** (milestones) on sales orders.
- **PDFs** (A4, ₹-safe fonts): header, GST summary, amount in words, terms, bank details, signatory, page numbers, and a watermark until the document is approved.
- **Send** by WhatsApp link or e-mail draft; sending marks the document Sent.
- **Excel / CSV import** for customers, items and vendors:
  - Downloadable template.
  - Header auto-mapping (STERP/Tally style names).
  - A dry-run check showing row-level errors and duplicates, before committing.
- **Attachments** on every record (S3-compatible storage, local folder fallback) and a history tab with field diffs.
- **Global search** across documents, leads, customers, items and vendors (permission-aware).

### Security
- Cost, standard cost and estimated margin are removed in server loaders and audit diffs for roles that have them hidden. They are never sent to the browser.
- Saving an item without cost permission cannot overwrite its cost.
- Every action checks the module permission on the server; cancelling needs the separate `cancel` grant, and approving needs `approve` plus the matching approver role.

### Tests
- 50 unit tests (tax, conversions/balances, approvals, status machine, configurator, import parsing …).
- 10 Playwright flows, including quote → owner approval → proforma → sales order, GSTIN validation and the cost-hidden check.

### Seed
Demo company with 34 items, 7 customers in 5 states, 5 vendors, 8 leads and 15 sales documents covering every status (full chain, partial conversion, pending credit approval, rejected below-floor quote, revision, lost).

## Phase 0.1: Design tuning (2026-12-19)
- Higher contrast: lighter dark-mode surfaces, stronger borders in both modes, brighter secondary text in dark.
- Amber restricted to primary actions and "needs attention". Active nav, selected rows, tabs, the current chain chip, toggles and focus rings now use a neutral "selected" tone or steel blue.
- Visible Light/Dark switch in the top bar (saved per user) and on the login page.
- Fixed: logo tile stays navy in dark mode; avatars no longer squash in narrow table cells.

## Phase 0: Foundation (2026-12-19)

### Added
- Next.js 15 (App Router, TS strict), Tailwind v4, Radix, TanStack Table v8 + Virtual, react-hook-form + zod, Prisma 6 on PostgreSQL 16 (`pg_trgm` enabled), Better Auth, pg-boss.
- **Schema**: Company, CompanyBankAccount, Branch, User/Session/Account/Verification, Role, Permission, HiddenField, FinancialYear, NumberSeries, AuditLog, Notification, Attachment.
- **Auth**: email/password, admin-created users only, deactivation that ends sessions, sign-in rate limit, sign-in audit.
- **Permissions**: module × action matrix plus field-level hiding; 11 seeded role templates; server-side guards for pages and actions.
- **Domain libs** (unit-tested): INR formatting (Indian grouping, no floats), IST dates, FY codes, number-series formatting, GSTIN checksum validation, permission checks, audit diffs.
- **App shell**: collapsible left rail (Sell · Make · Buy · Serve · Rent · Money · People · Insights · Settings), top bar (⌘K search, + New, branch/FY switcher, notification bell with due-today count, assistant, user menu), list → detail split view, light/dark and comfortable/compact.
- **Command palette**: navigate, create, preferences, record search (users, branches, audit).
- **Screens**: Login, Today (role-aware), Settings → Company & branches (GSTIN-derived PAN/state), Users (split view, create, role, deactivate with undo, history), Roles & permissions (editable matrix, hidden fields), Number series (live preview, forward-only counter), Audit log (field diff), No access, and designed placeholders for every later-phase module.
- **/design** gallery covering every component, including the Document Chain Strip, Next Best Action bar and keyboard-first line-item grid.
- **Worker**: job registry, heartbeat and session-cleanup schedules (Asia/Kolkata).
- **Ops**: Dockerfile (app + worker targets), docker-compose (db, app, worker, seed), backup/restore scripts, PWA manifest.
- **Tests**: 22 unit tests, 6 Playwright flows.
