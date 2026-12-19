import "server-only";
import { prisma } from "./db";
import { ENTITY_MODULE } from "@/lib/entity-access";
import { docModule } from "@/lib/config";

/** The permission module guarding a record (sales documents resolve by their type). */
export async function moduleFor(companyId: string, entity: string, entityId: string): Promise<string | null> {
  if (entity === "SalesDoc") {
    const d = await prisma.salesDoc.findFirst({ where: { id: entityId, companyId }, select: { docType: true, kind: true } });
    return d ? docModule(d.docType, d.kind) : null;
  }
  return ENTITY_MODULE[entity] ?? null;
}
