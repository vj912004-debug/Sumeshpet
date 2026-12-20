# Roadmap

| Phase | Scope | Status |
|---|---|---|
| 0 | Foundation: repo, Docker, core schema, auth, RBAC, audit, number series, Control Room shell, `/design` | ✅ Done |
| 1 | Masters (GSTIN validation, duplicate checks), document engine (numbering, status machine, links, convert, chain strip, next actions), tax engine, Lead → Quote (configurator) → Customer PO → PI → SO, approvals, PDFs, Excel import | ✅ Done |
| 2 | Rent (fleet board, Gantt, clash detection, auto invoicing) + Serve (calls, technician PWA offline, site reports, oil readings and trends, lab reports, AMC scheduler) | ✅ Done |
| 3 | Make (BOM, WO, MRP, job cards, QC, test certs, costing) + Buy (indent → PO → GRN → bill) + Dispatch (TI, e-invoice, e-way bill sandbox) + Money (accounts, bank reco, GST, P&L by business line) | ✅ Done |
| 4 | Platform: owner cockpit, Customer 360, report library + scheduled reports, customer portal, HR/payroll, print designer, STERP import, Tally export, notification centre, e-mail/WhatsApp, tenders, backups | ✅ Done |
| 5 | AI assistant (read-only tools, drafts only, EN/HI/GU), enquiry → draft quote, vendor bill scan → draft bill, owner briefing, AI audit log | ✅ Done |

The full client brief can be stored as `docs/MASTER_PROMPT.md`.

## Open questions for the client (kept configurable)
Document sequence (PI before advance? Today every step is optional: QTN → [CPO] → [PI] → SO), number-series formats, rental rate basis / minimum period / deposit, oil-test thresholds, approval limits, STERP export format, GSP / WhatsApp / IndiaMART / GST-verification providers.
