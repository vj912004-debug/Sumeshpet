# Changelog

## Phase 2: Rent + Serve (2026-12-19)

### Rent
- **Fleet board**: every rental machine with its live state (available, reserved, on rent, in transit, maintenance, retired), location, hour meter, current hirer, idle days and utilisation. Idle machines are flagged.
- **Timeline (Gantt)**: bookings, hires and maintenance per machine. Drag the end of a hire to extend it; the extension is saved as an amendment and never edits the original contract.
- **Clash detection**: a booking can never overlap another booking or a maintenance block. The editor and the timeline say who holds the machine and give the next free date for the same length. The database re-checks on confirm.
- **Rental contracts** (RC):
  - Created directly, or from an approved rental quotation.
  - Billing per month (pro-rata by days for part months), per week or per day, with a minimum period.
  - Security deposit, transport and operator charges, customer PO.
  - Place of supply is the site state.
  - Statuses: Draft → Confirmed (machines booked) → On rent → Closed, or Cancelled with a reason.
- **Dispatch and return challans** (RDC/RRC):
  - Dispatch needs the pre-dispatch checklist.
  - Return records the condition, hour meter and damage.
  - Both print as PDFs.
- **Automatic rental invoicing**:
  - A monthly job (1st, 06:00 IST) drafts tax invoices from dispatch to return or period end, honouring the minimum period.
  - Nothing is billed twice (`billedUpTo` per line).
  - Drafts are posted from **Rent → Billing**.
- **Deposit and damage**: receive, deduct damage (billed as a charge), refund.
- **Contract P&L**: billed rent against transport, operator and maintenance cost. Only roles that can see cost get it.
- **QR code per machine**: a sticker for each fleet machine and each customer transformer. Scanning opens a public page where the site can raise a service request (rate-limited, with a honeypot). For a machine on hire, the request is linked to the hirer.
- Rental agreement PDF; invoices show the billing period.

### Serve
- **Service calls** (SC), raised by phone, e-mail, QR or from AMC:
  - Coverage is worked out automatically: warranty, AMC, rental machine or chargeable.
  - Response and resolution SLA by priority, with live state (on track, due soon, breached, missed). Arrival on site counts as the response.
  - An hourly job alerts on SLAs that are about to breach.
- **Chain**: service quote → PO → job card (visit) → site report → service invoice, shown on the Chain Strip with next actions.
- **Technician scheduling**:
  - A 14-day grid per technician, with a sidebar of unscheduled calls.
  - Suggestions ranked by skill match, city and free days.
  - Crew, returnable kit, and an explicit "allow overlap" switch.
- **Technician app (`/tech`, installable PWA, works offline)**:
  - Job list, then a wizard: arrive (GPS) → readings before → work and site checklist → readings after → photos (compressed on the phone) → customer signature and expenses → submit.
  - Everything goes to an on-device outbox and syncs when the phone is back online. Arrival is sent first; reports are filed one at a time and never twice.
- **Site reports** (SR) with readings, checklist, photos, signature and a PDF. The service manager verifies them.
- **Oil readings and trends**:
  - Configurable test parameters with watch and action limits (BDV, moisture, tan δ, acidity, IFT, flash point …).
  - Pass / watch / fail verdicts and a recommendation.
  - Per-equipment small-multiple trend charts with labelled limit lines and a table view.
  - A failing reading raises an oil alert.
- **Lab reports** (LAB): configurable tests, live verdicts while typing, issue/cancel, PDF.
- **Equipment register**: customer transformers and machines we sold, warranty dates, complaint history, oil trend, QR sticker.
- **AMC** (AMC):
  - Created from an approved service quotation, or directly.
  - The visit schedule is generated from the frequency.
  - Reminders before each visit.
  - Periodic invoices (monthly, quarterly, half-yearly, yearly, or upfront).
  - A renewal quotation is drafted 30 days before expiry.
- **Expense claims** (EXP) with lines, approve or reject with a reason, mark paid. Technicians see only their own claims.

### Everywhere
- **Today**: live Rental desk (returns due or overdue, dispatches due, on hire / idle / fleet counts), Service desk (visits due, open calls, SLA breaches, reports to verify, oil alerts, AMC renewals, claims to approve) and a **My jobs** card for technicians. The owner cockpit's fleet and service tiles are now live.
- **Command palette**: create service call, rental contract, lab report, equipment, AMC and expense claim. Global search covers fleet machines, rental contracts, service calls, equipment, AMCs, lab reports and site reports.
- **Accessibility**: form labels are now tied to their controls automatically.
- **Seed data**: 10 fleet machines, 6 rental contracts (draft, confirmed, on rent, overdue, closed), 9 rental invoices, 7 service calls, 2 AMCs, lab reports, oil history, technicians and expense claims. All names are "Demo".
- **Tests**:
  - Unit tests for availability and next-free date, rental billing, oil verdicts, SLA, AMC periods, technician suggestions and the offline outbox (84 in all).
  - Playwright: a rent flow (clash → free machine → confirm → dispatch with checklist) and a serve flow (log call → schedule → technician files offline → manager verifies).

### Security
- Every Phase 2 action checks the module permission on the server.
- Machine purchase cost, technician day rate and contract P&L are removed in the loaders for roles without cost permission.
- The QR page is public but can only create a request. It shows only the equipment name, serial number and owner name, never contacts, contracts or history.
- The technician sync API accepts only visits assigned to the signed-in technician.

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
