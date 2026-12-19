const IGNORED = new Set(["updatedAt", "createdAt", "updatedById"]);

function normalise(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString();
  if (v && typeof v === "object" && "toFixed" in v && typeof (v as { toString(): string }).toString === "function") {
    // Prisma Decimal / decimal.js
    return (v as { toString(): string }).toString();
  }
  return v;
}

/** Field-level diff between two flat records: { field: [before, after] } */
export function computeDiff(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
): Record<string, [unknown, unknown]> {
  const out: Record<string, [unknown, unknown]> = {};
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  for (const k of keys) {
    if (IGNORED.has(k)) continue;
    const a = normalise(before?.[k]);
    const b = normalise(after?.[k]);
    if (JSON.stringify(a) !== JSON.stringify(b)) out[k] = [a ?? null, b ?? null];
  }
  return out;
}
