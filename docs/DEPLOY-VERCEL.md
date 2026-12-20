# Deploying on Vercel

The app runs on Vercel, but Vercel provides no database, no permanent disk and no always-on worker. You set these up once.

## 1. Database (required)
Create a hosted PostgreSQL 16 database, for example on Neon, Supabase or Vercel Postgres (Storage tab). Copy its **direct** (non-pooled) connection string, ending in `?sslmode=require`.

## 2. Environment variables (Vercel → Project → Settings → Environment Variables)
| Name | Value |
|---|---|
| `DATABASE_URL` | the connection string from step 1 |
| `BETTER_AUTH_SECRET` | 32+ random characters: `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | your public address, e.g. `https://sumeshpet.vercel.app` |
| `TZ` | `Asia/Kolkata` |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | recommended. Without them, uploads, scans and generated files are lost when the function restarts. Cloudflare R2 works. |
| `ANTHROPIC_API_KEY`, `AI_MODEL` | optional, for the Claude assistant |

Then go to **Deployments → ⋯ → Redeploy**. The build (`npm run vercel-build`) generates the Prisma client, applies migrations to the database and builds the app.

If a required variable is missing, `/login` shows a "Server set-up is not finished" page listing what to add. Only the variable names are shown, never their values.

## 3. First data
The database starts empty, so nobody can sign in yet. Load the demo company from your own computer, pointing at the hosted database:

```bash
DATABASE_URL="postgresql://…?sslmode=require" npx prisma migrate deploy
DATABASE_URL="postgresql://…?sslmode=require" npm run db:seed
```

Then sign in as `owner@demo.sumesh.local` / `Demo@1234` and change the password.
**`db:seed` wipes the company data first. Run it only on a new database.**

## 4. Background jobs
The pg-boss worker (`npm run worker`) does not run on Vercel. It handles the message outbox, scheduled reports, the owner briefing, rental auto-invoicing, AMC reminders, tender alerts and nightly backups. Run it as a small always-on service, for example on Railway, Render, Fly or any VM, with the same environment variables:

```bash
npm ci && npx prisma generate && npm run worker
```

Until the worker runs, the app itself works, but nothing is sent or generated on a schedule.

## 5. Limits on Vercel
- Backups use `pg_dump`, which is not available in Vercel functions. Use your database provider's backups (Neon and Supabase have point-in-time restore), or run backups from the worker host.
- Uploads are limited by Vercel's request size (about 4.5 MB on the Hobby plan). Bill scans and Excel imports above that need a bigger plan or a Docker deployment (`docker compose up`, see the README).
