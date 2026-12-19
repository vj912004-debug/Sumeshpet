import Decimal from "decimal.js";
import { prisma } from "../db";
import { writeAudit } from "../audit";
import { nextDocNo } from "../number-series";
import { addDays, asIso, todayIst } from "@/lib/dates";
import { overlaps } from "@/lib/availability";
import { slaDue } from "@/lib/sla";
import { BUSINESS_CONFIG } from "@/lib/config";
import { assertTransition, CALL_KIND_LABEL, coverageFor } from "@/lib/rent-serve";
import { callSchema, siteReportSchema, visitSchema, type CallInput, type SiteReportInput, type VisitInput } from "@/lib/schemas/serve";
import { addReading } from "./oil";
import { linkDocs } from "./chain";
import { notifyRole, notifyUser, clearNotifications } from "./notify";
import { saveSalesDoc } from "./sales-docs";
import { BusinessError, emptyToNull, type ServiceCtx, type Tx } from "./types";

const toDate = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);

async function loadCall(tx: Tx, ctx: ServiceCtx, id: string) {
  const c = await tx.serviceCall.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!c) throw new BusinessError("Service call not found.");
  return c;
}

/** Active AMC covering this equipment (or, without equipment, this customer site). */
async function activeAmcFor(tx: Tx, companyId: string, customerId: string, equipmentId: string | null, siteAddressId: string | null, onDate: Date) {
  return tx.amcContract.findFirst({
    where: {
      companyId, customerId, status: "ACTIVE", startDate: { lte: onDate }, endDate: { gte: onDate },
      ...(equipmentId ? { equipment: { some: { equipmentId } } } : siteAddressId ? { siteAddressId } : {}),
    },
  });
}

// ── Calls ─────────────────────────────────────────────────────

export async function saveCall(ctx: ServiceCtx, input: CallInput & { amcContractId?: string | null; amcVisitId?: string | null; reportedAt?: Date }, tx: Tx = prisma) {
  const d = callSchema.parse(input);
  const customer = await tx.customer.findFirst({ where: { id: d.customerId, companyId: ctx.companyId }, include: { addresses: true, contacts: true } });
  if (!customer) throw new BusinessError("Customer not found.", { fieldErrors: { customerId: "Pick a customer" } });
  const equipment = d.equipmentId ? await tx.customerEquipment.findFirst({ where: { id: d.equipmentId, companyId: ctx.companyId } }) : null;
  if (d.equipmentId && (!equipment || equipment.customerId !== customer.id)) throw new BusinessError("Pick equipment of this customer.", { fieldErrors: { equipmentId: "Not this customer's equipment" } });
  const siteId = d.siteAddressId || equipment?.siteAddressId || customer.addresses.find((a) => a.isDefaultShipping)?.id || customer.addresses[0]?.id || null;
  const site = customer.addresses.find((a) => a.id === siteId) ?? null;
  const contact = d.contactId ? customer.contacts.find((c) => c.id === d.contactId) : customer.contacts.find((c) => c.isPrimary) ?? null;

  // rental machine breakdown → link the running contract
  let rentalContractId: string | null = null;
  if (d.rentalMachineId) {
    const line = await tx.rentalContractLine.findFirst({ where: { machineId: d.rentalMachineId, status: "DISPATCHED", contract: { companyId: ctx.companyId } }, include: { contract: true } });
    if (!line) throw new BusinessError("That fleet machine is not on rent right now.");
    if (line.contract.customerId !== customer.id) throw new BusinessError(`That machine is on rent to ${line.contract.customerName}.`);
    rentalContractId = line.contractId;
  }
  const reportedAt = input.reportedAt ?? new Date();
  const amc = input.amcContractId ? await tx.amcContract.findFirst({ where: { id: input.amcContractId, companyId: ctx.companyId } }) : await activeAmcFor(tx, ctx.companyId, customer.id, equipment?.id ?? null, siteId, reportedAt);
  const coverage = coverageFor({ warrantyUntil: asIso(equipment?.warrantyUntil), onDate: todayIst(reportedAt), hasActiveAmc: !!amc, isRentalMachine: !!d.rentalMachineId });
  const due = slaDue(BUSINESS_CONFIG.slaHours, d.priority, reportedAt, amc?.responseHours);

  const common = {
    kind: d.kind, priority: d.priority, source: d.source, description: d.description, reportedBy: emptyToNull(d.reportedBy),
    contactId: contact?.id ?? null, contactName: contact?.name ?? null, contactPhone: emptyToNull(d.contactPhone) ?? contact?.phone ?? null,
  };
  if (d.id) {
    const before = await loadCall(tx, ctx, d.id);
    if (!["OPEN", "SCHEDULED"].includes(before.status)) throw new BusinessError("Only open or scheduled calls can be edited.");
    const resetDue = before.priority !== d.priority ? slaDue(BUSINESS_CONFIG.slaHours, d.priority, before.reportedAt, amc?.responseHours) : null;
    const after = await tx.serviceCall.update({ where: { id: d.id }, data: { ...common, ...(resetDue ?? {}), updatedById: ctx.user?.id } });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "ServiceCall", entityId: after.id, label: `Service call ${after.docNo}`, before: { priority: before.priority, description: before.description, kind: before.kind }, after: { priority: after.priority, description: after.description, kind: after.kind } }, tx);
    return after;
  }
  const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "SC", fyId: ctx.fyId }, tx);
  const call = await tx.serviceCall.create({
    data: {
      ...common, docNo, reportedAt, companyId: ctx.companyId, branchId: ctx.branchId, fyId: ctx.fyId, createdById: ctx.user?.id, coverage,
      customerId: customer.id, customerName: customer.name, siteAddressId: site?.id ?? null, siteLabel: site ? `${site.label}, ${site.city}` : null, siteCity: site?.city ?? null, siteStateCode: site?.stateCode ?? null,
      equipmentId: equipment?.id ?? null, rentalMachineId: d.rentalMachineId || null, rentalContractId, amcContractId: amc?.id ?? null, amcVisitId: input.amcVisitId ?? null,
      responseDueAt: due.responseDueAt, resolutionDueAt: due.resolutionDueAt,
    },
  });
  if (amc) await linkDocs(tx, ctx.companyId, { type: "AMC", id: amc.id, no: amc.docNo }, { type: "SC", id: call.id, no: docNo });
  if (rentalContractId) {
    const rc = await tx.rentalContract.findUniqueOrThrow({ where: { id: rentalContractId } });
    await linkDocs(tx, ctx.companyId, { type: "RC", id: rc.id, no: rc.docNo }, { type: "SC", id: call.id, no: docNo });
  }
  await notifyRole(tx, ctx.companyId, "service_manager", { title: `New ${d.priority === "CRITICAL" || d.priority === "HIGH" ? d.priority.toLowerCase() + "-priority " : ""}call ${docNo}`, body: `${customer.name} · ${CALL_KIND_LABEL[d.kind]}${equipment ? ` · ${equipment.name}` : ""}`, href: `/serve/calls?id=${call.id}`, entity: "ServiceCall", entityId: call.id, kind: d.priority === "CRITICAL" ? "overdue" : "attention", dueAt: due.responseDueAt });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "ServiceCall", entityId: call.id, label: `Service call ${docNo}`, after: { customer: customer.name, kind: d.kind, priority: d.priority, coverage, source: d.source } }, tx);
  return call;
}

/** Public QR form on a Sumesh machine: raises a call without a login (rate-limited by the caller). */
/**
 * What a QR sticker points at: a customer's transformer / machine, or one of our rental machines
 * while it is on hire (the call then goes to the hirer's site). Returns null for unknown stickers.
 */
export async function resolveQr(token: string) {
  const eq = await prisma.customerEquipment.findUnique({ where: { qrToken: token }, include: { customer: { select: { name: true } } } });
  if (eq) return eq.isActive ? { kind: "equipment" as const, companyId: eq.companyId, customerId: eq.customerId, customerName: eq.customer.name, label: eq.name, serialNo: eq.serialNo ?? "", equipmentId: eq.id, rentalMachineId: null, siteAddressId: eq.siteAddressId } : null;
  const m = await prisma.rentalMachine.findUnique({ where: { qrToken: token } });
  if (!m || !m.isActive) return null;
  const line = await prisma.rentalContractLine.findFirst({ where: { machineId: m.id, status: "DISPATCHED" }, include: { contract: { select: { customerId: true, customerName: true, siteAddressId: true } } } });
  return { kind: "rental" as const, companyId: m.companyId, customerId: line?.contract.customerId ?? null, customerName: line?.contract.customerName ?? null, label: m.name, serialNo: m.serialNo, equipmentId: null, rentalMachineId: m.id, siteAddressId: line?.contract.siteAddressId ?? null };
}

export async function raiseCallFromQr(token: string, input: { name: string; phone: string; description: string }) {
  const q = await resolveQr(token);
  if (!q) throw new BusinessError("This QR code is not recognised.");
  if (!q.customerId) throw new BusinessError("This machine is not on hire right now. Please call us directly.");
  const fy = await prisma.financialYear.findFirst({ where: { companyId: q.companyId, isClosed: false, startDate: { lte: new Date() }, endDate: { gte: new Date() } } });
  if (!fy) throw new BusinessError("We cannot take requests right now; please call us.");
  const recent = await prisma.serviceCall.count({ where: { ...(q.equipmentId ? { equipmentId: q.equipmentId } : { rentalMachineId: q.rentalMachineId }), source: "QR", createdAt: { gte: new Date(Date.now() - 3600000) } } });
  if (recent >= 3) throw new BusinessError("A request for this machine was just raised. Our team will contact you.");
  return prisma.$transaction((tx) => saveCall({ companyId: q.companyId, user: null, branchId: null, fyId: fy.id }, {
    customerId: q.customerId!, equipmentId: q.equipmentId, rentalMachineId: q.rentalMachineId, siteAddressId: q.siteAddressId, kind: "BREAKDOWN", priority: "HIGH", source: "QR",
    description: input.description, reportedBy: input.name, contactPhone: input.phone,
  }, tx));
}

export async function closeCall(ctx: ServiceCtx, id: string, resolution: string) {
  if (!resolution?.trim()) throw new BusinessError("Write what was done to resolve the call.");
  return prisma.$transaction(async (tx) => {
    const c = await loadCall(tx, ctx, id);
    assertTransition("call", c.status, "CLOSED");
    const open = await tx.serviceVisit.count({ where: { callId: id, status: { in: ["PLANNED", "IN_PROGRESS"] } } });
    if (open) throw new BusinessError("A visit is still planned or in progress. Cancel it or wait for its site report.");
    const now = new Date();
    await tx.serviceCall.update({ where: { id }, data: { status: "CLOSED", closedAt: now, resolvedAt: c.resolvedAt ?? now, respondedAt: c.respondedAt ?? now, resolution: resolution.trim(), updatedById: ctx.user?.id } });
    if (c.amcVisitId) await tx.amcVisit.update({ where: { id: c.amcVisitId }, data: { status: "DONE" } });
    await clearNotifications(tx, id);
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "ServiceCall", entityId: id, label: `Service call ${c.docNo}`, before: { status: c.status }, after: { status: "CLOSED", resolution } }, tx);
  });
}

export async function cancelCall(ctx: ServiceCtx, id: string, reason: string) {
  if (!reason?.trim()) throw new BusinessError("Give a reason for cancelling.");
  return prisma.$transaction(async (tx) => {
    const c = await loadCall(tx, ctx, id);
    assertTransition("call", c.status, "CANCELLED");
    await tx.serviceVisit.updateMany({ where: { callId: id, status: { in: ["PLANNED"] } }, data: { status: "CANCELLED" } });
    await tx.serviceCall.update({ where: { id }, data: { status: "CANCELLED", cancelledReason: reason.trim(), updatedById: ctx.user?.id } });
    if (c.amcVisitId) await tx.amcVisit.update({ where: { id: c.amcVisitId }, data: { status: "SCHEDULED", callId: null } });
    await clearNotifications(tx, id);
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "cancel", entity: "ServiceCall", entityId: id, label: `Service call ${c.docNo}`, before: { status: c.status }, after: { status: "CANCELLED", reason } }, tx);
  });
}

// ── Visits (job cards) ────────────────────────────────────────

/** Busy windows of technicians from planned / running visits (for the schedule and suggestions). */
export async function technicianBusy(tx: Tx, companyId: string, from: string, to: string) {
  const visits = await tx.serviceVisit.findMany({
    where: { companyId, status: { in: ["PLANNED", "IN_PROGRESS"] }, plannedDate: { lte: toDate(to)! } },
    select: { id: true, docNo: true, plannedDate: true, plannedDays: true, leadTechnicianId: true, technicianIds: true, call: { select: { customerName: true, siteCity: true } } },
  });
  return visits.flatMap((v) => {
    const vFrom = asIso(v.plannedDate)!;
    const vTo = addDays(vFrom, v.plannedDays - 1);
    if (vTo < from) return [];
    return [...new Set([v.leadTechnicianId, ...v.technicianIds])].map((t) => ({ technicianId: t, from: vFrom, to: vTo, label: `${v.docNo} · ${v.call.customerName}`, visitId: v.id }));
  });
}

export async function scheduleVisit(ctx: ServiceCtx, callId: string, input: VisitInput) {
  const d = visitSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const c = await loadCall(tx, ctx, callId);
    if (["CLOSED", "CANCELLED"].includes(c.status)) throw new BusinessError("This call is closed.");
    const crew = [...new Set([d.leadTechnicianId, ...d.technicianIds])];
    const techs = await tx.technician.findMany({ where: { id: { in: crew }, companyId: ctx.companyId, isActive: true } });
    if (techs.length !== crew.length) throw new BusinessError("Pick active technicians.");
    const to = addDays(d.plannedDate, d.plannedDays - 1);
    if (!d.allowOverlap) {
      const busy = (await technicianBusy(tx, ctx.companyId, d.plannedDate, to)).filter((b) => crew.includes(b.technicianId) && overlaps(d.plannedDate, to, b.from, b.to));
      if (busy.length) {
        const t = techs.find((x) => x.id === busy[0]!.technicianId)!;
        throw new BusinessError(`${t.name} is already on ${busy[0]!.label} on these dates. Pick someone else, change the date, or tick "allow overlap".`, { warnings: ["overlap"] });
      }
    }
    const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "JC", fyId: ctx.fyId }, tx);
    const visit = await tx.serviceVisit.create({
      data: { companyId: ctx.companyId, fyId: ctx.fyId, docNo, callId, plannedDate: toDate(d.plannedDate)!, plannedDays: d.plannedDays, leadTechnicianId: d.leadTechnicianId, technicianIds: crew.filter((x) => x !== d.leadTechnicianId), kit: d.kit, instructions: emptyToNull(d.instructions), createdById: ctx.user?.id },
    });
    const now = new Date();
    await tx.serviceCall.update({ where: { id: callId }, data: { status: c.status === "OPEN" || c.status === "COMPLETED" ? "SCHEDULED" : c.status, respondedAt: c.respondedAt ?? now, updatedById: ctx.user?.id } });
    for (const t of techs) await notifyUser(tx, ctx.companyId, t.userId, { title: `New job ${docNo}`, body: `${c.customerName} · ${c.siteLabel ?? ""} · ${d.plannedDate.split("-").reverse().join("-")}`, href: `/tech?job=${visit.id}`, entity: "ServiceVisit", entityId: visit.id, dueAt: toDate(d.plannedDate)!, kind: "info" });
    await tx.notification.updateMany({ where: { entityId: callId, readAt: null, title: { startsWith: "New" } }, data: { readAt: now } });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "ServiceCall", entityId: callId, label: `${docNo} for ${c.docNo}`, after: { date: d.plannedDate, days: d.plannedDays, crew: techs.map((t) => t.name).join(", ") } }, tx);
    return visit;
  });
}

export async function cancelVisit(ctx: ServiceCtx, visitId: string) {
  return prisma.$transaction(async (tx) => {
    const v = await tx.serviceVisit.findFirst({ where: { id: visitId, companyId: ctx.companyId }, include: { call: true } });
    if (!v || v.status !== "PLANNED") throw new BusinessError("Only planned visits can be cancelled.");
    await tx.serviceVisit.update({ where: { id: visitId }, data: { status: "CANCELLED" } });
    const others = await tx.serviceVisit.count({ where: { callId: v.callId, status: { in: ["PLANNED", "IN_PROGRESS"] } } });
    if (!others && v.call.status === "SCHEDULED") await tx.serviceCall.update({ where: { id: v.callId }, data: { status: "OPEN" } });
    await clearNotifications(tx, visitId);
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "cancel", entity: "ServiceCall", entityId: v.callId, label: `${v.docNo} cancelled`, before: { visit: "PLANNED" }, after: { visit: "CANCELLED" } }, tx);
  });
}

/** Technician taps "Arrived" (online). Offline arrivals arrive with the site report. */
export async function startVisit(ctx: ServiceCtx, visitId: string, at = new Date()) {
  return prisma.$transaction(async (tx) => {
    const v = await tx.serviceVisit.findFirst({ where: { id: visitId, companyId: ctx.companyId }, include: { call: true } });
    if (!v) throw new BusinessError("Job not found.");
    if (v.status !== "PLANNED") return v;
    await tx.serviceVisit.update({ where: { id: visitId }, data: { status: "IN_PROGRESS", startedAt: at } });
    if (["OPEN", "SCHEDULED"].includes(v.call.status)) await tx.serviceCall.update({ where: { id: v.callId }, data: { status: "IN_PROGRESS", respondedAt: v.call.respondedAt ?? at } });
    return v;
  });
}

// ── Site report ───────────────────────────────────────────────

export type StoredFile = { key: string; size: number; mime: string; name: string };
/** Injected by the caller (route handler) so this service stays usable from the worker. */
export type StoreFn = (name: string, mime: string, data: Buffer) => Promise<StoredFile>;

function decodeDataUrl(url: string): { mime: string; data: Buffer } {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(url);
  if (!m) throw new BusinessError("A photo or signature is not a valid image.");
  return { mime: m[1]!, data: Buffer.from(m[2]!, "base64") };
}

/**
 * File a site report from the technician app. Idempotent on `clientId`: the offline outbox may
 * send the same report twice; the second call returns the first report unchanged.
 */
export async function submitSiteReport(ctx: ServiceCtx, input: SiteReportInput, store: StoreFn) {
  const d = siteReportSchema.parse(input);
  const existing = await prisma.siteReport.findUnique({ where: { clientId: d.clientId } });
  if (existing) return { report: existing, duplicate: true };
  const visit = await prisma.serviceVisit.findFirst({ where: { id: d.visitId, companyId: ctx.companyId }, include: { call: true } });
  if (!visit) throw new BusinessError("Job not found.");
  if (!["PLANNED", "IN_PROGRESS"].includes(visit.status)) throw new BusinessError(`A site report for ${visit.docNo} has already been filed.`);
  const arrivedAt = new Date(d.arrivedAt);
  const completedAt = new Date(d.completedAt);
  if (!(arrivedAt <= completedAt)) throw new BusinessError("Completion time is before arrival.");
  const eqIds = [...new Set(d.readings.map((r) => r.equipmentId))];
  if (eqIds.length) {
    const ok = await prisma.customerEquipment.count({ where: { id: { in: eqIds }, customerId: visit.call.customerId } });
    if (ok !== eqIds.length) throw new BusinessError("Readings refer to equipment of another customer.");
  }
  // files first (outside the transaction): photos and signature
  const files: { name: string; f: StoredFile; signature: boolean }[] = [];
  for (const [i, p] of d.photos.entries()) {
    const { mime, data } = decodeDataUrl(p.dataUrl);
    files.push({ name: p.name || `photo-${i + 1}.jpg`, f: await store(p.name || `photo-${i + 1}.jpg`, mime, data), signature: false });
  }
  if (d.signature) {
    const { mime, data } = decodeDataUrl(d.signature);
    files.push({ name: "customer-signature.png", f: await store("customer-signature.png", mime, data), signature: true });
  }
  return prisma.$transaction(async (tx) => {
    const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "SR", fyId: ctx.fyId }, tx);
    const report = await tx.siteReport.create({
      data: {
        companyId: ctx.companyId, fyId: ctx.fyId, docNo, visitId: visit.id, callId: visit.callId, arrivedAt, completedAt, hoursWorked: d.hoursWorked, workDone: d.workDone,
        checklist: d.checklist, oilProcessedLtr: d.oilProcessedLtr, customerRemarks: emptyToNull(d.customerRemarks), signedByName: emptyToNull(d.signedByName),
        arrivalLat: d.arrivalLat ?? null, arrivalLng: d.arrivalLng ?? null, clientId: d.clientId, submittedById: ctx.user?.id, submittedByName: ctx.user?.name,
      },
    });
    for (const f of files) {
      const att = await tx.attachment.create({ data: { companyId: ctx.companyId, entity: "SiteReport", entityId: report.id, fileName: f.name, contentType: f.f.mime, sizeBytes: f.f.size, storageKey: f.f.key, createdById: ctx.user?.id } });
      if (f.signature) await tx.siteReport.update({ where: { id: report.id }, data: { signatureAttachmentId: att.id } });
    }
    for (const r of d.readings) await addReading(ctx, tx, { equipmentId: r.equipmentId, takenAt: new Date(r.takenAt), stage: r.stage, values: r.values, siteReportId: report.id, takenByName: ctx.user?.name });
    await tx.serviceVisit.update({ where: { id: visit.id }, data: { status: "SUBMITTED", startedAt: visit.startedAt ?? arrivedAt } });
    const stillOpen = await tx.serviceVisit.count({ where: { callId: visit.callId, status: { in: ["PLANNED", "IN_PROGRESS"] } } });
    await tx.serviceCall.update({ where: { id: visit.callId }, data: { status: stillOpen ? visit.call.status : "COMPLETED", respondedAt: visit.call.respondedAt ?? arrivedAt, resolvedAt: stillOpen ? visit.call.resolvedAt : completedAt } });
    if (d.expenses.length) {
      const tech = await tx.technician.findFirst({ where: { companyId: ctx.companyId, userId: ctx.user?.id ?? "-" } });
      if (tech) {
        const eno = await nextDocNo({ companyId: ctx.companyId, docType: "EXP", fyId: ctx.fyId }, tx);
        const total = d.expenses.reduce((s, e) => s.add(e.amount), new Decimal(0));
        await tx.expenseClaim.create({ data: { companyId: ctx.companyId, fyId: ctx.fyId, docNo: eno, claimDate: toDate(todayIst(completedAt))!, technicianId: tech.id, visitId: visit.id, callId: visit.callId, total: total.toFixed(2), clientId: `${d.clientId}-exp`, createdById: ctx.user?.id, lines: { create: d.expenses } } });
        await notifyRole(tx, ctx.companyId, "service_manager", { title: `Expense claim ${eno}`, body: `${tech.name} · ₹${total.toFixed(2)} for ${visit.docNo}`, href: "/serve/expenses", kind: "attention" });
      }
    }
    await clearNotifications(tx, visit.id);
    await notifyRole(tx, ctx.companyId, "service_manager", { title: `Site report ${docNo} to verify`, body: `${visit.call.customerName} · ${visit.docNo}`, href: `/serve/site-reports?id=${report.id}`, entity: "SiteReport", entityId: report.id, kind: "attention" });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "ServiceCall", entityId: visit.callId, label: `Site report ${docNo}`, after: { visit: visit.docNo, hours: d.hoursWorked, readings: d.readings.length, photos: d.photos.length, signed: !!d.signature } }, tx);
    return { report, duplicate: false };
  }, { timeout: 30000 });
}

export async function verifySiteReport(ctx: ServiceCtx, id: string) {
  return prisma.$transaction(async (tx) => {
    const r = await tx.siteReport.findFirst({ where: { id, companyId: ctx.companyId } });
    if (!r) throw new BusinessError("Site report not found.");
    if (r.status === "VERIFIED") return;
    await tx.siteReport.update({ where: { id }, data: { status: "VERIFIED", verifiedById: ctx.user?.id, verifiedByName: ctx.user?.name, verifiedAt: new Date() } });
    await tx.serviceVisit.update({ where: { id: r.visitId }, data: { status: "VERIFIED" } });
    await clearNotifications(tx, id);
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "approve", entity: "ServiceCall", entityId: r.callId, label: `Site report ${r.docNo} verified` }, tx);
  });
}

// ── From a call to a quote / invoice ──────────────────────────

const SERVICE_ITEM: Record<string, string> = { FILTRATION: "SRV-FILT-KL", AMC_VISIT: "SRV-FILT-KL", OIL_TEST: "SRV-OIL-TEST", INSPECTION: "SRV-OIL-TEST", COMMISSIONING: "SRV-COMM-DAY", DRY_OUT: "SRV-COMM-DAY", REPAIR: "SRV-COMM-DAY", BREAKDOWN: "SRV-COMM-DAY" };

async function serviceLines(tx: Tx, companyId: string, call: { kind: string; description: string; equipmentId: string | null }, days: number) {
  const item = await tx.item.findFirst({ where: { companyId, code: SERVICE_ITEM[call.kind] ?? "SRV-COMM-DAY" }, include: { uom: true, taxRate: true } });
  const eq = call.equipmentId ? await tx.customerEquipment.findUnique({ where: { id: call.equipmentId } }) : null;
  const qty = item?.uom.code === "KL" && eq?.oilQtyLtr ? new Decimal(eq.oilQtyLtr).div(1000).toDecimalPlaces(3).toString() : String(Math.max(1, days));
  return [{
    itemId: item?.id ?? null, description: `${item?.name ?? CALL_KIND_LABEL[call.kind]}${eq ? ` — ${eq.name}` : ""}\n${call.description}`.slice(0, 900),
    hsnSac: item?.hsnSac ?? "998719", uomCode: item?.uom.code ?? "NOS", qty, rate: item?.salePrice.toString() ?? "0", discountPct: "0", taxRatePct: item?.taxRate.ratePct.toString() ?? "18",
  }];
}

async function serviceDocHeader(tx: Tx, call: { customerId: string; siteAddressId: string | null }) {
  const c = await tx.customer.findUniqueOrThrow({ where: { id: call.customerId }, include: { addresses: true } });
  const bill = c.addresses.find((a) => a.isDefaultBilling && a.kind !== "SITE") ?? c.addresses.find((a) => a.kind !== "SITE");
  if (!bill) throw new BusinessError(`${c.name} has no billing address.`);
  return { billingAddressId: bill.id, shippingAddressId: call.siteAddressId ?? bill.id };
}

export async function quoteFromCall(ctx: ServiceCtx, callId: string) {
  return prisma.$transaction(async (tx) => {
    const c = await loadCall(tx, ctx, callId);
    if (["CANCELLED"].includes(c.status)) throw new BusinessError("This call is cancelled.");
    const h = await serviceDocHeader(tx, c);
    const terms = await tx.termsTemplate.findMany({ where: { companyId: ctx.companyId, isActive: true, isDefault: true } });
    const q = await saveSalesDoc(ctx, {
      docType: "QTN", kind: "SERVICE", docDate: todayIst(), customerId: c.customerId, ...h, contactId: c.contactId, reverseCharge: false,
      subject: `${CALL_KIND_LABEL[c.kind]} — service call ${c.docNo}`, paymentTerms: "100% within 15 days of job completion against site report.",
      deliveryTerms: "Mobilisation within 5 days of confirmation.", warrantyTerms: "", otherTerms: terms.find((t) => t.kind === "GENERAL")?.body ?? "", notes: "", internalNotes: `From ${c.docNo}`,
      lines: await serviceLines(tx, ctx.companyId, c, 1),
    }, tx);
    await linkDocs(tx, ctx.companyId, { type: "SC", id: c.id, no: c.docNo }, { type: "QTN", id: q.id, no: q.docNo });
    return q;
  }, { timeout: 20000 });
}

/** Chargeable call with no quote: bill the visits directly as a draft service invoice. */
export async function invoiceFromCall(ctx: ServiceCtx, callId: string) {
  return prisma.$transaction(async (tx) => {
    const c = await loadCall(tx, ctx, callId);
    if (!["COMPLETED", "CLOSED"].includes(c.status)) throw new BusinessError("Bill the call after the work is done.");
    if (c.coverage !== "CHARGEABLE") throw new BusinessError(`This call is ${c.coverage === "AMC" ? "covered by the AMC" : c.coverage === "WARRANTY" ? "under warranty" : "on a rental machine"}; it is not billed separately.`);
    const existing = await tx.salesDoc.findFirst({ where: { serviceCallId: c.id, docType: "TI", status: { not: "CANCELLED" } } });
    if (existing) throw new BusinessError(`Invoice ${existing.docNo} already exists for this call.`);
    const visits = await tx.serviceVisit.findMany({ where: { callId: c.id, status: { in: ["SUBMITTED", "VERIFIED"] } }, include: { report: true } });
    const days = visits.reduce((s, v) => s + Math.max(1, Math.ceil(Number(v.report?.hoursWorked ?? 8) / 8)), 0);
    const h = await serviceDocHeader(tx, c);
    const inv = await saveSalesDoc(ctx, {
      docType: "TI", kind: "SERVICE", docDate: todayIst(), customerId: c.customerId, ...h, contactId: c.contactId, reverseCharge: false,
      subject: `${CALL_KIND_LABEL[c.kind]} — service call ${c.docNo}`, paymentTerms: "Payable within 15 days of invoice.", deliveryTerms: "", warrantyTerms: "", otherTerms: "", notes: visits.map((v) => `${v.docNo}${v.report ? ` / ${v.report.docNo}` : ""}`).join(", "), internalNotes: "",
      lines: await serviceLines(tx, ctx.companyId, c, days),
    }, tx);
    await tx.salesDoc.update({ where: { id: inv.id }, data: { serviceCallId: c.id } });
    await linkDocs(tx, ctx.companyId, { type: "SC", id: c.id, no: c.docNo }, { type: "TI", id: inv.id, no: inv.docNo });
    return inv;
  }, { timeout: 20000 });
}

/** Hourly: tell the service team about calls that crossed their response or resolution time (once each). */
export async function slaAlerts(companyId: string, now = new Date()) {
  const calls = await prisma.serviceCall.findMany({
    where: { companyId, status: { in: ["OPEN", "SCHEDULED", "IN_PROGRESS"] }, OR: [{ respondedAt: null, responseDueAt: { lt: now } }, { resolvedAt: null, resolutionDueAt: { lt: now } }] },
  });
  let n = 0;
  for (const c of calls) {
    const which = !c.respondedAt && c.responseDueAt < now ? "response" : "resolution";
    const title = `SLA breached (${which}): ${c.docNo}`;
    if (await prisma.notification.findFirst({ where: { entityId: c.id, title } })) continue;
    await notifyRole(prisma, companyId, "service_manager", { title, body: `${c.customerName} · ${CALL_KIND_LABEL[c.kind]} · ${c.priority.toLowerCase()} priority`, href: `/serve/calls?id=${c.id}`, entity: "ServiceCall", entityId: c.id, kind: "overdue" });
    n++;
  }
  return n;
}
