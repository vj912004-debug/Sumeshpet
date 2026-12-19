# Sumesh ERP + CRM

Cloud ERP + CRM for **Sumesh Petroleum Pvt Ltd**, covering manufacturing, service and rental of transformer oil filtration plants. It replaces STERP.

> Status: **Phase 1: Masters + Sell** (see `CHANGELOG.md`). The phase plan is in `docs/ROADMAP.md`.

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

Sign in as `owner@demo.sumesh.local` / `Demo@1234`. Other roles use the same password: `sales@`, `production@`, `stores@`, `purchase@`, `qc@`, `service@`, `technician@`, `rental@`, `accounts@`, `viewer@` (all `@demo.sumesh.local`).

## Try the sell flow (demo data)

1. Sign in as `sales@…`, open **Sell → Customers**, pick *Demo Steel Works Ltd* and click **New quotation**.
2. Pick a model (or **Configure machine**), give 9% discount, then **Save & submit**. The quote waits for the owner.
3. Sign in as `owner@…`. The quote is on **Today**; open it and click **Approve**.
4. Back as sales: **Convert to proforma** → **Save & submit**, then **Convert to sales order**. The chain strip shows every linked document; **PDF** prints any of them.
5. **Settings → Import** loads customers/items/vendors from Excel (download the template first).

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
app/          routes: (auth)/login, (app)/today, sell/*, buy/items|vendors, settings/*, design, [...slug] (later phases), api/{auth,docs,attachments,import}
components/   ui/ (design system), shell/ (rail, top bar, ⌘K, split view), theme/
lib/          pure domain logic: format (INR/IST), fy, number-series, gstin, tax, conversions, doc-status, approvals, configurator, import, permissions, nav, schemas
server/       db, auth, session/permission guards, audit, number series, services (business logic), actions (thin wrappers), queries (page loaders), pdf, storage
prisma/       schema, migrations, seed
worker/       pg-boss worker + job registry
tests/        unit/ (vitest), e2e/ (playwright)
docs/         architecture, conventions, design, roadmap
```
