import { prisma } from "../db";
import { writeAudit } from "../audit";
import { nextDocNo } from "../number-series";
import { evaluateReading, recommendation, type OilParam } from "@/lib/oil";
import { labReportSchema, type LabReportInput } from "@/lib/schemas/serve";
import { linkDocs } from "./chain";
import { notifyRole } from "./notify";
import { BusinessError, emptyToNull, type ServiceCtx, type Tx } from "./types";

const toDate = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);

export async function loadOilParams(tx: Tx, companyId: string): Promise<OilParam[]> {
  const rows = await tx.oilTestParameter.findMany({ where: { companyId, isActive: true }, orderBy: { sortOrder: "asc" } });
  return rows.map((p) => ({ code: p.code, name: p.name, unit: p.unit, direction: p.direction, warnLimit: p.warnLimit?.toString() ?? null, failLimit: p.failLimit.toString(), sortOrder: p.sortOrder }));
}

/**
 * Store a reading, judge it against the configured limits and refresh the
 * equipment's oil status. A failing reading notifies the service team with a
 * suggestion (e.g. re-filtration).
 */
export async function addReading(
  ctx: ServiceCtx,
  tx: Tx,
  r: { equipmentId: string; takenAt: Date; stage: string; values: Record<string, string>; siteReportId?: string | null; labReportId?: string | null; takenByName?: string | null },
) {
  const eq = await tx.customerEquipment.findFirst({ where: { id: r.equipmentId, companyId: ctx.companyId } });
  if (!eq) throw new BusinessError("Equipment not found.");
  const params = await loadOilParams(tx, ctx.companyId);
  const values = Object.fromEntries(Object.entries(r.values).filter(([, v]) => v !== "" && v != null));
  if (!Object.keys(values).length) return null;
  const res = evaluateReading(params, values);
  const reading = await tx.oilReading.create({
    data: { companyId: ctx.companyId, equipmentId: eq.id, takenAt: r.takenAt, stage: r.stage, values, verdict: res.verdict, flags: res.flags || null, siteReportId: r.siteReportId ?? null, labReportId: r.labReportId ?? null, takenByName: r.takenByName ?? ctx.user?.name ?? null },
  });
  if (!eq.oilCheckedAt || r.takenAt >= eq.oilCheckedAt) {
    const failing = res.results.filter((x) => x.verdict !== "PASS").map((x) => x.code);
    await tx.customerEquipment.update({ where: { id: eq.id }, data: { oilVerdict: res.verdict, oilCheckedAt: r.takenAt, oilAlert: res.verdict === "PASS" ? null : `${res.flags}. ${recommendation(res.verdict, failing)}` } });
    // "after" readings close the loop; only routine/lab/before readings raise an alert
    if (res.verdict === "FAIL" && r.stage !== "BEFORE") {
      await notifyRole(tx, ctx.companyId, "service_manager", { title: `Oil alert: ${eq.name}`, body: `${res.flags}. ${recommendation(res.verdict, failing)}`, href: `/serve/equipment?id=${eq.id}`, entity: "CustomerEquipment", entityId: eq.id, kind: "attention" });
    }
  }
  return reading;
}

export async function saveLabReport(ctx: ServiceCtx, input: LabReportInput) {
  const d = labReportSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const customer = await tx.customer.findFirst({ where: { id: d.customerId, companyId: ctx.companyId } });
    if (!customer) throw new BusinessError("Customer not found.");
    if (d.equipmentId) {
      const eq = await tx.customerEquipment.findFirst({ where: { id: d.equipmentId, customerId: customer.id } });
      if (!eq) throw new BusinessError("Pick equipment of this customer.", { fieldErrors: { equipmentId: "Not this customer's equipment" } });
    }
    const params = await loadOilParams(tx, ctx.companyId);
    const res = evaluateReading(params, d.values);
    if (!res.results.length) throw new BusinessError("Enter at least one test result.");
    const results = params.filter((p) => res.results.some((r) => r.code === p.code)).map((p) => ({ ...p, value: res.results.find((r) => r.code === p.code)!.value, verdict: res.results.find((r) => r.code === p.code)!.verdict }));
    const data = {
      docDate: toDate(d.docDate)!, customerId: customer.id, customerName: customer.name, equipmentId: d.equipmentId || null, callId: d.callId || null, sampleNo: d.sampleNo,
      sampledAt: toDate(d.sampledAt)!, receivedAt: toDate(d.receivedAt)!, sampledBy: emptyToNull(d.sampledBy), samplePoint: emptyToNull(d.samplePoint), results, verdict: res.verdict,
      remarks: emptyToNull(d.remarks) ?? recommendation(res.verdict, res.results.filter((r) => r.verdict !== "PASS").map((r) => r.code)), testedByName: emptyToNull(d.testedByName) ?? ctx.user?.name ?? null,
    };
    if (d.id) {
      const before = await tx.labReport.findFirst({ where: { id: d.id, companyId: ctx.companyId } });
      if (!before) throw new BusinessError("Lab report not found.");
      if (before.status !== "DRAFT") throw new BusinessError("Issued reports cannot be edited; cancel and re-issue instead.");
      const after = await tx.labReport.update({ where: { id: d.id }, data: { ...data, updatedById: ctx.user?.id } });
      await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "LabReport", entityId: after.id, label: `Lab report ${after.docNo}`, before: { verdict: before.verdict, results: before.results }, after: { verdict: after.verdict, results } }, tx);
      return after;
    }
    const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "LAB", fyId: ctx.fyId }, tx);
    const lab = await tx.labReport.create({ data: { ...data, docNo, companyId: ctx.companyId, fyId: ctx.fyId, createdById: ctx.user?.id } });
    if (d.callId) {
      const call = await tx.serviceCall.findFirst({ where: { id: d.callId, companyId: ctx.companyId } });
      if (call) await linkDocs(tx, ctx.companyId, { type: "SC", id: call.id, no: call.docNo }, { type: "LAB", id: lab.id, no: docNo });
    }
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "LabReport", entityId: lab.id, label: `Lab report ${docNo}`, after: { customer: customer.name, sample: d.sampleNo, verdict: res.verdict } }, tx);
    return lab;
  });
}

export async function issueLabReport(ctx: ServiceCtx, id: string) {
  return prisma.$transaction(async (tx) => {
    const lab = await tx.labReport.findFirst({ where: { id, companyId: ctx.companyId } });
    if (!lab) throw new BusinessError("Lab report not found.");
    if (lab.status !== "DRAFT") throw new BusinessError("This report is already issued.");
    await tx.labReport.update({ where: { id }, data: { status: "ISSUED", issuedAt: new Date(), updatedById: ctx.user?.id } });
    if (lab.equipmentId) {
      const values = Object.fromEntries((lab.results as { code: string; value: string }[]).map((r) => [r.code, r.value]));
      await addReading(ctx, tx, { equipmentId: lab.equipmentId, takenAt: lab.sampledAt, stage: "LAB", values, labReportId: lab.id, takenByName: lab.testedByName });
    }
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "LabReport", entityId: id, label: `Lab report ${lab.docNo}`, before: { status: "DRAFT" }, after: { status: "ISSUED" } }, tx);
  });
}

export async function cancelLabReport(ctx: ServiceCtx, id: string, reason: string) {
  if (!reason?.trim()) throw new BusinessError("Give a reason for cancelling.");
  return prisma.$transaction(async (tx) => {
    const lab = await tx.labReport.findFirst({ where: { id, companyId: ctx.companyId } });
    if (!lab || lab.status === "CANCELLED") throw new BusinessError("Lab report not found or already cancelled.");
    await tx.labReport.update({ where: { id }, data: { status: "CANCELLED", cancelledReason: reason.trim() } });
    await tx.oilReading.deleteMany({ where: { labReportId: id } });
    if (lab.equipmentId) await refreshOilStatus(tx, lab.equipmentId);
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "cancel", entity: "LabReport", entityId: id, label: `Lab report ${lab.docNo}`, before: { status: lab.status }, after: { status: "CANCELLED", reason } }, tx);
  });
}

/** Re-derive an equipment's cached oil status from its latest remaining reading. */
export async function refreshOilStatus(tx: Tx, equipmentId: string) {
  const last = await tx.oilReading.findFirst({ where: { equipmentId }, orderBy: { takenAt: "desc" } });
  await tx.customerEquipment.update({ where: { id: equipmentId }, data: { oilVerdict: last?.verdict ?? null, oilCheckedAt: last?.takenAt ?? null, oilAlert: last && last.verdict !== "PASS" ? last.flags : null } });
}
