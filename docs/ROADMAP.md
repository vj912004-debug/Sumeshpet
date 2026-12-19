# Roadmap

| Phase | Scope | Status |
|---|---|---|
| 0 | Foundation: repo, Docker, core schema, auth, RBAC, audit, number series, Control Room shell, `/design` | ✅ Done |
| 1 | Masters (GSTIN validation, duplicate checks), document engine (numbering, status machine, links, convert, chain strip, next actions), tax engine, Lead → Quote (configurator) → Customer PO → PI → SO, approvals, PDFs, Excel import | ✅ Done |
| 2 | Rent (fleet board, Gantt, clash detection, auto invoicing) + Serve (calls, technician PWA offline, site reports, oil readings and trends, lab reports, AMC scheduler) | Next |
| 3 | Make (BOM, WO, MRP, job cards, QC, test certs, costing) + Buy (indent → PO → GRN → bill) + Dispatch (TI, e-invoice, e-way bill sandbox) + Money (accounts, bank reco, GST, P&L by business line) | |
| 4 | Platform: owner cockpit, customer portal, HR/payroll, print designer, STERP import, Tally export, notification centre, WhatsApp | |
| 5 | AI assistant (read-only tools, drafts only), bill scan, owner briefing | |

The full client brief can be stored as `docs/MASTER_PROMPT.md`.

## Open questions for the client (kept configurable)
Document sequence (PI before advance? Today every step is optional: QTN → [CPO] → [PI] → SO), whether a discount already approved on the quote should skip re-approval on the PI/SO (today each document's rules apply again), number-series formats, rental rate basis / minimum period / deposit, oil-test thresholds, approval limits, STERP export format, GSP / WhatsApp / IndiaMART / GST-verification providers.
