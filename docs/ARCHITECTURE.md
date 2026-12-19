# Architecture (Phase 0)

## Request flow
- **Middleware** (`middleware.ts`) redirects to `/login` when no session cookie exists. This is a convenience only, not security.
- **Every page** calls `requirePagePermission(module, action)`, which redirects to `/no-access` when the role lacks the grant.
- **Every server action** calls `requirePermission(module, action)`, which throws when the grant is missing. Inputs are parsed with shared zod schemas (`lib/schemas/*`), the same schemas react-hook-form uses on the client.
- `getCurrentUser()` (`server/session.ts`) loads the user, role, grants and hidden fields once per request (React `cache`).

## Auth
Better Auth (email + password) on Prisma. Self sign-up is **disabled**; admins create users in Settings → Users. Deactivated users cannot create sessions, and deactivating someone deletes their existing sessions. Sign-in is rate-limited to 10 attempts per minute (`AUTH_RATE_LIMIT=off` exists for automated tests only). Each sign-in is written to the audit log.

## Permissions
- Module × action grants (`Permission`), where module keys come from the nav registry (`lib/nav.ts`). One registry drives the rail, the ⌘K palette and the permission matrix.
- Field-level hiding (`HiddenField`, e.g. `Item.standardCost`). Enforce it in API payloads with `stripHiddenFields()`, and in the UI with `usePermissions().hidden()`.
- The `owner` role bypasses all checks. Role templates live in `lib/permissions.ts` and are seeded per company, then editable.

## Numbering
`NumberSeries` has one row per (company, docType, FY, branch). `nextDocNo()` increments with a single row-locked `UPDATE … lastValue + 1`; call it inside the transaction that inserts the document. Pattern tokens: `{PREFIX} {FY} {BRANCH} {SEQ}`, giving e.g. `QTN/26-27/0045`. Counters can only move forward.

## Audit
`writeAudit()` stores before/after snapshots, a field-level diff (`lib/audit-diff.ts`), user, IP and user agent. Audit rows are never updated or deleted.

## Working context
The branch and FY switcher in the top bar stores `{branchId, fyId}` in an httpOnly cookie. `getWorkingContext()` resolves it, falling back to the user's default branch and the current FY.

## Background jobs
`worker/index.ts` runs pg-boss (schema `pgboss`) and registers every job in `worker/jobs/index.ts`, with cron schedules in Asia/Kolkata. Phase 0 jobs: heartbeat, expired-session cleanup.

## Not in Phase 0 (by design)
The document engine (links, convert, status machine), the tax engine, approvals, PDFs, the S3 upload flow, e-invoicing and the AI assistant. The schema already has `Attachment` and `Notification`, and the UI patterns (chain strip, next-action bar, line grid) exist in the design system.
