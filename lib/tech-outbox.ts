/**
 * Technician app outbox rules (pure, unit-tested). Items queue on the phone and
 * replay to /api/tech/sync; the server is idempotent on the report's clientId.
 */
export type OutboxItem =
  | { id: string; type: "arrive"; visitId: string; at: string; createdAt: string; tries?: number; error?: string | null; failed?: boolean }
  | { id: string; type: "report"; visitId: string; payload: Record<string, unknown>; createdAt: string; tries?: number; error?: string | null; failed?: boolean; docNo?: string };

export type SyncResult = { id: string; ok: boolean; error?: string; docNo?: string; duplicate?: boolean; retry?: boolean };

/** What to send next: pending items oldest first, arrivals before reports of the same visit, one report per request (photos are large). */
export function nextBatch(items: OutboxItem[], max = 10): OutboxItem[] {
  const pending = items.filter((i) => !i.failed).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const out: OutboxItem[] = [];
  for (const it of pending) {
    if (out.length >= max) break;
    if (it.type === "report") {
      if (out.some((o) => o.type === "report")) continue;
      // an arrival for the same visit still waiting goes first
      const arrive = pending.find((p) => p.type === "arrive" && p.visitId === it.visitId);
      if (arrive && !out.includes(arrive)) continue;
    }
    out.push(it);
  }
  return out;
}

/**
 * Apply the server's answers. Accepted items leave the outbox; server errors stay
 * for retry; business errors (e.g. "already filed") are kept but marked failed so
 * the technician sees them and nothing is lost silently. Returns the filed reports.
 */
export function applyResults(items: OutboxItem[], results: SyncResult[]): { items: OutboxItem[]; filed: { visitId: string; docNo: string }[]; failed: OutboxItem[] } {
  const byId = new Map(results.map((r) => [r.id, r]));
  const filed: { visitId: string; docNo: string }[] = [];
  const kept: OutboxItem[] = [];
  const failed: OutboxItem[] = [];
  for (const it of items) {
    const r = byId.get(it.id);
    if (!r) { kept.push(it); continue; }
    if (r.ok) {
      if (it.type === "report" && r.docNo) filed.push({ visitId: it.visitId, docNo: r.docNo });
      continue;
    }
    // an arrival for a visit that already moved on is harmless: drop it
    if (it.type === "arrive" && !r.retry) continue;
    const next = { ...it, tries: (it.tries ?? 0) + 1, error: r.error ?? "Could not sync", failed: !r.retry } as OutboxItem;
    kept.push(next);
    if (next.failed) failed.push(next);
  }
  return { items: kept, filed, failed };
}

/** Hours on site from arrival to completion, rounded to the half hour, at least 0.5. */
export function hoursBetween(fromIso: string, toIso: string): string {
  const h = (new Date(toIso).getTime() - new Date(fromIso).getTime()) / 3600000;
  if (!(h > 0)) return "0.5";
  return String(Math.max(0.5, Math.round(h * 2) / 2));
}

/** Scale an image so its longest side is at most `max` pixels. */
export function fitWithin(w: number, h: number, max = 1280): { w: number; h: number } {
  if (w <= max && h <= max) return { w, h };
  const k = max / Math.max(w, h);
  return { w: Math.round(w * k), h: Math.round(h * k) };
}
