import { prisma } from "../db";
import { writeAudit } from "../audit";
import { nextDocNo } from "../number-series";
import { leadScore, LEAD_STAGES, LEAD_STAGE_LABEL } from "@/lib/lead-score";
import { leadSchema, type LeadInput } from "@/lib/schemas/sell";
import { GST_STATES } from "@/lib/gstin";
import { BusinessError, emptyToNull, type ServiceCtx, type Tx } from "./types";
import { saveCustomer } from "./masters";

async function rescore(tx: Tx, leadId: string) {
  const lead = await tx.lead.findUniqueOrThrow({ where: { id: leadId }, include: { activities: { orderBy: { createdAt: "desc" } } } });
  const engaged = lead.activities.filter((a) => a.kind !== "STAGE");
  const last = engaged[0]?.createdAt;
  const score = leadScore({
    source: lead.source,
    estimatedValue: Number(lead.estimatedValue),
    activities: engaged.length,
    daysSinceLastActivity: last ? Math.floor((Date.now() - last.getTime()) / 86400000) : null,
    hasCustomer: !!lead.customerId,
  });
  await tx.lead.update({ where: { id: leadId }, data: { score } });
  return score;
}

export async function saveLead(ctx: ServiceCtx, input: LeadInput, tx: Tx = prisma) {
  const d = leadSchema.parse(input);
  if (d.customerId) {
    const c = await tx.customer.findFirst({ where: { id: d.customerId, companyId: ctx.companyId } });
    if (!c) throw new BusinessError("Customer not found.");
  }
  const fields = {
    docDate: new Date(`${d.docDate}T00:00:00Z`), source: d.source, kind: d.kind, customerId: emptyToNull(d.customerId), companyName: d.companyName,
    contactName: emptyToNull(d.contactName), phone: emptyToNull(d.phone), email: emptyToNull(d.email), city: emptyToNull(d.city),
    stateCode: emptyToNull(d.stateCode), requirement: d.requirement, estimatedValue: d.estimatedValue, ownerId: emptyToNull(d.ownerId) ?? ctx.user?.id ?? null,
    nextFollowUpAt: d.nextFollowUpAt ? new Date(d.nextFollowUpAt) : null,
  };
  let lead;
  if (d.id) {
    const before = await tx.lead.findFirst({ where: { id: d.id, companyId: ctx.companyId } });
    if (!before) throw new BusinessError("Lead not found.");
    lead = await tx.lead.update({ where: { id: d.id }, data: { ...fields, updatedById: ctx.user?.id } });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "Lead", entityId: lead.id, label: `${lead.docNo} · ${lead.companyName}`, before, after: lead }, tx);
  } else {
    const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "LEAD", fyId: ctx.fyId, branchId: null }, tx);
    lead = await tx.lead.create({ data: { ...fields, docNo, companyId: ctx.companyId, branchId: ctx.branchId, fyId: ctx.fyId, createdById: ctx.user?.id } });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "Lead", entityId: lead.id, label: `${lead.docNo} · ${lead.companyName}`, after: fields }, tx);
  }
  if (fields.nextFollowUpAt && fields.ownerId) await scheduleFollowUpReminder(tx, ctx.companyId, lead.id, fields.ownerId, lead.docNo, lead.companyName, fields.nextFollowUpAt);
  await rescore(tx, lead.id);
  return lead;
}

async function scheduleFollowUpReminder(tx: Tx, companyId: string, leadId: string, userId: string, docNo: string, name: string, dueAt: Date) {
  // one open reminder per lead
  await tx.notification.deleteMany({ where: { entity: "Lead", entityId: leadId, readAt: null } });
  await tx.notification.create({ data: { companyId, userId, kind: "attention", title: `Follow up: ${name}`, body: `Lead ${docNo}`, href: `/sell/leads?id=${leadId}`, entity: "Lead", entityId: leadId, dueAt } });
}

export async function addLeadActivity(ctx: ServiceCtx, leadId: string, a: { kind: string; note: string; nextFollowUpAt?: string | null }) {
  if (!a.note.trim()) throw new BusinessError("Write a short note about the activity.");
  return prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findFirst({ where: { id: leadId, companyId: ctx.companyId } });
    if (!lead) throw new BusinessError("Lead not found.");
    await tx.leadActivity.create({ data: { leadId, kind: a.kind, note: a.note.trim(), userId: ctx.user?.id, userName: ctx.user?.name, doneAt: new Date() } });
    const next = a.nextFollowUpAt ? new Date(a.nextFollowUpAt) : null;
    await tx.lead.update({ where: { id: leadId }, data: { nextFollowUpAt: next, stage: lead.stage === "NEW" ? "CONTACTED" : lead.stage } });
    if (next) await scheduleFollowUpReminder(tx, ctx.companyId, leadId, lead.ownerId ?? ctx.user!.id, lead.docNo, lead.companyName, next);
    else await tx.notification.updateMany({ where: { entity: "Lead", entityId: leadId, readAt: null }, data: { readAt: new Date() } });
    return rescore(tx, leadId);
  });
}

export async function setLeadStage(ctx: ServiceCtx, leadId: string, stage: string, lostReason?: string) {
  if (!LEAD_STAGES.includes(stage as (typeof LEAD_STAGES)[number])) throw new BusinessError("Unknown stage.");
  if (stage === "LOST" && !lostReason?.trim()) throw new BusinessError("Pick why the lead was lost.");
  return prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findFirst({ where: { id: leadId, companyId: ctx.companyId } });
    if (!lead) throw new BusinessError("Lead not found.");
    if (lead.stage === stage) return lead;
    const updated = await tx.lead.update({ where: { id: leadId }, data: { stage, lostReason: stage === "LOST" ? lostReason : null, updatedById: ctx.user?.id } });
    await tx.leadActivity.create({ data: { leadId, kind: "STAGE", note: `${LEAD_STAGE_LABEL[lead.stage]} → ${LEAD_STAGE_LABEL[stage]}${lostReason ? ` (${lostReason})` : ""}`, userId: ctx.user?.id, userName: ctx.user?.name } });
    if (stage === "WON" || stage === "LOST") await tx.notification.updateMany({ where: { entity: "Lead", entityId: leadId, readAt: null }, data: { readAt: new Date() } });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "Lead", entityId: leadId, label: `${lead.docNo} · ${lead.companyName}`, before: { stage: lead.stage }, after: { stage, lostReason: lostReason ?? null } }, tx);
    return updated;
  });
}

/** One click: turn the lead's details into a customer master and link it. */
export async function createCustomerFromLead(ctx: ServiceCtx, leadId: string, address: { line1: string; city: string; stateCode: string; pincode: string; gstin?: string }) {
  return prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findFirst({ where: { id: leadId, companyId: ctx.companyId } });
    if (!lead) throw new BusinessError("Lead not found.");
    if (lead.customerId) throw new BusinessError("This lead is already linked to a customer.");
    const customer = await saveCustomer(ctx, {
      name: lead.companyName, type: "INDUSTRIAL", phone: lead.phone ?? "", email: lead.email ?? "", paymentTermsDays: 30, creditLimit: "0", openingBalance: "0",
      addresses: [{ label: "Head office", kind: "BOTH", gstin: address.gstin ?? "", line1: address.line1, city: address.city, state: GST_STATES[address.stateCode] ?? "", stateCode: address.stateCode, pincode: address.pincode, isDefaultBilling: true, isDefaultShipping: true }],
      contacts: lead.contactName ? [{ name: lead.contactName, phone: lead.phone ?? "", email: lead.email ?? "", isPrimary: true }] : [],
      confirmDuplicate: true,
    }, tx);
    await tx.lead.update({ where: { id: leadId }, data: { customerId: customer.id } });
    await rescore(tx, leadId);
    return customer;
  });
}
