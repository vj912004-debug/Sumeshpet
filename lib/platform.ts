import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

/** Backups and shareable document links (pure, node-only helpers). */

const BACKUP_RE = /^sumesh_erp_(\d{8})_(\d{4})\.dump$/;

export function backupFileName(now: Date): string {
  const ist = new Date(now.getTime() + 330 * 60000).toISOString();
  return `sumesh_erp_${ist.slice(0, 10).replace(/-/g, "")}_${ist.slice(11, 16).replace(":", "")}.dump`;
}

/**
 * Which backups to delete. Keep every backup of the last `daily` days, then one
 * per ISO week for `weekly` weeks, then one per month for `monthly` months.
 */
export function backupsToPrune(files: string[], now: Date, keep = { daily: 14, weekly: 8, monthly: 12 }): string[] {
  const dated = files.map((f) => {
    const m = f.match(BACKUP_RE);
    return m ? { f, t: Date.UTC(+m[1]!.slice(0, 4), +m[1]!.slice(4, 6) - 1, +m[1]!.slice(6, 8), +m[2]!.slice(0, 2), +m[2]!.slice(2)) - 330 * 60000 } : null;
  }).filter((x): x is { f: string; t: number } => !!x).sort((a, b) => b.t - a.t);
  const keepSet = new Set<string>();
  const seenWeek = new Set<string>(), seenMonth = new Set<string>();
  for (const { f, t } of dated) {
    const ageDays = (now.getTime() - t) / 86400000;
    const d = new Date(t + 330 * 60000);
    const week = `${d.getUTCFullYear()}-${Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / 604800000)}`;
    const month = d.toISOString().slice(0, 7);
    if (ageDays <= keep.daily) keepSet.add(f);
    else if (ageDays <= keep.daily + keep.weekly * 7 && !seenWeek.has(week)) { keepSet.add(f); seenWeek.add(week); }
    else if (ageDays <= keep.daily + keep.weekly * 7 + keep.monthly * 31 && !seenMonth.has(month)) { keepSet.add(f); seenMonth.add(month); }
  }
  return dated.filter((x) => !keepSet.has(x.f)).map((x) => x.f);
}

export const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);

/**
 * Signed, expiring link token for a document PDF shared on WhatsApp or e-mail:
 * "<kind>.<id>.<expiry epoch s>.<hmac>". No database lookup is needed to verify it.
 */
export function signShareToken(secret: string, kind: string, id: string, expiresAt: Date): string {
  const exp = Math.floor(expiresAt.getTime() / 1000);
  const body = `${kind}.${id}.${exp}`;
  const mac = createHmac("sha256", secret).update(body).digest("base64url").slice(0, 32);
  return `${body}.${mac}`;
}

export function verifyShareToken(secret: string, token: string, now = new Date()): { kind: string; id: string } | null {
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [kind, id, exp, mac] = parts as [string, string, string, string];
  if (!/^[a-z]+$/.test(kind) || !/^[a-z0-9]+$/i.test(id) || !/^\d+$/.test(exp)) return null;
  const want = createHmac("sha256", secret).update(`${kind}.${id}.${exp}`).digest("base64url").slice(0, 32);
  const a = Buffer.from(mac), b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (Number(exp) * 1000 < now.getTime()) return null;
  return { kind, id };
}

/** Temporary password for a portal invitation: 12 chars, no look-alike characters. */
export function tempPassword(rand: (n: number) => number = (n) => randomInt(n)): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789", "@#%*"];
  const all = sets.join("");
  const chars = sets.map((s) => s[rand(s.length)]!);
  while (chars.length < 12) chars.push(all[rand(all.length)]!);
  for (let i = chars.length - 1; i > 0; i--) { const j = rand(i + 1); [chars[i], chars[j]] = [chars[j]!, chars[i]!]; }
  return chars.join("");
}
