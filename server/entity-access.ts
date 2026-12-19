import "server-only";
import { prisma } from "./db";
import { ENTITY_MODULE } from "@/lib/entity-access";
import { docModule } from "@/lib/config";

const OWNED: Record<string, string> = {
  RentalMachine: "rentalMachine", MaintenanceJob: "maintenanceJob", RentalContract: "rentalContract", ServiceCall: "serviceCall", SiteReport: "siteReport",
  LabReport: "labReport", AmcContract: "amcContract", CustomerEquipment: "customerEquipment", Technician: "technician", ExpenseClaim: "expenseClaim",
};

/** The permission module guarding a record (sales documents resolve by their type). */
export async function moduleFor(companyId: string, entity: string, entityId: string): Promise<string | null> {
  if (entity === "SalesDoc") {
    const d = await prisma.salesDoc.findFirst({ where: { id: entityId, companyId }, select: { docType: true, kind: true } });
    return d ? docModule(d.docType, d.kind) : null;
  }
  const mod = ENTITY_MODULE[entity];
  if (!mod) return null;
  // records with their own table: make sure the id belongs to this company
  const table = OWNED[entity];
  if (table) {
    const model = (prisma as unknown as Record<string, { count: (a: object) => Promise<number> }>)[table]!;
    if (!(await model.count({ where: { id: entityId, companyId } }))) return null;
  }
  return mod;
}
