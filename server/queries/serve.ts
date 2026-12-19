import "server-only";
import Decimal from "decimal.js";
import { prisma } from "../db";
import { can, isFieldHidden } from "@/lib/permissions";
import { addDays, asIso, todayIst } from "@/lib/dates";
import { slaState, type SlaState } from "@/lib/sla";
import type { OilParam } from "@/lib/oil";
import { getChain } from "../services/chain";
import { amcBillingStatus } from "../services/amc";
import { loadOilParams } from "../services/oil";
import { technicianBusy } from "../services/service-calls";
import { loadExtras } from "./record";
import type { CurrentUser } from "../session";

const d = (x: Date | null | undefined) => asIso(x) ?? null;
const t = (x: Date | null | undefined) => x?.toISOString() ?? null;
const s = (x: Decimal.Value | null | undefined) => (x == null ? "0" : new Decimal(x.toString()).toFixed(2));
const cityOf = (j: unknown) => ((j ?? {}) as { city?: string }).city ?? "";
const addrText = (a: { line1?: string | null; city?: string | null; state?: string | null; pincode?: string | null } | null | undefined) => (a ? [a.line1, a.city, a.state && `${a.state} ${a.pincode ?? ""}`].filter(Boolean).join(", ") : "");

/** Customers with addresses and contacts, for the call / AMC / lab / equipment forms. */
export async function loadCustomerPick(user: CurrentUser) {
  const customers = await prisma.customer.findMany({ where: { companyId: user.companyId, isActive: true }, include: { addresses: { where: { isActive: true } }, contacts: { where: { isActive: true } } }, orderBy: { name: "asc" } });
  return customers.map((c) => ({
    id: c.id, name: c.name, code: c.code,
    addresses: c.addresses.map((a) => ({ id: a.id, label: a.label, kind: a.kind, city: a.city, stateCode: a.stateCode, isDefaultBilling: a.isDefaultBilling, isDefaultShipping: a.isDefaultShipping })),
    contacts: c.contacts.map((p) => ({ id: p.id, name: p.name, phone: p.phone ?? "", isPrimary: p.isPrimary })),
  }));
}
export type CustomerPick = Awaited<ReturnType<typeof loadCustomerPick>>;

export async function loadEquipmentPick(user: CurrentUser) {
  const eq = await prisma.customerEquipment.findMany({ where: { companyId: user.companyId, isActive: true }, select: { id: true, customerId: true, name: true, serialNo: true, siteAddressId: true, kind: true }, orderBy: { name: "asc" } });
  return eq.map((e) => ({ id: e.id, customerId: e.customerId, name: e.name, serialNo: e.serialNo ?? "", siteAddressId: e.siteAddressId, kind: e.kind }));
}
export type EquipmentPick = Awaited<ReturnType<typeof loadEquipmentPick>>;

/** Rental machines currently on hire, with the hirer (for breakdown calls on rented machines). */
export async function loadOnHirePick(user: CurrentUser) {
  const lines = await prisma.rentalContractLine.findMany({ where: { status: "DISPATCHED", contract: { companyId: user.companyId } }, include: { machine: { select: { id: true, code: true, name: true } }, contract: { select: { customerId: true, docNo: true, siteAddressId: true } } } });
  return lines.map((l) => ({ id: l.machine.id, code: l.machine.code, name: l.machine.name, customerId: l.contract.customerId, contractNo: l.contract.docNo, siteAddressId: l.contract.siteAddressId }));
}
export type OnHirePick = Awaited<ReturnType<typeof loadOnHirePick>>;

export async function loadTechnicians(user: CurrentUser, includeInactive = false) {
  const hideRate = isFieldHidden(user.permissions, "Technician", "dayRate");
  const [techs, users] = await Promise.all([
    prisma.technician.findMany({ where: { companyId: user.companyId, ...(includeInactive ? {} : { isActive: true }) }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ where: { companyId: user.companyId, isActive: true }, select: { id: true, name: true } }),
  ]);
  const uname = new Map(users.map((u) => [u.id, u.name]));
  return techs.map((x) => ({
    id: x.id, name: x.name, phone: x.phone ?? "", userId: x.userId, userName: x.userId ? (uname.get(x.userId) ?? "") : "", skills: x.skills.split(",").map((k) => k.trim()).filter(Boolean),
    baseCity: x.baseCity, isActive: x.isActive, dayRate: hideRate ? null : s(x.dayRate),
  }));
}
export type TechRow = Awaited<ReturnType<typeof loadTechnicians>>[number];

// ── Calls ─────────────────────────────────────────────────────

function sla(c: { reportedAt: Date; responseDueAt: Date; resolutionDueAt: Date; respondedAt: Date | null; resolvedAt: Date | null; status: string }, now = new Date()) {
  const cancelled = c.status === "CANCELLED";
  const response: SlaState | null = cancelled ? null : slaState(c.reportedAt, c.responseDueAt, c.respondedAt, now);
  const resolution: SlaState | null = cancelled ? null : slaState(c.reportedAt, c.resolutionDueAt, c.resolvedAt, now);
  const worst: SlaState | null = [response, resolution].includes("BREACHED") ? "BREACHED" : [response, resolution].includes("AT_RISK") ? "AT_RISK" : [response, resolution].includes("MISSED") ? "MISSED" : null;
  return { response, resolution, worst };
}

export type CallRow = {
  id: string; docNo: string; reportedAt: string; customerName: string; siteCity: string; kind: string; priority: string; status: string; coverage: string; source: string;
  subject: string; nextVisit: string | null; technician: string; sla: SlaState | null; responseDueAt: string; resolutionDueAt: string;
};

export async function loadCalls(user: CurrentUser): Promise<CallRow[]> {
  const since = new Date(Date.now() - 365 * 86400000);
  const [calls, techs, rms] = await Promise.all([
    prisma.serviceCall.findMany({
      where: { companyId: user.companyId, OR: [{ status: { in: ["OPEN", "SCHEDULED", "IN_PROGRESS", "COMPLETED"] } }, { reportedAt: { gte: since } }] },
      include: { equipment: { select: { name: true } }, visits: { where: { status: { not: "CANCELLED" } }, orderBy: { plannedDate: "desc" }, select: { plannedDate: true, leadTechnicianId: true } } },
      orderBy: { reportedAt: "desc" }, take: 1000,
    }),
    prisma.technician.findMany({ where: { companyId: user.companyId }, select: { id: true, name: true } }),
    prisma.rentalMachine.findMany({ where: { companyId: user.companyId }, select: { id: true, code: true } }),
  ]);
  const tname = new Map(techs.map((x) => [x.id, x.name]));
  const rcode = new Map(rms.map((x) => [x.id, x.code]));
  return calls.map((c) => {
    const v = c.visits[0];
    return {
      id: c.id, docNo: c.docNo, reportedAt: c.reportedAt.toISOString(), customerName: c.customerName, siteCity: c.siteCity ?? "", kind: c.kind, priority: c.priority, status: c.status,
      coverage: c.coverage, source: c.source, subject: c.equipment?.name ?? (c.rentalMachineId ? `Rental ${rcode.get(c.rentalMachineId) ?? ""}` : c.description.slice(0, 60)),
      nextVisit: v ? d(v.plannedDate) : null, technician: v ? (tname.get(v.leadTechnicianId) ?? "") : "", sla: sla(c).worst,
      responseDueAt: c.responseDueAt.toISOString(), resolutionDueAt: c.resolutionDueAt.toISOString(),
    };
  });
}

export async function loadCall(user: CurrentUser, id: string) {
  const c = await prisma.serviceCall.findFirst({
    where: { id, companyId: user.companyId },
    include: {
      equipment: true,
      visits: { orderBy: { plannedDate: "asc" }, include: { report: { select: { id: true, docNo: true, status: true, hoursWorked: true, completedAt: true } } } },
    },
  });
  if (!c) return null;
  const today = todayIst();
  const [chain, techs, busy, extras, rm, amc, labs, reading, history] = await Promise.all([
    getChain(c.id),
    loadTechnicians(user),
    technicianBusy(prisma, user.companyId, today, addDays(today, 60)),
    loadExtras(user.companyId, "ServiceCall", [c.id], 200, user.permissions),
    c.rentalMachineId ? prisma.rentalMachine.findUnique({ where: { id: c.rentalMachineId }, select: { code: true, name: true } }) : null,
    c.amcContractId ? prisma.amcContract.findUnique({ where: { id: c.amcContractId }, select: { id: true, docNo: true, endDate: true } }) : null,
    prisma.labReport.findMany({ where: { companyId: user.companyId, callId: c.id }, select: { id: true, docNo: true, status: true, verdict: true } }),
    c.equipmentId ? prisma.oilReading.findFirst({ where: { equipmentId: c.equipmentId }, orderBy: { takenAt: "desc" } }) : null,
    c.equipmentId ? prisma.serviceCall.findMany({ where: { equipmentId: c.equipmentId, id: { not: c.id } }, orderBy: { reportedAt: "desc" }, take: 6, select: { id: true, docNo: true, reportedAt: true, kind: true, status: true } }) : [],
  ]);
  const tname = new Map(techs.map((x) => [x.id, x.name]));
  const invoice = chain.find((x) => x.type === "TI" && x.status !== "CANCELLED");
  const quote = chain.find((x) => x.type === "QTN" && x.status !== "CANCELLED");
  const states = sla(c);
  return {
    call: {
      id: c.id, docNo: c.docNo, status: c.status, kind: c.kind, priority: c.priority, source: c.source, coverage: c.coverage, reportedAt: c.reportedAt.toISOString(),
      customerId: c.customerId, customerName: c.customerName, siteLabel: c.siteLabel ?? "", siteCity: c.siteCity ?? "", contactName: c.contactName ?? "", contactPhone: c.contactPhone ?? "",
      description: c.description, reportedBy: c.reportedBy ?? "", resolution: c.resolution ?? "", cancelledReason: c.cancelledReason ?? "",
      responseDueAt: c.responseDueAt.toISOString(), resolutionDueAt: c.resolutionDueAt.toISOString(), respondedAt: t(c.respondedAt), resolvedAt: t(c.resolvedAt), closedAt: t(c.closedAt),
      sla: states,
      equipment: c.equipment ? { id: c.equipment.id, name: c.equipment.name, serialNo: c.equipment.serialNo ?? "", warrantyUntil: d(c.equipment.warrantyUntil), oilVerdict: c.equipment.oilVerdict, oilAlert: c.equipment.oilAlert ?? "" } : null,
      rentalMachine: rm ? { id: c.rentalMachineId!, code: rm.code, name: rm.name, contractId: c.rentalContractId } : null,
      amc: amc ? { id: amc.id, docNo: amc.docNo, endDate: d(amc.endDate)! } : null,
    },
    visits: c.visits.map((v) => ({
      id: v.id, docNo: v.docNo, plannedDate: d(v.plannedDate)!, plannedDays: v.plannedDays, status: v.status, lead: tname.get(v.leadTechnicianId) ?? "", crew: v.technicianIds.map((x) => tname.get(x) ?? "").filter(Boolean),
      instructions: v.instructions ?? "", kit: (Array.isArray(v.kit) ? v.kit : []) as { description: string; qty: string }[],
      report: v.report ? { id: v.report.id, docNo: v.report.docNo, status: v.report.status, hours: v.report.hoursWorked.toString(), completedAt: v.report.completedAt.toISOString() } : null,
    })),
    labs: labs.map((l) => ({ ...l })),
    lastReading: reading ? { takenAt: reading.takenAt.toISOString(), stage: reading.stage, verdict: reading.verdict, flags: reading.flags ?? "" } : null,
    history: history.map((h) => ({ id: h.id, docNo: h.docNo, reportedAt: h.reportedAt.toISOString(), kind: h.kind, status: h.status })),
    chain,
    invoice: invoice ? { id: invoice.id, docNo: invoice.docNo } : null,
    quote: quote ? { id: quote.id, docNo: quote.docNo } : null,
    techs: techs.map((x) => ({ id: x.id, name: x.name, skills: x.skills, baseCity: x.baseCity })),
    busy: busy.map(({ technicianId, from, to, label }) => ({ technicianId, from, to, label })),
    perms: {
      edit: can(user.permissions, "serve.call", "edit"), cancel: can(user.permissions, "serve.call", "cancel"), schedule: can(user.permissions, "serve.schedule", "edit") || can(user.permissions, "serve.call", "edit"),
      quote: can(user.permissions, "sell.quotation", "create"), invoice: can(user.permissions, "serve.call", "create"), verify: can(user.permissions, "serve.site-report", "approve"),
    },
    extras,
  };
}
export type CallDetail = NonNullable<Awaited<ReturnType<typeof loadCall>>>;

// ── Schedule ──────────────────────────────────────────────────

export async function loadSchedule(user: CurrentUser, from: string, days = 14) {
  const to = addDays(from, days - 1);
  const [techs, visits, openCalls, users] = await Promise.all([
    loadTechnicians(user, true),
    prisma.serviceVisit.findMany({
      where: { companyId: user.companyId, status: { not: "CANCELLED" }, plannedDate: { lte: new Date(`${to}T00:00:00Z`), gte: new Date(`${addDays(from, -60)}T00:00:00Z`) } },
      include: { call: { select: { id: true, docNo: true, customerName: true, siteCity: true, kind: true, priority: true } } },
    }),
    prisma.serviceCall.findMany({ where: { companyId: user.companyId, status: "OPEN" }, orderBy: [{ responseDueAt: "asc" }], take: 30, select: { id: true, docNo: true, customerName: true, siteCity: true, kind: true, priority: true, responseDueAt: true } }),
    prisma.user.findMany({ where: { companyId: user.companyId, isActive: true }, select: { id: true, name: true, role: { select: { key: true } } }, orderBy: { name: "asc" } }),
  ]);
  return {
    from, to, days,
    techs,
    visits: visits
      .map((v) => ({ id: v.id, docNo: v.docNo, from: d(v.plannedDate)!, to: addDays(d(v.plannedDate)!, v.plannedDays - 1), status: v.status, techIds: [...new Set([v.leadTechnicianId, ...v.technicianIds])], leadId: v.leadTechnicianId, call: { ...v.call } }))
      .filter((v) => v.to >= from),
    unscheduled: openCalls.map((c) => ({ ...c, responseDueAt: c.responseDueAt.toISOString() })),
    users: users.map((u) => ({ id: u.id, name: u.name, roleKey: u.role?.key ?? "" })),
    canEdit: can(user.permissions, "serve.schedule", "edit"),
    canSeeRate: !isFieldHidden(user.permissions, "Technician", "dayRate"),
  };
}
export type ScheduleData = Awaited<ReturnType<typeof loadSchedule>>;

// ── Site reports ──────────────────────────────────────────────

export type SiteReportRow = { id: string; docNo: string; completedAt: string; customerName: string; visitNo: string; callId: string; callNo: string; technician: string; hours: string; status: string; verdict: string | null };

export async function loadSiteReports(user: CurrentUser): Promise<SiteReportRow[]> {
  const [rows, techs] = await Promise.all([
    prisma.siteReport.findMany({ where: { companyId: user.companyId }, include: { visit: { include: { call: { select: { id: true, docNo: true, customerName: true } } } } }, orderBy: { completedAt: "desc" }, take: 500 }),
    prisma.technician.findMany({ where: { companyId: user.companyId }, select: { id: true, name: true } }),
  ]);
  const tname = new Map(techs.map((x) => [x.id, x.name]));
  const verdicts = await prisma.oilReading.findMany({ where: { siteReportId: { in: rows.map((r) => r.id) }, stage: "AFTER" }, select: { siteReportId: true, verdict: true } });
  const vmap = new Map(verdicts.map((v) => [v.siteReportId, v.verdict]));
  return rows.map((r) => ({
    id: r.id, docNo: r.docNo, completedAt: r.completedAt.toISOString(), customerName: r.visit.call.customerName, visitNo: r.visit.docNo, callId: r.visit.call.id, callNo: r.visit.call.docNo,
    technician: tname.get(r.visit.leadTechnicianId) ?? r.submittedByName ?? "", hours: r.hoursWorked.toString(), status: r.status, verdict: vmap.get(r.id) ?? null,
  }));
}

export async function loadSiteReport(user: CurrentUser, id: string) {
  const r = await prisma.siteReport.findFirst({ where: { id, companyId: user.companyId }, include: { visit: { include: { call: true } } } });
  if (!r) return null;
  const [readings, params, techs, extras] = await Promise.all([
    prisma.oilReading.findMany({ where: { siteReportId: r.id }, include: { equipment: { select: { name: true } } }, orderBy: { takenAt: "asc" } }),
    loadOilParams(prisma, user.companyId),
    prisma.technician.findMany({ where: { companyId: user.companyId }, select: { id: true, name: true } }),
    loadExtras(user.companyId, "SiteReport", [r.id], 100, user.permissions),
  ]);
  const tname = new Map(techs.map((x) => [x.id, x.name]));
  const v = r.visit;
  return {
    report: {
      id: r.id, docNo: r.docNo, status: r.status, arrivedAt: r.arrivedAt.toISOString(), completedAt: r.completedAt.toISOString(), hours: r.hoursWorked.toString(), workDone: r.workDone,
      checklist: (Array.isArray(r.checklist) ? r.checklist : []) as { label: string; done: boolean }[], oilProcessedLtr: r.oilProcessedLtr, customerRemarks: r.customerRemarks ?? "",
      signedByName: r.signedByName ?? "", signatureId: r.signatureAttachmentId, gps: r.arrivalLat && r.arrivalLng ? `${r.arrivalLat.toString()}, ${r.arrivalLng.toString()}` : null,
      submittedBy: r.submittedByName ?? "", verifiedBy: r.verifiedByName ?? "", verifiedAt: t(r.verifiedAt),
    },
    visit: { id: v.id, docNo: v.docNo, plannedDate: d(v.plannedDate)!, lead: tname.get(v.leadTechnicianId) ?? "", crew: v.technicianIds.map((x) => tname.get(x) ?? "").filter(Boolean) },
    call: { id: v.call.id, docNo: v.call.docNo, customerName: v.call.customerName, siteLabel: v.call.siteLabel ?? "", siteCity: v.call.siteCity ?? "", kind: v.call.kind, coverage: v.call.coverage, status: v.call.status },
    params: params.map((p) => ({ code: p.code, name: p.name, unit: p.unit })),
    readings: readings.map((x) => ({ id: x.id, equipment: x.equipment.name, stage: x.stage, takenAt: x.takenAt.toISOString(), values: x.values as Record<string, string | number>, verdict: x.verdict, flags: x.flags ?? "" })),
    photos: extras.attachments.filter((a) => a.id !== r.signatureAttachmentId && a.contentType.startsWith("image/")),
    extras,
    canVerify: can(user.permissions, "serve.site-report", "approve") && r.status === "SUBMITTED",
  };
}
export type SiteReportDetail = NonNullable<Awaited<ReturnType<typeof loadSiteReport>>>;

// ── Lab reports ───────────────────────────────────────────────

export type LabRow = { id: string; docNo: string; docDate: string; customerName: string; equipment: string; sampleNo: string; verdict: string; status: string };

export async function loadLabReports(user: CurrentUser): Promise<LabRow[]> {
  const rows = await prisma.labReport.findMany({ where: { companyId: user.companyId }, orderBy: [{ docDate: "desc" }, { docNo: "desc" }], take: 500 });
  const eq = await prisma.customerEquipment.findMany({ where: { id: { in: rows.map((r) => r.equipmentId).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
  const ename = new Map(eq.map((e) => [e.id, e.name]));
  return rows.map((r) => ({ id: r.id, docNo: r.docNo, docDate: d(r.docDate)!, customerName: r.customerName, equipment: r.equipmentId ? (ename.get(r.equipmentId) ?? "") : "", sampleNo: r.sampleNo, verdict: r.verdict, status: r.status }));
}

export type LabResult = { code: string; name: string; unit: string; value: string; direction: string; warnLimit: string | null; failLimit: string; verdict: string };

export async function loadLabReport(user: CurrentUser, id: string) {
  const r = await prisma.labReport.findFirst({ where: { id, companyId: user.companyId } });
  if (!r) return null;
  const [eq, call, extras] = await Promise.all([
    r.equipmentId ? prisma.customerEquipment.findUnique({ where: { id: r.equipmentId }, select: { id: true, name: true, serialNo: true } }) : null,
    r.callId ? prisma.serviceCall.findUnique({ where: { id: r.callId }, select: { id: true, docNo: true } }) : null,
    loadExtras(user.companyId, "LabReport", [r.id], 100, user.permissions),
  ]);
  return {
    lab: {
      id: r.id, docNo: r.docNo, docDate: d(r.docDate)!, status: r.status, customerId: r.customerId, customerName: r.customerName, sampleNo: r.sampleNo, sampledAt: d(r.sampledAt)!, receivedAt: d(r.receivedAt)!,
      sampledBy: r.sampledBy ?? "", samplePoint: r.samplePoint ?? "", results: r.results as LabResult[], verdict: r.verdict, remarks: r.remarks ?? "", testedByName: r.testedByName ?? "",
      issuedAt: t(r.issuedAt), cancelledReason: r.cancelledReason ?? "", equipmentId: r.equipmentId, callId: r.callId,
    },
    equipment: eq ? { id: eq.id, name: eq.name, serialNo: eq.serialNo ?? "" } : null,
    call,
    extras,
    perms: { edit: can(user.permissions, "serve.lab", "edit") && r.status === "DRAFT", approve: can(user.permissions, "serve.lab", "approve"), cancel: can(user.permissions, "serve.lab", "cancel") },
  };
}
export type LabDetail = NonNullable<Awaited<ReturnType<typeof loadLabReport>>>;

export async function loadOilParamList(user: CurrentUser): Promise<OilParam[]> {
  return loadOilParams(prisma, user.companyId);
}

// ── Equipment ─────────────────────────────────────────────────

export type EquipmentRow = {
  id: string; name: string; kind: string; customerId: string; customerName: string; city: string; serialNo: string; make: string; ratingKva: number | null; warrantyUntil: string | null;
  inWarranty: boolean; amcNo: string | null; oilVerdict: string | null; oilAlert: string; oilCheckedAt: string | null; calls: number; isActive: boolean; qrToken: string;
};

export async function loadEquipmentList(user: CurrentUser): Promise<EquipmentRow[]> {
  const today = todayIst();
  const rows = await prisma.customerEquipment.findMany({
    where: { companyId: user.companyId },
    include: { customer: { select: { name: true } }, siteAddress: { select: { city: true } }, amcLinks: { include: { contract: { select: { docNo: true, status: true, startDate: true, endDate: true } } } }, _count: { select: { calls: true } } },
    orderBy: [{ customer: { name: "asc" } }, { name: "asc" }],
  });
  return rows.map((e) => {
    const amc = e.amcLinks.find((l) => l.contract.status === "ACTIVE" && d(l.contract.startDate)! <= today && d(l.contract.endDate)! >= today);
    return {
      id: e.id, name: e.name, kind: e.kind, customerId: e.customerId, customerName: e.customer.name, city: e.siteAddress?.city ?? "", serialNo: e.serialNo ?? "", make: e.make ?? "", ratingKva: e.ratingKva,
      warrantyUntil: d(e.warrantyUntil), inWarranty: !!e.warrantyUntil && d(e.warrantyUntil)! >= today, amcNo: amc?.contract.docNo ?? null,
      oilVerdict: e.oilVerdict, oilAlert: e.oilAlert ?? "", oilCheckedAt: t(e.oilCheckedAt), calls: e._count.calls, isActive: e.isActive, qrToken: e.qrToken,
    };
  });
}

export async function loadEquipment(user: CurrentUser, id: string) {
  const e = await prisma.customerEquipment.findFirst({
    where: { id, companyId: user.companyId },
    include: { customer: { select: { name: true } }, siteAddress: true, item: { select: { name: true } }, amcLinks: { include: { contract: { select: { id: true, docNo: true, status: true, startDate: true, endDate: true } } } } },
  });
  if (!e) return null;
  const [readings, params, calls, labs, extras] = await Promise.all([
    prisma.oilReading.findMany({ where: { equipmentId: e.id }, orderBy: { takenAt: "asc" }, take: 200 }),
    loadOilParams(prisma, user.companyId),
    prisma.serviceCall.findMany({ where: { equipmentId: e.id }, orderBy: { reportedAt: "desc" }, take: 50, select: { id: true, docNo: true, reportedAt: true, kind: true, status: true, coverage: true, description: true, resolution: true } }),
    prisma.labReport.findMany({ where: { equipmentId: e.id, status: { not: "CANCELLED" } }, orderBy: { docDate: "desc" }, select: { id: true, docNo: true, docDate: true, verdict: true, status: true } }),
    loadExtras(user.companyId, "CustomerEquipment", [e.id], 100, user.permissions),
  ]);
  return {
    equipment: {
      id: e.id, customerId: e.customerId, customerName: e.customer.name, siteAddressId: e.siteAddressId, site: addrText(e.siteAddress), kind: e.kind, name: e.name, serialNo: e.serialNo ?? "", make: e.make ?? "",
      ratingKva: e.ratingKva, voltageClass: e.voltageClass ?? "", oilQtyLtr: e.oilQtyLtr, yearOfMfg: e.yearOfMfg, itemId: e.itemId, itemName: e.item?.name ?? "", commissionedOn: d(e.commissionedOn),
      warrantyUntil: d(e.warrantyUntil), qrToken: e.qrToken, oilVerdict: e.oilVerdict, oilAlert: e.oilAlert ?? "", oilCheckedAt: t(e.oilCheckedAt), isActive: e.isActive,
    },
    amcs: e.amcLinks.map((l) => ({ id: l.contract.id, docNo: l.contract.docNo, status: l.contract.status, startDate: d(l.contract.startDate)!, endDate: d(l.contract.endDate)! })),
    params,
    readings: readings.map((r) => {
      const values = r.values as Record<string, string | number>;
      return { id: r.id, takenAt: r.takenAt.toISOString(), stage: r.stage, verdict: r.verdict, flags: r.flags ?? "", values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v === "" || v == null ? null : Number(v)])) as Record<string, number | null>, takenBy: r.takenByName ?? "" };
    }),
    calls: calls.map((c) => ({ ...c, reportedAt: c.reportedAt.toISOString(), resolution: c.resolution ?? "" })),
    labs: labs.map((l) => ({ ...l, docDate: d(l.docDate)! })),
    extras,
    canEdit: can(user.permissions, "serve.equipment", "edit"),
  };
}
export type EquipmentDetail = NonNullable<Awaited<ReturnType<typeof loadEquipment>>>;

// ── AMC ───────────────────────────────────────────────────────

export type AmcRow = { id: string; docNo: string; customerName: string; city: string; startDate: string; endDate: string; value: string; frequency: string; status: string; visitsDone: number; visitsTotal: number; nextVisit: string | null; renewalDue: boolean; renewalQuoteId: string | null };

export async function loadAmcs(user: CurrentUser): Promise<AmcRow[]> {
  const today = todayIst();
  const rows = await prisma.amcContract.findMany({ where: { companyId: user.companyId }, include: { visits: true }, orderBy: [{ status: "asc" }, { endDate: "asc" }] });
  return rows.map((a) => {
    const live = a.visits.filter((v) => v.status !== "CANCELLED");
    const next = live.filter((v) => v.status === "SCHEDULED").map((v) => d(v.dueDate)!).sort()[0] ?? null;
    return {
      id: a.id, docNo: a.docNo, customerName: a.customerName, city: cityOf(a.siteAddress), startDate: d(a.startDate)!, endDate: d(a.endDate)!, value: s(a.value), frequency: a.billingFrequency, status: a.status,
      visitsDone: live.filter((v) => v.status === "DONE").length, visitsTotal: live.length, nextVisit: next,
      renewalDue: a.status === "ACTIVE" && d(a.endDate)! <= addDays(today, 30), renewalQuoteId: a.renewalQuoteId,
    };
  });
}

export async function loadAmc(user: CurrentUser, id: string) {
  const a = await prisma.amcContract.findFirst({ where: { id, companyId: user.companyId }, include: { visits: { orderBy: { seq: "asc" } }, equipment: { include: { equipment: { select: { id: true, name: true, serialNo: true } } } } } });
  if (!a) return null;
  const [billing, chain, calls, extras] = await Promise.all([
    amcBillingStatus(prisma, a.id),
    getChain(a.id),
    prisma.serviceCall.findMany({ where: { amcContractId: a.id }, orderBy: { reportedAt: "desc" }, select: { id: true, docNo: true, reportedAt: true, kind: true, status: true } }),
    loadExtras(user.companyId, "AmcContract", [a.id], 100, user.permissions),
  ]);
  const today = todayIst();
  return {
    amc: {
      id: a.id, docNo: a.docNo, docDate: d(a.docDate)!, status: a.status, customerId: a.customerId, customerName: a.customerName, billingGstin: a.billingGstin ?? "", site: addrText(a.siteAddress as never),
      placeOfSupply: a.placeOfSupply, customerPoNo: a.customerPoNo ?? "", startDate: d(a.startDate)!, endDate: d(a.endDate)!, visitsPerYear: a.visitsPerYear, scope: a.scope, value: s(a.value),
      taxRatePct: a.taxRatePct.toString(), billingFrequency: a.billingFrequency, responseHours: a.responseHours, renewalQuoteId: a.renewalQuoteId, renewedFromId: a.renewedFromId,
      cancelledReason: a.cancelledReason ?? "", renewalDue: a.status === "ACTIVE" && d(a.endDate)! <= addDays(today, 30),
      billingAddressId: a.billingAddressId, siteAddressId: a.siteAddressId,
    },
    equipment: a.equipment.map((x) => ({ id: x.equipment.id, name: x.equipment.name, serialNo: x.equipment.serialNo ?? "" })),
    visits: a.visits.map((v) => ({ id: v.id, seq: v.seq, dueDate: d(v.dueDate)!, status: v.status, callId: v.callId, overdue: v.status === "SCHEDULED" && d(v.dueDate)! < today })),
    billing: billing.map((b) => ({ seq: b.seq, from: b.from, to: b.to, amount: b.amount, invoice: b.invoice ? { id: b.invoice.id, docNo: b.invoice.docNo, status: b.invoice.status } : null, due: b.from <= today })),
    chain,
    calls: calls.map((c) => ({ ...c, reportedAt: c.reportedAt.toISOString() })),
    extras,
    perms: { edit: can(user.permissions, "serve.amc", "edit"), approve: can(user.permissions, "serve.amc", "approve"), cancel: can(user.permissions, "serve.amc", "cancel"), bill: can(user.permissions, "serve.amc", "create"), renew: can(user.permissions, "sell.quotation", "create") },
  };
}
export type AmcDetail = NonNullable<Awaited<ReturnType<typeof loadAmc>>>;

// ── Expenses ──────────────────────────────────────────────────

export type ExpenseRow = { id: string; docNo: string; claimDate: string; technicianId: string; technician: string; visitNo: string; callNo: string; callId: string | null; total: string; status: string; note: string; comment: string; decidedBy: string; lines: { kind: string; description: string; amount: string }[] };

export async function loadExpenses(user: CurrentUser) {
  const approver = can(user.permissions, "serve.expense", "approve");
  const me = await prisma.technician.findFirst({ where: { companyId: user.companyId, userId: user.id }, select: { id: true } });
  const [rows, techs, visits] = await Promise.all([
    prisma.expenseClaim.findMany({ where: { companyId: user.companyId, ...(approver ? {} : { technicianId: me?.id ?? "-" }) }, include: { lines: true }, orderBy: [{ claimDate: "desc" }, { docNo: "desc" }], take: 500 }),
    prisma.technician.findMany({ where: { companyId: user.companyId }, select: { id: true, name: true, isActive: true } }),
    prisma.serviceVisit.findMany({ where: { companyId: user.companyId, plannedDate: { gte: new Date(Date.now() - 120 * 86400000) }, status: { not: "CANCELLED" } }, include: { call: { select: { id: true, docNo: true, customerName: true } } }, orderBy: { plannedDate: "desc" } }),
  ]);
  const tname = new Map(techs.map((x) => [x.id, x.name]));
  const vmap = new Map(visits.map((v) => [v.id, v]));
  const extraVisits = rows.filter((r) => r.visitId && !vmap.has(r.visitId)).map((r) => r.visitId!);
  if (extraVisits.length) for (const v of await prisma.serviceVisit.findMany({ where: { id: { in: extraVisits } }, include: { call: { select: { id: true, docNo: true, customerName: true } } } })) vmap.set(v.id, v);
  return {
    rows: rows.map((r): ExpenseRow => {
      const v = r.visitId ? vmap.get(r.visitId) : undefined;
      return {
        id: r.id, docNo: r.docNo, claimDate: d(r.claimDate)!, technicianId: r.technicianId, technician: tname.get(r.technicianId) ?? "", visitNo: v?.docNo ?? "", callNo: v?.call.docNo ?? "", callId: v?.call.id ?? r.callId,
        total: s(r.total), status: r.status, note: r.note ?? "", comment: r.comment ?? "", decidedBy: r.decidedByName ?? "", lines: r.lines.map((l) => ({ kind: l.kind, description: l.description, amount: s(l.amount) })),
      };
    }),
    techs: techs.filter((x) => x.isActive && (approver || x.id === me?.id)).map((x) => ({ id: x.id, name: x.name })),
    visits: visits.filter((v) => approver || v.leadTechnicianId === me?.id || v.technicianIds.includes(me?.id ?? "-")).map((v) => ({ id: v.id, label: `${v.docNo} · ${v.call.customerName} · ${d(v.plannedDate)}` })),
    approver, myTechId: me?.id ?? null,
  };
}
export type ExpenseData = Awaited<ReturnType<typeof loadExpenses>>;

