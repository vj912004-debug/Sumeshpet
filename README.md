# Sumesh ERP + CRM

Cloud ERP + CRM for **Sumesh Petroleum Pvt Ltd**, covering manufacturing, service and rental of transformer oil filtration plants. It replaces STERP.

> Status: **Phase 5: AI** (see `CHANGELOG.md`). The phase plan is in `docs/ROADMAP.md`.

## Quick start (local)

Requirements: Node 22, PostgreSQL 16.

```bash
cp .env.example .env          # set DATABASE_URL and BETTER_AUTH_SECRET
npm install
npx prisma migrate deploy
npm run db:seed               # demo data (wipes existing demo data)
npm run dev                   # http://localhost:3000
npm run worker                # background jobs (separate terminal)
```

Sign in as `owner@demo.sumesh.local` / `Demo@1234`. Other roles use the same password: `sales@`, `production@`, `stores@`, `purchase@`, `qc@`, `service@`, `technician@`, `rental@`, `accounts@`, `viewer@` (all `@demo.sumesh.local`). The customer portal login is `customer@demo.sumesh.local`.

## Try the sell flow (demo data)

1. Sign in as `sales@…`, open **Sell → Customers**, pick *Demo Steel Works Ltd* and click **New quotation**.
2. Pick a model (or **Configure machine**), give 9% discount, then **Save & submit**. The quote waits for the owner.
3. Sign in as `owner@…`. The quote is on **Today**; open it and click **Approve**.
4. Back as sales: **Convert to proforma** → **Save & submit**, then **Convert to sales order**. The chain strip shows every linked document; **PDF** prints any of them.
5. **Settings → Import** loads customers/items/vendors from Excel (download the template first).

## Try rent and serve (demo data)

1. **Rent**: sign in as `rental@…`. **Rent → Contracts → New**: pick a customer and dates, then pick *SP-RF-2102*. The clash message names the next free date. Switch to a free machine, **Save draft**, **Confirm & book machines**, then **Dispatch** (tick the pre-dispatch checklist). **Rent → Timeline** shows the hire; drag its end to extend. **Rent → Billing** drafts the month's invoices.
2. **Serve**: sign in as `service@…`. **Serve → Service calls → Log call**, then **Schedule a visit**: the best free technician is suggested.
3. **Technician app**: on a phone (or a narrow window) sign in as `technician@…` and open `/tech`. Start a job, turn the network off, fill the wizard and submit. The report waits in the outbox and is filed when you are back online.
4. As `service@…`, **Serve → Site reports → Verify report**. Oil trends are under **Serve → Equipment**; scan a QR sticker (or open `/q/<token>`) to raise a request without signing in.

## Try the platform (demo data)

1. **Owner**: open **Insights → Owner cockpit** for KPIs, the sales trend and the 8-week cash forecast. **Insights → Reports** runs, saves, exports and schedules any report.
2. **Portal**: sign in as `customer@…`. You see only Demo Gujarat Power's documents, rentals and certificates; **Service → Raise a call** reaches the service desk. As owner, **Settings → Customer portal → Invite contact** creates more logins.
3. **Payroll**: as owner, **People → Payroll**, open the draft run, **Approve**, **Post salary journal**, **Record payment**, then download the bank file and payslips.
4. **Send**: open an approved quotation and click **Send**: e-mail attaches the PDF, WhatsApp sends a 14-day link. Everything sent is in **Settings → Messaging → Outbox**.
5. **Print formats**, **Backups**, **Money → Tally export** and **Sell → Tenders** are in the menu; the command palette (Ctrl K) finds all of them.

## Try the AI assistant (demo data)
- Press **Alt+A** (or the assistant button in the top bar) and ask "Which machines are free next week?", "अगले हफ्ते कौन सी मशीन खाली है?" or "Draft a quote for a 6000 LPH double-stage plant for Demo Steel Works".
- Sign in as `sales@` and ask who owes money: the assistant says the role has no access.
- **Purchase bills → Scan bill**: upload a bill PDF; review the vendor, invoice and lines; save a draft bill.
- **Quotations → From enquiry**: paste a customer e-mail to get a draft quotation with a covering letter.
- **Insights → Owner briefing** and **Settings → AI assistant** (the log of every question and tool call).
- Set `ANTHROPIC_API_KEY` and `AI_MODEL` to use Claude. Without them, the offline sandbox answers common questions with fixed rules.

## Docker

```bash
cp .env.example .env
docker compose up -d --build
docker compose run --rm seed   # optional demo data
```

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run typecheck` | TypeScript strict check |
| `npm test` | Vitest unit tests (domain logic) |
| `npm run e2e` | Playwright tests (run `npm run build` first; needs a seeded DB) |
| `npm run db:migrate` | Create/apply a migration in development |
| `npm run db:seed` | Load demo data |
| `npm run worker` | pg-boss worker (scheduled jobs) |
| `scripts/backup.sh` / `restore.sh` | pg_dump backup (14-day retention) and restore |

## Layout

```
app/          routes: (auth)/login, (app)/today, sell/*, rent/*, serve/*, buy/items|vendors, settings/*, design, [...slug] (later phases), tech (technician PWA), q/[token] (public QR), api/{auth,docs,attachments,import,rent,serve,tech,public}
components/   ui/ (design system), shell/ (rail, top bar, ⌘K, split view), theme/
lib/          pure domain logic: format (INR/IST), fy, number-series, gstin, tax, conversions, doc-status, approvals, configurator, import, permissions, nav, schemas, availability, rental billing, oil, sla, amc, tech-suggest, tech-outbox
server/       db, auth, session/permission guards, audit, number series, services (business logic), actions (thin wrappers), queries (page loaders), pdf, storage
prisma/       schema, migrations, seed
worker/       pg-boss worker + job registry
tests/        unit/ (vitest), e2e/ (playwright)
docs/         architecture, conventions, design, roadmap
```
