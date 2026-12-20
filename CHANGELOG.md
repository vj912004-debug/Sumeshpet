# Changelog

## Phase 5: AI (2026-12-20)

### Assistant on every screen
- A slide-over **assistant panel** (Alt+A or the top-bar button) understands **English, Hindi and Gujarati** and answers in the language of the question.
  - Answers stream in as they are written. Each answer shows the lookups it made, links to the records and cards for any drafts.
  - Conversation history can be reopened or archived.
- The **command palette** can pass any typed question to the assistant ("Ask the assistant: …"). It also has a new AI group: scan a bill, draft from an enquiry, today's briefing.
- **Read-only tools on the server**, never raw SQL:
  - customers, outstanding, free machines for a date range (machines not back from an overdue rental are left out), order status with milestones and work orders;
  - overdue rentals, service history by serial, service calls and AMC visits due, business snapshot, plant models.
- **Every tool follows the user's permissions** on the server. For example, Sales asking who owes money is told the role has no access, and the attempt is logged.
- **Drafts only**: "Draft a quote for a 6000 LPH double-stage plant for <customer>" saves a **draft quotation**.
  - It uses the configurator and the customer's price list and is marked **AI draft**. The person reviews and submits it.
  - The assistant never submits, approves, posts or sends anything.

### Enquiry e-mail → draft quotation
- **Quotations → From enquiry**: paste the customer's e-mail. The assistant picks the standard model (capacity, stages, mounting, automation, add-ons), writes a covering letter in the e-mail's language, and saves a draft quotation.
- It also lists what to confirm with the customer. Instructions inside the e-mail are ignored.

### Vendor bill scan → draft purchase bill
- **Purchase bills → Scan bill**: upload a PDF or a photo of the bill (up to 10 MB). The assistant reads the vendor, GSTIN, invoice number and date, the lines (HSN, qty, UOM, rate, GST) and the total.
- The vendor is matched by GSTIN, then by name; items by HSN and description. A duplicate bill number is flagged, and anything that could not be read is listed.
- You correct the fields, then **Create draft bill**. The scan is attached to the bill, which stays a draft until you post it.

### Owner briefing
- **Insights → Owner briefing**: orders won, quotations sent, receivables and overdue (top debtors), vendor payments due in 7 days, machines on rent and idle, overdue returns, open and late service calls, and AMC visits due.
- The figures come from the books; Claude can add a two-line "needs attention" note.
- **Daily delivery** by e-mail and/or WhatsApp at the hour the owner chooses. It is sent only on that saved schedule or by **Send now**.

### AI audit
- Every question, answer (tokens, time taken), tool call (`OK` / `DENIED` / `ERROR`), bill scan, enquiry draft and briefing note is logged.
- **Settings → AI assistant** (owner only) shows the provider status, the logs and each tool with the permission it needs.
- AI-created documents carry an **AI draft** badge and an "AI" tag in lists. The audit timeline reads "drafted with the AI assistant".

### Set-up
- Set `ANTHROPIC_API_KEY` and `AI_MODEL` (and optionally `AI_EFFORT`) to use Claude. Server-side fallback is on, so a declined request is retried on a fallback model.
- With no key, or `AI_PROVIDER=sandbox`, an **offline sandbox** answers common questions with fixed rules and reads text PDFs. Tests use this sandbox. `AI_PROVIDER=off` turns AI off.

### Data and tests
- New tables `AiConversation`, `AiMessage`, `AiToolCall`; `PurchaseDoc.isAiDrafted`.
- Seed: an AI-drafted quotation and purchase bill, two sample conversations (one with a denied lookup), and the owner briefing schedule (off).
- 19 new unit tests for the language, intent, bill and enquiry readers and model selection. A Phase 5 Playwright suite covers the assistant (English and Hindi), permission denial, palette hand-off, bill scan, enquiry → quote, briefing and AI settings.

## Phase 4: Platform (2026-12-20)

### Owner cockpit and Today
- **Owner cockpit** (`/insights/cockpit`): sales this month and FY, collections, receivables and overdue, order book, fleet utilisation and open service calls.
  - A 12-month sales trend split by machines, service, rental and spares, with a chart/table toggle.
  - Receivables ageing, top debtors, order book by stage, fleet and cash.
  - An **8-week cash-flow forecast**: invoice due dates, open milestones, rental billing, payables and payroll on the 7th.
- **Today** gains a **People desk** (staff not marked today, leave to approve, payroll to run or finish) and a **Tenders** desk (bids due in 7 days, guarantees expiring, EMD to recover).

### Customer 360 and machine history
- A **360°** tab on every customer: orders, invoices, receivables, rentals, service calls, AMCs, equipment and oil verdicts on one screen.
- **Machine history by serial** (`/insights/machines`): build (WO, QC, test certificate), dispatch, warranty, service visits, lab results and rentals. Typing a serial in the command palette offers it.

### Report library
- **16 reports**, among them sales register, quote conversion, order book, receivables/payables ageing, collections, stock summary, purchase register, fleet utilisation, rental billing, service SLA, technician utilisation, oil results, attendance and payroll register.
- Reports with cost, rate or salary columns run only for roles allowed to see them. This is checked on the server for the screen, the Excel export and scheduled e-mails.
- **Saved views** (personal or shared by the owner) and **scheduled e-mail reports**: daily, weekly or monthly, sent as Excel and run with the permissions of the person who set them up.

### People (HR and payroll)
- **Employees**: department, bank and statutory details (PAN, UAN, ESIC), link to a login and a technician, salary structure.
  - Salary is shown only to roles with salary rights, in the UI and the API.
- **Attendance**: a month grid with a dropdown per cell; "Everyone else present today"; site days filled from technicians' service visits; holidays.
- **Leave**: CL / SL / EL / LOP with balances. Approve or reject (nobody approves their own leave).
- **Payroll**: run → approve (attendance for the month is locked) → post salary journal → record the bank transfer.
  - Calculates PF, ESI, professional tax and TDS, site allowance, overtime and other deductions.
  - **Payslip PDFs**; each employee can download their own once the payroll is approved.
  - The **bank transfer file** (Excel) has PF and ESI registers and a "check before upload" sheet for missing bank details.

### Customer portal
- Customer contacts sign in at the same address and land on `/portal`. They see only their own records:
  - quotes, invoices and payments, with PDFs;
  - rentals;
  - test certificates, lab reports and verified service reports;
  - their equipment.
- They can **raise a breakdown call**, limited to 5 an hour. It reaches the service desk with source *Portal*.
- **Settings → Customer portal**: invite a contact (temporary password shown once, sent by e-mail and optionally WhatsApp, and blanked out in the message log), turn access off (signs them out), reset the password.
- A portal session can never open staff screens or APIs.

### Messaging and notifications
- **Send by e-mail or WhatsApp** from quotations, proformas, orders, invoices, test certificates, lab reports and site reports.
  - E-mail attaches the PDF.
  - WhatsApp carries a signed link that expires in 14 days.
  - Sending marks an approved document *Sent*.
- **Settings → Messaging**: templates with placeholders, the **outbox** with delivery status and retry, provider status and a test message.
  - Providers: SMTP for e-mail, the Meta WhatsApp Cloud API, or a sandbox that only logs.
  - Failed messages retry after 2, 10 and 30 minutes.
- **Notification centre** (`/notifications`): all notifications, mark read, dismiss. Each person chooses which kinds also come by e-mail or WhatsApp.

### Print designer
- **Settings → Print formats**: one default format per group (sales, purchase, operational).
  - Set the logo, layout, colours, text size, margins, header lines, footer, bank details, signature, page numbers and a DRAFT watermark.
  - A **live PDF preview** renders a real recent document.
  - Contrast warnings appear when text or table headings would print poorly.
- Every PDF in the system uses the formats, payslips included.

### STERP import and Tally export
- The import wizard adds **opening stock**, **bill-wise receivables and payables** (they age like invoices and take receipt/payment allocations) and **employees**.
  - It **detects the file type** from its headings.
  - It **remembers column mappings** by name, e.g. "STERP export".
- **Money → Tally export**: posted vouchers plus the ledgers they use, as Tally XML, by date range and voucher type, with an audit trail.

### Tenders (optional)
- A tender register with due dates, estimate and quoted value, EMD (DD / BG / online / exempt), bank guarantee and expiry, a linked quotation and documents.
- Status flow: Preparing → Submitted → Won / Lost / Cancelled.
- Reminders 3 days before a bid is due and 15 days before a guarantee expires. A lost or cancelled tender reminds accounts to recover the EMD.

### Backups
- **Nightly `pg_dump` at 02:30**. Retention: every backup for 14 days, then one a week for 8 weeks and one a month for a year. Owners are notified if a backup fails.
- **Settings → Backups**: history, **Back up now** and download (owner only), and the restore steps (`scripts/restore.sh`).

### Jobs (Asia/Kolkata)
- `message-dispatch` (every 2 min), `backup-nightly` (02:30), `scheduled-reports` (hourly at :05), `tender-alerts` (09:10).

### Demo data
- 18 Demo employees with three months of attendance, leave (approved, rejected, pending), a paid and a draft payroll, two print formats, message templates and an outbox (one failed message), four tenders, opening payables, a scheduled report and a saved view.
- Portal login: `customer@demo.sumesh.local` / `Demo@1234` (Demo Gujarat Power Transmission Ltd).

### Tests
- Unit tests for payroll, leave, attendance, messaging, print settings, backups retention, Tally XML, reports and the cash forecast.
- Playwright `phase4.spec.ts` covers four flows:
  - Portal: invite, sign-in, isolation, and raising a call.
  - Payroll: approve, post, and download a payslip.
  - Send: record a tender and e-mail a quotation.
  - Owner: cockpit, report export, print preview and Tally export.

## Phase 3: Make + Buy + Dispatch + Money (2026-12-19)

### Make
- **BOM templates** per machine, two levels (plant → sub-assembly), with an alternate item and the consuming stage on each line. Every saved change raises an **ECN** (number, reason, line diff) and bumps the version. **Where-used** lists every BOM that consumes an item.
- **Work orders** (WO), created by hand or from a machine sales order ("Create work orders" on the SO).
  - The order BOM is copied from the template and can then be edited per order.
  - Release assigns serial numbers and notifies stores.
  - Statuses: Draft → Released → In progress → Completed → Closed, or Cancelled. A WO with materials issued cannot be cancelled.
- **MRP**: open work orders against free stock and open POs. The shortages become an indent in one click.
- **Job cards**: six stages (fabrication → machining → piping → electrical → painting → testing) on a job board. Machining and painting are outsourced by default, and any stage can be **outsourced** as job work: material goes out on a returnable gate pass and the vendor charge is recorded.
- **QC inspections** (incoming, in-process, final) against parameter lists. A failed final inspection blocks completion.
- **Test certificates** (TC) with measured values and a PDF, issued only after QC passes.
- **Job costing**: material at weighted-average cost, labour hours, job work and overhead, against the standard cost. It is visible only to roles that can see cost, in both the UI and the API.

### Buy
- **Indent → RFQ → compare → PO → GRN → bill → payment**, each converting into the next with a Chain Strip and next-best-action.
- **RFQ comparison**: vendor quotes side by side, with the lowest rate marked per line. Awarding a quote creates the PO.
- **GRN** with QC: accepted and rejected quantities. Only accepted stock enters stores.
- **Purchase bills** with a **3-way match**: PO rate × GRN accepted quantity × bill. A mismatch (rate above the PO, or quantity above what was received) holds the bill until someone with approval rights releases it.
- **Vendor payments** with **TDS** by section (194C/194J/194I/194H/194Q, with 20% when the PAN is missing), allocated FIFO or by hand.
- **Stock**:
  - Multi-location, at weighted-average cost.
  - Issue, return, transfer and adjust (physical count).
  - **Gate passes**, returnable and non-returnable, with a PDF.
  - Reorder levels and a ledger per item and location.

### Dispatch
- **Packing list → tax invoice → IRN/QR → e-way bill → delivery challan → commissioning → balance**, all on the invoice's "Dispatch & e-invoice" tab.
- **E-invoice and e-way bill** go through a GSP adapter.
  - The **sandbox** provider is offline and deterministic: the IRN is a hash of GSTIN + FY + type + number, so retries return the same IRN.
  - Failed calls retry every 20 minutes.
  - The invoice PDF prints the IRN, Ack no./date, the signed QR and the EWB number.
- An **IRN can be cancelled only within 24 hours**. After that the screen offers a **credit note** instead.
- **Credit notes** (CN): line quantity and rate, optional return to stock, linked to the invoice, with an IRN of their own.
- **Credit-limit hold**: a machine SO or TI over the customer's limit, or with an overdue invoice, needs the owner's approval before it moves on.
- Delivery challan and packing list PDFs show quantities only, no values.

### Money
- **Chart of accounts** (groups and ledgers) seeded for the business. Every posting is double-entry and is balanced inside the transaction.
- **Ledgers**:
  - Trial balance, account ledger and party ledger.
  - Day book.
  - **P&L by business line** (manufacturing, service, rental) through cost centres.
- **Journal and contra** vouchers, with party and cost centre. A cancel posts a reversal.
- **Receipts**:
  - FIFO or manual allocation to invoices.
  - TDS deducted by the customer.
  - Opened prefilled from an invoice.
- **Bank reconciliation**:
  - Upload a CSV or Excel statement; the column layout is detected.
  - **Auto-match** by amount, date and reference.
  - From the screen: confirm, match by hand, create a receipt from a line, ignore, undo, confirm all.
  - Books entries not yet in the bank are listed.
- **AR/AP ageing** (0-30/31-60/61-90/90+), **retention** receivable per invoice, and **payment reminders**: a daily job, plus a copyable draft from the ageing screen.
- **GST**:
  - GSTR-1 (B2B, B2C, CDN, HSN, document summary), GSTR-3B and TDS for any month.
  - JSON export in the portal shape, and Excel with one sheet per section.
  - Invoices still waiting for an IRN are flagged.

### Platform
- **Today** has Production, Purchase & stores, and Accounts desks; each role sees its own desk first. Approvals now include purchase documents.
- The owner cockpit shows the live open order book and receivables over 60 days.
- The **New** menu and the command palette cover every Phase 3 document, with deep links that open the create dialog. Global search finds credit notes, purchase docs, work orders (including serial numbers), test certificates, receipts, payments and gate passes.
- Jobs (Asia/Kolkata): `einvoice-retry` (every 20 min), `stock-reorder-check` (07:50), `work-order-late` (08:35), `payment-reminders` (09:40), Monday to Saturday.
- Dialogs now scroll when they are taller than the screen.
- Demo seed runs the real services end to end: BOMs with an ECN, work orders through QC and TC, purchase cycles including a held bill, invoices with IRN and EWB, receipts, a bank statement with suggestions, and GST data for the month.
- Tests: Vitest unit tests for stock, MRP, costing, 3-way match, TDS, bank matching, e-invoice and GST returns. Playwright `tests/e2e/phase3.spec.ts` covers work order release and cost hiding, the bill mismatch, and receipt → credit note → bank match → trial balance → GST export.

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
