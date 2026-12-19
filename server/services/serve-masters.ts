import { prisma } from "../db";
import { writeAudit } from "../audit";
import { equipmentSchema, technicianSchema, type EquipmentInput, type TechnicianInput } from "@/lib/schemas/serve";
import { BusinessError, emptyToNull, type ServiceCtx } from "./types";

const toDate = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);

export async function saveEquipment(ctx: ServiceCtx, input: EquipmentInput) {
  const d = equipmentSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const customer = await tx.customer.findFirst({ where: { id: d.customerId, companyId: ctx.companyId }, include: { addresses: true } });
    if (!customer) throw new BusinessError("Customer not found.");
    if (d.siteAddressId && !customer.addresses.some((a) => a.id === d.siteAddressId)) throw new BusinessError("Pick a site of this customer.", { fieldErrors: { siteAddressId: "Not this customer's address" } });
    if (d.serialNo) {
      const dupe = await tx.customerEquipment.findFirst({ where: { companyId: ctx.companyId, serialNo: d.serialNo, isActive: true, id: d.id ? { not: d.id } : undefined } });
      if (dupe) throw new BusinessError(`Serial no. ${d.serialNo} is already registered (${dupe.name}).`, { fieldErrors: { serialNo: "Already registered" } });
    }
    const data = {
      customerId: d.customerId, siteAddressId: d.siteAddressId || null, kind: d.kind, name: d.name, serialNo: emptyToNull(d.serialNo), make: emptyToNull(d.make),
      ratingKva: d.ratingKva, voltageClass: emptyToNull(d.voltageClass), oilQtyLtr: d.oilQtyLtr, yearOfMfg: d.yearOfMfg, itemId: d.itemId || null,
      commissionedOn: toDate(d.commissionedOn), warrantyUntil: toDate(d.warrantyUntil),
    };
    if (d.id) {
      const before = await tx.customerEquipment.findFirst({ where: { id: d.id, companyId: ctx.companyId } });
      if (!before) throw new BusinessError("Equipment not found.");
      const after = await tx.customerEquipment.update({ where: { id: d.id }, data: { ...data, updatedById: ctx.user?.id } });
      await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "CustomerEquipment", entityId: after.id, label: after.name, before, after }, tx);
      return after;
    }
    const e = await tx.customerEquipment.create({ data: { ...data, companyId: ctx.companyId, createdById: ctx.user?.id } });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "CustomerEquipment", entityId: e.id, label: e.name, after: { customer: customer.name, name: e.name, serialNo: e.serialNo } }, tx);
    return e;
  });
}

export async function saveTechnician(ctx: ServiceCtx, input: TechnicianInput, opts: { canSeeCost: boolean }) {
  const d = technicianSchema.parse(input);
  if (d.userId) {
    const u = await prisma.user.findFirst({ where: { id: d.userId, companyId: ctx.companyId } });
    if (!u) throw new BusinessError("User not found.");
    const taken = await prisma.technician.findFirst({ where: { userId: d.userId, id: d.id ? { not: d.id } : undefined } });
    if (taken) throw new BusinessError(`${u.name}'s login is already linked to ${taken.name}.`, { fieldErrors: { userId: "Already linked" } });
  }
  const data = { name: d.name, phone: emptyToNull(d.phone), userId: d.userId || null, skills: d.skills.join(","), baseCity: d.baseCity, ...(opts.canSeeCost ? { dayRate: d.dayRate } : {}) };
  if (d.id) {
    const before = await prisma.technician.findFirst({ where: { id: d.id, companyId: ctx.companyId } });
    if (!before) throw new BusinessError("Technician not found.");
    const after = await prisma.technician.update({ where: { id: d.id }, data: { ...data, updatedById: ctx.user?.id } });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "Technician", entityId: after.id, label: after.name, before: { name: before.name, skills: before.skills, baseCity: before.baseCity }, after: { name: after.name, skills: after.skills, baseCity: after.baseCity } });
    return after;
  }
  const t = await prisma.technician.create({ data: { ...data, companyId: ctx.companyId, branchId: ctx.branchId, createdById: ctx.user?.id } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "Technician", entityId: t.id, label: t.name, after: { name: t.name, skills: t.skills } });
  return t;
}

export async function setTechnicianActive(ctx: ServiceCtx, id: string, isActive: boolean) {
  const t = await prisma.technician.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!t) throw new BusinessError("Technician not found.");
  await prisma.technician.update({ where: { id }, data: { isActive } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "Technician", entityId: id, label: t.name, before: { isActive: t.isActive }, after: { isActive } });
}
