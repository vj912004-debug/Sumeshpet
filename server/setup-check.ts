/**
 * Server configuration problems that would otherwise surface as a bare
 * "Application error" (for example on a fresh Vercel deploy). Names only:
 * values are never returned or shown.
 */
export type SetupProblem = { name: string; fix: string };

const onVercel = !!process.env.VERCEL;
const isLocalDb = (url: string) => /@(localhost|127\.0\.0\.1|db|postgres)(:\d+)?\//.test(url);

export function setupProblems(): SetupProblem[] {
  const out: SetupProblem[] = [];
  const secret = process.env.BETTER_AUTH_SECRET ?? "";
  if (secret.length < 32) {
    out.push({ name: "BETTER_AUTH_SECRET", fix: secret ? "Use at least 32 random characters (openssl rand -base64 32)." : "Not set. Add 32+ random characters (openssl rand -base64 32)." });
  }
  const db = process.env.DATABASE_URL ?? "";
  if (!db) out.push({ name: "DATABASE_URL", fix: "Not set. Add the connection string of a hosted PostgreSQL database (Neon, Supabase, Vercel Postgres…)." });
  else if (onVercel && isLocalDb(db)) out.push({ name: "DATABASE_URL", fix: "Points to a local database, which does not exist on Vercel. Use a hosted PostgreSQL connection string." });
  return out;
}

/** Warnings that do not stop sign-in. */
export function setupWarnings(): SetupProblem[] {
  const out: SetupProblem[] = [];
  if (onVercel && !process.env.S3_BUCKET) out.push({ name: "S3_BUCKET", fix: "Not set. On Vercel, uploaded files and PDFs are kept only temporarily until S3-compatible storage (S3, R2) is configured." });
  if (onVercel && !process.env.BETTER_AUTH_URL) out.push({ name: "BETTER_AUTH_URL", fix: "Not set; using the Vercel production URL. Set it to your public address, e.g. https://your-app.vercel.app." });
  return out;
}
