import "server-only";
import { prisma } from "../db";
import { asIso, addDays, todayIst } from "@/lib/dates";
import { loadOilParams } from "../services/oil";
import type { CurrentUser } from "../session";
import { can } from "@/lib/permissions";

export type TechJob = {
  id: string; docNo: string; status: string; plannedDate: string; plannedDays: number; instructions: string | null; startedAt: string | null;
  kit: { description: string; qty: string }[]; crew: string[]; lead: boolean;
  call: { id: string; docNo: string; kind: string; priority: string; description: string; customerName: string; siteLabel: string | null; contactName: string | null; contactPhone: string | null; coverage: string; responseDueAt: string };
  equipment: { id: string; name: string; serial: string | null; kind: string; ratingKva: string | null; oilQtyLtr: number | null; oilVerdict: string | null; oilAlert: string | null; last: Record<string, string> | null }[];
};
export type TechPayload = { technician: { id: string; name: string } | null; jobs: TechJob[]; params: { code: string; name: string; unit: string; direction: string; warnLimit: string | null; failLimit: string }[]; at: string };

/** Jobs for the technician app: the user's planned and running visits from 7 days back to 30 days ahead. */
export async function loadTechJobs(user: CurrentUser): Promise<TechPayload> {
  const tech = await prisma.technician.findFirst({ where: { companyId: user.companyId, userId: user.id, isActive: true } });
  const seeAll = !tech && can(user.permissions, "serve.schedule", "edit");
  const params = (await loadOilParams(prisma, user.companyId)).map((p) => ({ code: p.code, name: p.name, unit: p.unit, direction: p.direction, warnLimit: p.warnLimit ?? null, failLimit: p.failLimit }));
  if (!tech && !seeAll) return { technician: null, jobs: [], params, at: new Date().toISOString() };
  const from = new Date(`${addDays(todayIst(), -7)}T00:00:00Z`);
  const to = new Date(`${addDays(todayIst(), 30)}T00:00:00Z`);
  const visits = await prisma.serviceVisit.findMany({
    where: { companyId: user.companyId, status: { in: ["PLANNED", "IN_PROGRESS"] }, plannedDate: { gte: from, lte: to }, ...(tech ? { OR: [{ leadTechnicianId: tech.id }, { technicianIds: { has: tech.id } }] } : {}) },
    include: { call: true },
    orderBy: { plannedDate: "asc" },
    take: 60,
  });
  const techIds = [...new Set(visits.flatMap((v) => [v.leadTechnicianId, ...v.technicianIds]))];
  const names = new Map((await prisma.technician.findMany({ where: { id: { in: techIds } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
  const custIds = [...new Set(visits.map((v) => v.call.customerId))];
  const equipment = await prisma.customerEquipment.findMany({ where: { customerId: { in: custIds }, isActive: true }, orderBy: { name: "asc" } });
  const lastReadings = equipment.length
    ? await prisma.oilReading.findMany({ where: { equipmentId: { in: equipment.map((e) => e.id) } }, orderBy: { takenAt: "desc" }, distinct: ["equipmentId"] })
    : [];
  const lastBy = new Map(lastReadings.map((r) => [r.equipmentId, r.values as Record<string, string>]));
  const jobs: TechJob[] = visits.map((v) => {
    const eqs = equipment.filter((e) => e.customerId === v.call.customerId && (v.call.equipmentId ? e.id === v.call.equipmentId : !v.call.siteAddressId || !e.siteAddressId || e.siteAddressId === v.call.siteAddressId));
    return {
      id: v.id, docNo: v.docNo, status: v.status, plannedDate: asIso(v.plannedDate)!, plannedDays: v.plannedDays, instructions: v.instructions, startedAt: v.startedAt?.toISOString() ?? null,
      kit: ((v.kit as { description: string; qty: string }[] | null) ?? []).map((k) => ({ description: k.description, qty: k.qty })),
      crew: [v.leadTechnicianId, ...v.technicianIds].map((id) => names.get(id) ?? "—"), lead: !tech || v.leadTechnicianId === tech.id,
      call: { id: v.call.id, docNo: v.call.docNo, kind: v.call.kind, priority: v.call.priority, description: v.call.description, customerName: v.call.customerName, siteLabel: v.call.siteLabel, contactName: v.call.contactName, contactPhone: v.call.contactPhone, coverage: v.call.coverage, responseDueAt: v.call.responseDueAt.toISOString() },
      equipment: eqs.map((e) => ({ id: e.id, name: e.name, serial: e.serialNo, kind: e.kind, ratingKva: e.ratingKva?.toString() ?? null, oilQtyLtr: e.oilQtyLtr, oilVerdict: e.oilVerdict, oilAlert: e.oilAlert, last: lastBy.get(e.id) ?? null })),
    };
  });
  return { technician: tech ? { id: tech.id, name: tech.name } : null, jobs, params, at: new Date().toISOString() };
}

/** May this user file the report / mark arrival for this visit? */
export async function canWorkOnVisit(user: CurrentUser, visitId: string): Promise<boolean> {
  const v = await prisma.serviceVisit.findFirst({ where: { id: visitId, companyId: user.companyId } });
  if (!v) return false;
  if (can(user.permissions, "serve.schedule", "edit")) return true;
  const tech = await prisma.technician.findFirst({ where: { companyId: user.companyId, userId: user.id } });
  return !!tech && (v.leadTechnicianId === tech.id || v.technicianIds.includes(tech.id));
}
