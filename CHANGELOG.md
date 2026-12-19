# Changelog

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
