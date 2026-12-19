import "server-only";
import { prisma } from "../db";
import { SIMPLE_MASTERS, type SimpleMasterKey } from "@/lib/simple-masters";

export type SimpleRow = Record<string, string | number | boolean | null> & { id: string; isActive: boolean };

export async function loadSimpleMaster(companyId: string, key: SimpleMasterKey): Promise<SimpleRow[]> {
  const def = SIMPLE_MASTERS[key];
  const model = (prisma as unknown as Record<string, { findMany: (a: object) => Promise<Record<string, unknown>[]> }>)[def.model]!;
  const rows = await model.findMany({ where: { companyId }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => {
    const out: SimpleRow = { id: String(r.id), isActive: Boolean(r.isActive ?? true) };
    for (const f of def.fields) {
      const v = r[f.name];
      out[f.name] = v === null || v === undefined ? null : typeof v === "object" ? String(v) : (v as string | number | boolean);
    }
    return out;
  });
}
