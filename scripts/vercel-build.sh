#!/usr/bin/env bash
# Vercel build: generate the Prisma client (Vercel caches node_modules), apply
# pending migrations to the hosted database, then build Next.js.
set -euo pipefail
npx prisma generate
if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "⚠ DATABASE_URL is not set: skipping migrations. The app will show a set-up page until it is set."
elif [[ "$DATABASE_URL" =~ @(localhost|127\.0\.0\.1)(:[0-9]+)?/ ]]; then
  echo "⚠ DATABASE_URL points to localhost: skipping migrations. Use a hosted PostgreSQL URL on Vercel."
else
  npx prisma migrate deploy
fi
npx next build
