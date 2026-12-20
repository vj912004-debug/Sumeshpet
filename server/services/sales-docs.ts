import Decimal from "decimal.js";
import { fanOutNotification } from "./messaging";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { writeAudit } from "../audit";
import { nextDocNo } from "../number-series";
import { computeTotals, placeOfSupply } from "@/lib/tax";
import { nextStatus, canDo, statusLabel, type DocAction, type SalesDocType } from "@/lib/doc-status";
import { canConvert, CONVERTIBLE_STATUSES, HEADER_COPY_FIELDS, lineBalances, statusAfterConversion, validateConversion } from "@/lib/conversions";
import { evaluateRules, priceMetrics } from "@/lib/approvals";
import { withRevision } from "@/lib/number-series";
import { BUSINESS_CONFIG, DOC_LABEL, DOC_ROUTE } from "@/lib/config";
import { salesDocSchema, milestoneSchema, type SalesDocInput } from "@/lib/schemas/sell";
import { BusinessError, emptyToNull, type ServiceCtx, type Tx } from "./types";
import type { z } from "zod";
import { onSalesDocPosted, beforeInvoiceCancel } from "./dispatch";
import { customerExposure } from "./accounts";
import { defaultLocation } from "./stock";

const toDate = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);

type AddressRow = { label: string; line1: string; line2: string | null; city: string; state: string; stateCode: string; pincode: string; gstin: string | null };
const snapshot = (a: AddressRow) => ({ label: a.label, line1: a.line1, line2: a.line2, city: a.city, state: a.state, stateCode: a.stateCode, pincode: a.pincode, gstin: a.gstin });

export const docDisplayNo = (d: { docNo: string; revision: number }) => withRevision(d.docNo, d.revision);

async function company(tx: Tx, companyId: string) {
  return tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { stateCode: true } });
}

async function assertDateInFy(tx: Tx, fyId: string, date: Date) {
  const fy = await tx.financialYear.findUniqueOrThrow({ where: { id: fyId } });
  if (fy.isClosed) throw new BusinessError(`FY ${fy.code} is closed. Switch to the current financial year to create documents.`);
  if (date < fy.startDate || date > fy.endDate) {
    throw new BusinessError(`Document date is outside FY ${fy.code}. Change the date or switch the financial year.`, { fieldErrors: { docDate: `Must be within FY ${fy.code}` } });
  }
}

/** Header snapshot + recomputed lines/totals. Server is the source of truth for every amount. */
async function buildDoc(ctx: ServiceCtx, data: z.output<typeof salesDocSchema>, tx: Tx) {
  const customer = await tx.customer.findFirst({
    where: { id: data.customerId, companyId: ctx.companyId },
    include: { addresses: true, contacts: true },
  });
  if (!customer) throw new BusinessError("Customer not found.", { fieldErrors: { customerId: "Pick a customer" } });
  if (!customer.isActive) throw new BusinessError(`${customer.name} is inactive. Reactivate the customer before creating documents.`);
  const billing = customer.addresses.find((a) => a.id === data.billingAddressId);
  if (!billing || billing.kind === "SITE") throw new BusinessError("Pick a billing address of this customer.", { fieldErrors: { billingAddressId: "Not a billing address of this customer" } });
  const shipping = data.shippingAddressId ? customer.addresses.find((a) => a.id === data.shippingAddressId) : billing;
  if (!shipping) throw new BusinessError("Pick a delivery/site address of this customer.", { fieldErrors: { shippingAddressId: "Not an address of this customer" } });
  const contact = data.contactId ? customer.contacts.find((c) => c.id === data.contactId) : null;

  const pos = placeOfSupply({ kind: data.kind, billingStateCode: billing.stateCode, shippingStateCode: shipping.stateCode, servicePosRule: BUSINESS_CONFIG.servicePosRule });
  const { stateCode } = await company(tx, ctx.companyId);
  const totals = computeTotals(data.lines, { supplierStateCode: stateCode, placeOfSupply: pos, reverseCharge: data.reverseCharge });

  const itemIds = data.lines.map((l) => l.itemId).filter((x): x is string => !!x);
  const items = itemIds.length ? await tx.item.findMany({ where: { id: { in: itemIds }, companyId: ctx.companyId } }) : [];
  const itemById = new Map(items.map((i) => [i.id, i]));

  const lines = data.lines.map((l, i) => {
    const r = totals.lines[i]!;
    const item = l.itemId ? itemById.get(l.itemId) : undefined;
    if (l.itemId && !item) throw new BusinessError(`Line ${i + 1}: item not found.`);
    return {
      lineNo: i + 1, itemId: l.itemId || null, description: l.description, hsnSac: l.hsnSac, uomCode: l.uomCode,
      qty: l.qty, rate: l.rate, discountPct: l.discountPct, taxRatePct: l.taxRatePct,
      taxableAmount: r.taxable, cgst: r.cgst, sgst: r.sgst, igst: r.igst, lineTotal: r.total,
      unitCost: item ? item.standardCost : null, sourceLineId: l.sourceLineId || null,
      rentalLineId: l.rentalLineId || null, periodFrom: toDate(l.periodFrom), periodTo: toDate(l.periodTo), billingNote: emptyToNull(l.billingNote), chargeKind: emptyToNull(l.chargeKind),
    };
  });

  const header = {
    kind: data.kind, docDate: toDate(data.docDate)!, customerId: customer.id, billingAddressId: billing.id, shippingAddressId: shipping.id,
    contactId: contact?.id ?? null, customerName: customer.name, billingGstin: billing.gstin, billingAddress: snapshot(billing),
    shippingAddress: snapshot(shipping), contactName: contact?.name ?? null, placeOfSupply: pos, isInterState: totals.isInterState,
    reverseCharge: data.reverseCharge, subtotal: totals.subtotal, discountTotal: totals.discountTotal, taxableTotal: totals.taxableTotal,
    cgstTotal: totals.cgstTotal, sgstTotal: totals.sgstTotal, igstTotal: totals.igstTotal, taxTotal: totals.taxTotal, roundOff: totals.roundOff,
    grandTotal: totals.grandTotal, validUntil: toDate(data.validUntil), customerPoNo: emptyToNull(data.customerPoNo),
    customerPoDate: toDate(data.customerPoDate), deliveryDate: toDate(data.deliveryDate), subject: emptyToNull(data.subject),
    paymentTerms: emptyToNull(data.paymentTerms), deliveryTerms: emptyToNull(data.deliveryTerms), warrantyTerms: emptyToNull(data.warrantyTerms),
    otherTerms: emptyToNull(data.otherTerms), notes: emptyToNull(data.notes), internalNotes: emptyToNull(data.internalNotes),
  };
  return { header, lines, customer, items: itemById };
}

/** Converted lines may not exceed what is still open on their source line (rule 2). */
async function checkSourceBalances(tx: Tx, lines: { sourceLineId: string | null; qty: Decimal.Value }[], excludeDocId?: string) {
  const srcIds = [...new Set(lines.map((l) => l.sourceLineId).filter((x): x is string => !!x))];
  if (!srcIds.length) return;
  const sources = await tx.salesDocLine.findMany({ where: { id: { in: srcIds } } });
  const children = await tx.salesDocLine.findMany({
    where: { sourceLineId: { in: srcIds }, docId: excludeDocId ? { not: excludeDocId } : undefined },
    include: { doc: { select: { status: true } } },
  });
  const bal = lineBalances(sources.map((s) => ({ id: s.id, qty: s.qty.toString() })), children.map((c) => ({ sourceLineId: c.sourceLineId, qty: c.qty.toString(), docStatus: c.doc.status })));
  const requested = srcIds.map((id) => ({ lineId: id, qty: lines.filter((l) => l.sourceLineId === id).reduce((s, l) => s.add(l.qty), new Decimal(0)).toString() }));
  const err = validateConversion(bal, requested);
  if (err) throw new BusinessError(err);
}

export async function saveSalesDoc(ctx: ServiceCtx, input: SalesDocInput & { leadId?: string | null }, tx: Tx = prisma) {
  const data = salesDocSchema.parse(input);
  const { header, lines } = await buildDoc(ctx, data, tx);
  await assertDateInFy(tx, ctx.fyId, header.docDate);

  if (!data.id) {
    const docNo = await nextDocNo({ companyId: ctx.companyId, docType: data.docType, fyId: ctx.fyId, branchId: null }, tx);
    const validUntil = header.validUntil ?? (data.docType === "QTN" ? new Date(header.docDate.getTime() + BUSINESS_CONFIG.quoteValidityDays * 86400000) : null);
    const doc = await tx.salesDoc.create({
      data: {
        ...header, validUntil, docType: data.docType, docNo, companyId: ctx.companyId, branchId: ctx.branchId, fyId: ctx.fyId,
        createdById: ctx.user?.id, salespersonId: ctx.user?.id, lines: { create: lines },
      },
    });
    if (data.docType === "SO") await resetMilestones(tx, doc.id, header.grandTotal);
    if (input.leadId) await linkLead(ctx, tx, input.leadId, doc);
    await writeAudit({ companyId: ctx.companyId, branchId: ctx.branchId, user: ctx.user, action: "create", entity: "SalesDoc", entityId: doc.id, label: `${DOC_LABEL[doc.docType]} ${doc.docNo}`, after: { docNo: doc.docNo, customer: doc.customerName, grandTotal: doc.grandTotal.toString() } }, tx);
    return doc;
  }

  const before = await tx.salesDoc.findFirst({ where: { id: data.id, companyId: ctx.companyId } });
  if (!before) throw new BusinessError("Document not found.");
  if (before.status !== "DRAFT") throw new BusinessError(`Only drafts can be edited; this ${DOC_LABEL[before.docType]?.toLowerCase()} is ${statusLabel(before.docType, before.status).toLowerCase()}. Use Revise to amend it.`);
  if (before.docType !== data.docType) throw new BusinessError("Document type cannot change.");
  await checkSourceBalances(tx, lines, before.id);
  await tx.salesDocLine.deleteMany({ where: { docId: before.id } });
  const after = await tx.salesDoc.update({ where: { id: before.id }, data: { ...header, updatedById: ctx.user?.id, lines: { create: lines } } });
  if (after.docType === "SO") await rescaleMilestones(tx, after.id, after.grandTotal.toString());
  await writeAudit({ companyId: ctx.companyId, branchId: ctx.branchId, user: ctx.user, action: "update", entity: "SalesDoc", entityId: after.id, label: `${DOC_LABEL[after.docType]} ${docDisplayNo(after)}`, before: pickAudit(before), after: pickAudit(after) }, tx);
  return after;
}

const pickAudit = (d: { customerName: string; grandTotal: Prisma.Decimal; docDate: Date; status: string; placeOfSupply: string; validUntil: Date | null; customerPoNo: string | null; subject: string | null }) => ({
  customer: d.customerName, grandTotal: d.grandTotal.toString(), docDate: d.docDate, status: d.status, placeOfSupply: d.placeOfSupply, validUntil: d.validUntil, customerPoNo: d.customerPoNo, subject: d.subject,
});

async function linkLead(ctx: ServiceCtx, tx: Tx, leadId: string, doc: { id: string; docNo: string; docType: string }) {
  const lead = await tx.lead.findFirst({ where: { id: leadId, companyId: ctx.companyId } });
  if (!lead) return;
  await tx.documentLink.create({ data: { companyId: ctx.companyId, parentType: "LEAD", parentId: lead.id, parentNo: lead.docNo, childType: doc.docType, childId: doc.id, childNo: doc.docNo } });
  if (["NEW", "CONTACTED", "QUALIFIED"].includes(lead.stage)) {
    await tx.lead.update({ where: { id: lead.id }, data: { stage: "QUOTED" } });
    await tx.leadActivity.create({ data: { leadId: lead.id, kind: "STAGE", note: `Quotation ${doc.docNo} created`, userId: ctx.user?.id, userName: ctx.user?.name } });
  }
}

// ── Payment milestones (SO) ───────────────────────────────────

async function resetMilestones(tx: Tx, docId: string, grandTotal: Decimal.Value) {
  await tx.paymentMilestone.deleteMany({ where: { docId } });
  const gt = new Decimal(grandTotal);
  const ms = BUSINESS_CONFIG.defaultMilestones;
  let allocated = new Decimal(0);
  await tx.paymentMilestone.createMany({
    data: ms.map((m, i) => {
      const amount = i === ms.length - 1 ? gt.sub(allocated) : gt.mul(m.percent).div(100).toDecimalPlaces(2);
      allocated = allocated.add(amount);
      return { docId, seq: i + 1, kind: m.kind, label: m.label, percent: m.percent, amount: amount.toFixed(2), dueDays: m.dueDays };
    }),
  });
}

async function rescaleMilestones(tx: Tx, docId: string, grandTotal: string) {
  const ms = await tx.paymentMilestone.findMany({ where: { docId }, orderBy: { seq: "asc" } });
  if (!ms.length) return resetMilestones(tx, docId, grandTotal);
  const gt = new Decimal(grandTotal);
  let allocated = new Decimal(0);
  for (const [i, m] of ms.entries()) {
    const amount = i === ms.length - 1 ? gt.sub(allocated) : gt.mul(m.percent.toString()).div(100).toDecimalPlaces(2);
    allocated = allocated.add(amount);
    await tx.paymentMilestone.update({ where: { id: m.id }, data: { amount: amount.toFixed(2) } });
  }
}

export async function saveMilestones(ctx: ServiceCtx, docId: string, input: z.input<typeof milestoneSchema>[]) {
  const ms = input.map((m) => milestoneSchema.parse(m));
  const total = ms.reduce((s, m) => s.add(m.percent), new Decimal(0));
  if (!total.eq(100)) throw new BusinessError(`Milestones must add up to 100% (now ${total.toString()}%).`);
  return prisma.$transaction(async (tx) => {
    const doc = await tx.salesDoc.findFirst({ where: { id: docId, companyId: ctx.companyId, docType: "SO" } });
    if (!doc) throw new BusinessError("Sales order not found.");
    if (["CANCELLED", "CLOSED"].includes(doc.status)) throw new BusinessError("This sales order is closed.");
    const existing = await tx.paymentMilestone.findMany({ where: { docId } });
    if (existing.some((m) => m.status !== "PENDING")) throw new BusinessError("Milestones already invoiced or received cannot be re-planned.");
    await tx.paymentMilestone.deleteMany({ where: { docId } });
    const gt = new Decimal(doc.grandTotal.toString());
    let allocated = new Decimal(0);
    await tx.paymentMilestone.createMany({
      data: ms.map((m, i) => {
        const amount = i === ms.length - 1 ? gt.sub(allocated) : gt.mul(m.percent).div(100).toDecimalPlaces(2);
        allocated = allocated.add(amount);
        return { docId, seq: i + 1, kind: m.kind, label: m.label, percent: m.percent, amount: amount.toFixed(2), dueDays: m.dueDays ?? null };
      }),
    });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "SalesDoc", entityId: doc.id, label: `Payment plan · ${doc.docNo}`, before: Object.fromEntries(existing.map((m) => [m.label, m.percent.toString() + "%"])), after: Object.fromEntries(ms.map((m) => [m.label, m.percent + "%"])) }, tx);
  });
}

// ── Submit, approvals, status actions ─────────────────────────

async function notifyRole(tx: Tx, companyId: string, roleKey: string, n: { title: string; body?: string; href: string; kind?: string; entityId?: string }) {
  const users = await tx.user.findMany({ where: { companyId, isActive: true, role: { key: { in: [roleKey, "owner"] } } }, select: { id: true } });
  if (!users.length) return;
  await tx.notification.createMany({ data: users.map((u) => ({ companyId, userId: u.id, kind: n.kind ?? "attention", title: n.title, body: n.body, href: n.href, entity: "SalesDoc", entityId: n.entityId, dueAt: new Date() })) });
  await fanOutNotification(tx, companyId, users.map((u) => u.id), { kind: n.kind ?? "attention", title: n.title, body: n.body, href: n.href });
}

async function docMetrics(tx: Tx, doc: { id: string; companyId: string; docType: string; kind: string; grandTotal: Prisma.Decimal; customerId: string }) {
  const lines = await tx.salesDocLine.findMany({ where: { docId: doc.id }, include: { item: { select: { floorPrice: true } } } });
  const sourceIds = lines.map((l) => l.sourceLineId).filter((x): x is string => !!x);
  const sources = sourceIds.length ? await tx.salesDocLine.findMany({ where: { id: { in: sourceIds } }, select: { id: true, rate: true, discountPct: true } }) : [];
  const srcById = new Map(sources.map((x) => [x.id, x]));
  const { maxDiscountPct, belowFloorLines, carriedLines } = priceMetrics(lines.map((l) => {
    const src = l.sourceLineId ? srcById.get(l.sourceLineId) : undefined;
    return { rate: l.rate.toString(), discountPct: l.discountPct.toString(), floorPrice: l.item?.floorPrice.toString() ?? null, source: src ? { rate: src.rate.toString(), discountPct: src.discountPct.toString() } : null };
  }));
  const customer = await tx.customer.findUniqueOrThrow({ where: { id: doc.customerId } });
  // Credit rule 5: ledger outstanding + this document against the limit, and the oldest overdue invoice.
  // Rental and service invoices from billing runs are not dispatch decisions and are not held.
  const credit = doc.docType === "SO" || (doc.docType === "TI" && doc.kind === "MACHINE");
  const exposure = credit ? await customerExposure(tx, doc.companyId, doc.customerId) : null;
  return {
    docType: doc.docType, maxDiscountPct, carriedLines, grandTotal: doc.grandTotal.toString(),
    creditExposure: exposure ? new Decimal(exposure.outstanding).add(doc.grandTotal.toString()).toString() : undefined,
    creditLimit: exposure ? customer.creditLimit.toString() : undefined, overdueDays: exposure?.overdueDays ?? 0, belowFloorLines,
  };
}

export async function submitDoc(ctx: ServiceCtx, docId: string, tx: Tx = prisma) {
  const doc = await tx.salesDoc.findFirst({ where: { id: docId, companyId: ctx.companyId } });
  if (!doc) throw new BusinessError("Document not found.");
  const lineCount = await tx.salesDocLine.count({ where: { docId } });
  if (!lineCount) throw new BusinessError("Add at least one line before submitting.");
  if (doc.docType === "QTN" && doc.validUntil && doc.validUntil < doc.docDate) throw new BusinessError("Valid-until date is before the quote date.");
  if (doc.docType === "CPO" && !doc.customerPoNo) throw new BusinessError("Enter the customer's PO number before accepting it.", { fieldErrors: { customerPoNo: "Required" } });

  const rules = await tx.approvalRule.findMany({ where: { companyId: ctx.companyId, isActive: true } });
  const metrics = await docMetrics(tx, doc);
  const triggered = evaluateRules(rules.map((r) => ({ ...r, threshold: r.threshold.toString() })), metrics);
  const status = nextStatus(doc.docType as SalesDocType, doc.status, "submit", triggered.length > 0);
  const href = `${DOC_ROUTE[doc.docType]}/${doc.id}`;
  const no = docDisplayNo(doc);

  await tx.salesDoc.update({ where: { id: doc.id }, data: { status, updatedById: ctx.user?.id, ...(status === "APPROVED" ? { approvedById: ctx.user?.id, approvedAt: new Date() } : {}) } });
  for (const t of triggered) {
    await tx.approvalRequest.create({
      data: { companyId: ctx.companyId, docType: doc.docType, docId: doc.id, docNo: no, ruleId: t.ruleId, metric: t.metric, reason: t.reason, approverRoleKey: t.approverRoleKey, requestedById: ctx.user?.id, requestedByName: ctx.user?.name },
    });
    await notifyRole(tx, ctx.companyId, t.approverRoleKey, { title: `Approve ${DOC_LABEL[doc.docType]?.toLowerCase()} ${no}`, body: `${doc.customerName} · ${t.reason}`, href, entityId: doc.id });
  }
  if (status === "APPROVED" && doc.docType === "SO") {
    const n = await tx.paymentMilestone.count({ where: { docId: doc.id } });
    if (!n) await resetMilestones(tx, doc.id, doc.grandTotal.toString());
  }
  if (status === "APPROVED" && (doc.docType === "TI" || doc.docType === "CN")) await onSalesDocPosted(tx, ctx, doc.id);
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "SalesDoc", entityId: doc.id, label: `${DOC_LABEL[doc.docType]} ${no}`, before: { status: doc.status }, after: { status, ...(triggered.length ? { approvalNeeded: triggered.map((t) => t.reason).join(" ") } : {}), ...(metrics.carriedLines ? { approvedPriceCarried: `${metrics.carriedLines} line(s) keep the price approved on the source document` } : {}) } }, tx);
  return { status, triggered };
}

/** Approve or reject one approval request. The doc is approved when no request remains pending. */
export async function decideApproval(ctx: ServiceCtx & { roleKey: string }, requestId: string, approve: boolean, comment?: string) {
  return prisma.$transaction(async (tx) => {
    const req = await tx.approvalRequest.findFirst({ where: { id: requestId, companyId: ctx.companyId } });
    if (!req) throw new BusinessError("Approval request not found.");
    if (req.status !== "PENDING") throw new BusinessError("This request has already been decided.");
    if (ctx.roleKey !== "owner" && ctx.roleKey !== req.approverRoleKey) throw new BusinessError("This approval is assigned to another role.");
    if (!approve && !comment?.trim()) throw new BusinessError("Give a reason when rejecting, so the requester knows what to change.");
    const doc = await tx.salesDoc.findUniqueOrThrow({ where: { id: req.docId } });
    if (doc.status !== "PENDING_APPROVAL") throw new BusinessError("The document is no longer waiting for approval.");

    await tx.approvalRequest.update({ where: { id: req.id }, data: { status: approve ? "APPROVED" : "REJECTED", decidedById: ctx.user?.id, decidedByName: ctx.user?.name, decidedAt: new Date(), comment: comment?.trim() || null } });
    let newStatus = doc.status;
    if (!approve) {
      await tx.approvalRequest.updateMany({ where: { docId: doc.id, status: "PENDING" }, data: { status: "REJECTED", comment: "Closed: another approver rejected.", decidedAt: new Date() } });
      newStatus = nextStatus(doc.docType as SalesDocType, doc.status, "reject");
    } else if ((await tx.approvalRequest.count({ where: { docId: doc.id, status: "PENDING" } })) === 0) {
      newStatus = nextStatus(doc.docType as SalesDocType, doc.status, "approve");
    }
    if (newStatus !== doc.status) {
      await tx.salesDoc.update({ where: { id: doc.id }, data: { status: newStatus, ...(newStatus === "APPROVED" ? { approvedById: ctx.user?.id, approvedAt: new Date() } : {}) } });
      if (newStatus === "APPROVED" && doc.docType === "SO" && !(await tx.paymentMilestone.count({ where: { docId: doc.id } }))) await resetMilestones(tx, doc.id, doc.grandTotal.toString());
      if (newStatus === "APPROVED" && (doc.docType === "TI" || doc.docType === "CN")) await onSalesDocPosted(tx, ctx, doc.id);
    }
    if (req.requestedById) {
      await tx.notification.create({
        data: { companyId: ctx.companyId, userId: req.requestedById, kind: approve ? "success" : "overdue", title: `${req.docNo} ${approve ? "approved" : "rejected"} by ${ctx.user?.name}`, body: comment || req.reason, href: `${DOC_ROUTE[doc.docType]}/${doc.id}`, entity: "SalesDoc", entityId: doc.id },
      });
    }
    // the approver's own "please approve" notification is done
    await tx.notification.updateMany({ where: { entityId: doc.id, readAt: null, title: { startsWith: "Approve" } }, data: { readAt: new Date() } });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "SalesDoc", entityId: doc.id, label: `${DOC_LABEL[doc.docType]} ${req.docNo}`, before: { status: doc.status }, after: { status: newStatus, decision: approve ? "approved" : "rejected", comment: comment ?? null } }, tx);
    return { status: newStatus };
  });
}

export async function docAction(ctx: ServiceCtx, docId: string, action: Exclude<DocAction, "submit" | "approve" | "reject" | "revise">, reason?: string) {
  return prisma.$transaction(async (tx) => {
    const doc = await tx.salesDoc.findFirst({ where: { id: docId, companyId: ctx.companyId } });
    if (!doc) throw new BusinessError("Document not found.");
    if ((action === "cancel" || action === "markLost") && !reason?.trim()) throw new BusinessError(action === "cancel" ? "A reason is required to cancel." : "Pick why the quote was lost.");
    if (action === "cancel") {
      const children = await tx.documentLink.count({ where: { parentId: doc.id } });
      const liveChildren = children ? await tx.salesDoc.count({ where: { id: { in: (await tx.documentLink.findMany({ where: { parentId: doc.id } })).map((l) => l.childId) }, status: { not: "CANCELLED" } } }) : 0;
      if (liveChildren) throw new BusinessError("Cancel the documents created from this one first.");
    }
    const status = nextStatus(doc.docType as SalesDocType, doc.status, action);
    if (action === "cancel" && (doc.docType === "TI" || doc.docType === "CN")) await beforeInvoiceCancel(tx, ctx, doc.id, reason!);
    await tx.salesDoc.update({
      where: { id: doc.id },
      data: {
        status, updatedById: ctx.user?.id,
        ...(action === "markSent" ? { sentAt: new Date() } : {}),
        ...(action === "markLost" ? { lostReason: reason } : {}),
        ...(action === "cancel" ? { cancelledReason: reason, cancelledAt: new Date() } : {}),
      },
    });
    if (action === "cancel" || action === "markLost") await tx.approvalRequest.updateMany({ where: { docId: doc.id, status: "PENDING" }, data: { status: "REJECTED", comment: `Closed: document ${action === "cancel" ? "cancelled" : "lost"}.`, decidedAt: new Date() } });
    if (action === "cancel" && doc.docType === "TI" && doc.rentalContractId) await rollbackRentalInvoice(tx, doc.id, doc.rentalContractId);
    if (action === "markLost") {
      const leadLink = await tx.documentLink.findFirst({ where: { childId: doc.id, parentType: "LEAD" } });
      if (leadLink) await tx.lead.update({ where: { id: leadLink.parentId }, data: { stage: "LOST", lostReason: reason } });
    }
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: action === "cancel" ? "cancel" : "status", entity: "SalesDoc", entityId: doc.id, label: `${DOC_LABEL[doc.docType]} ${docDisplayNo(doc)}`, before: { status: doc.status }, after: { status, ...(reason ? { reason } : {}) } }, tx);
    return { status };
  });
}

/**
 * A cancelled rental invoice releases what it billed: billed-up-to dates fall back to the
 * last non-cancelled invoice, minimum-period and transport flags reset, damages become billable again.
 */
async function rollbackRentalInvoice(tx: Tx, invoiceId: string, contractId: string) {
  const live = await tx.salesDocLine.findMany({
    where: { doc: { rentalContractId: contractId, docType: "TI", status: { not: "CANCELLED" }, id: { not: invoiceId } } },
    select: { rentalLineId: true, periodTo: true, chargeKind: true },
  });
  const lines = await tx.rentalContractLine.findMany({ where: { contractId } });
  for (const l of lines) {
    const mine = live.filter((x) => x.rentalLineId === l.id);
    const last = mine.filter((x) => x.chargeKind === "RENT" && x.periodTo).map((x) => x.periodTo!).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    await tx.rentalContractLine.update({ where: { id: l.id }, data: { billedUpTo: last, minChargeBilled: mine.some((x) => x.chargeKind === "MINIMUM") } });
  }
  await tx.rentalContract.update({ where: { id: contractId }, data: { transportBilled: live.some((x) => x.chargeKind === "TRANSPORT") } });
  await tx.damageAssessment.updateMany({ where: { invoiceId }, data: { status: "ASSESSED", invoiceId: null } });
}

/** Amend: new revision R(n+1) as Draft; the old version is kept as REVISED. */
export async function reviseDoc(ctx: ServiceCtx, docId: string) {
  return prisma.$transaction(async (tx) => {
    const doc = await tx.salesDoc.findFirst({ where: { id: docId, companyId: ctx.companyId }, include: { lines: true } });
    if (!doc) throw new BusinessError("Document not found.");
    if (!canDo(doc.docType as SalesDocType, doc.status, "revise")) throw new BusinessError(`A ${statusLabel(doc.docType, doc.status).toLowerCase()} ${DOC_LABEL[doc.docType]?.toLowerCase()} cannot be revised.`);
    const { id: _id, createdAt: _c, updatedAt: _u, lines, status: _s, approvedAt: _aa, approvedById: _ab, sentAt: _sa, lostReason: _lr, billingAddress, shippingAddress, packages: _pk, irn: _irn, signedQr: _qr, ackNo: _an, ackDate: _ad, einvoiceStatus: _es, ewbNo: _ewb, ewbStatus: _ews, paidAmount: _pa, ...rest } = doc;
    const rev = await tx.salesDoc.create({
      data: {
        ...rest, billingAddress: billingAddress ?? undefined, shippingAddress: shippingAddress ?? undefined,
        status: "DRAFT", revision: doc.revision + 1, revisedFromId: doc.id, createdById: ctx.user?.id, updatedById: null,
        lines: { create: lines.map(({ id: _lid, docId: _d, ...l }) => l) },
      },
    });
    await tx.salesDoc.update({ where: { id: doc.id }, data: { status: "REVISED" } });
    // the new revision inherits the old one's parents (e.g. the lead)
    const parents = await tx.documentLink.findMany({ where: { childId: doc.id } });
    for (const p of parents) await tx.documentLink.create({ data: { companyId: p.companyId, parentType: p.parentType, parentId: p.parentId, parentNo: p.parentNo, childType: p.childType, childId: rev.id, childNo: rev.docNo } });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "SalesDoc", entityId: rev.id, label: `${DOC_LABEL[doc.docType]} ${docDisplayNo(rev)}`, after: { revisedFrom: docDisplayNo(doc) } }, tx);
    return rev;
  });
}

// ── Convert ───────────────────────────────────────────────────

export async function getBalances(docId: string, tx: Tx = prisma) {
  const lines = await tx.salesDocLine.findMany({ where: { docId }, orderBy: { lineNo: "asc" } });
  const children = await tx.salesDocLine.findMany({ where: { sourceLineId: { in: lines.map((l) => l.id) } }, include: { doc: { select: { status: true } } } });
  return lineBalances(lines.map((l) => ({ id: l.id, qty: l.qty.toString() })), children.map((c) => ({ sourceLineId: c.sourceLineId, qty: c.qty.toString(), docStatus: c.doc.status })));
}

/**
 * Convert a document (or selected lines/quantities) into the next type.
 * Copies header, addresses, tax info, terms and lines; records links;
 * opens the target as Draft; updates the source to (Partially) Converted.
 */
export async function convertDoc(ctx: ServiceCtx, sourceId: string, target: SalesDocType, selection?: { lineId: string; qty: string }[]) {
  return prisma.$transaction(async (tx) => {
    const src = await tx.salesDoc.findFirst({ where: { id: sourceId, companyId: ctx.companyId }, include: { lines: { orderBy: { lineNo: "asc" } } } });
    if (!src) throw new BusinessError("Document not found.");
    if (!canConvert(src.docType as SalesDocType, target, src.kind)) throw new BusinessError(`A ${DOC_LABEL[src.docType]} cannot be converted to a ${DOC_LABEL[target]}.`);
    if (!CONVERTIBLE_STATUSES.includes(src.status)) throw new BusinessError(`Only approved documents can be converted; this one is ${statusLabel(src.docType, src.status).toLowerCase()}.`);

    const balances = await getBalances(src.id, tx);
    const sel = selection ?? balances.filter((b) => new Decimal(b.remaining).gt(0)).map((b) => ({ lineId: b.lineId, qty: b.remaining }));
    const err = validateConversion(balances, sel);
    if (err) throw new BusinessError(err);

    const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
    await assertDateInFy(tx, ctx.fyId, today);
    // Fields listed in HEADER_COPY_FIELDS (lib/conversions.ts), spelt out for type safety.
    const header = {
      kind: src.kind, customerId: src.customerId, billingAddressId: src.billingAddressId, shippingAddressId: src.shippingAddressId,
      contactId: src.contactId, customerName: src.customerName, billingGstin: src.billingGstin, contactName: src.contactName,
      placeOfSupply: src.placeOfSupply, reverseCharge: src.reverseCharge, customerPoNo: src.customerPoNo, customerPoDate: src.customerPoDate,
      deliveryDate: src.deliveryDate, subject: src.subject, paymentTerms: src.paymentTerms, deliveryTerms: src.deliveryTerms,
      warrantyTerms: src.warrantyTerms, otherTerms: src.otherTerms, notes: src.notes, salespersonId: src.salespersonId,
    } satisfies Partial<Record<(typeof HEADER_COPY_FIELDS)[number], unknown>>;
    const docNo = await nextDocNo({ companyId: ctx.companyId, docType: target, fyId: ctx.fyId, branchId: null }, tx);

    const { stateCode } = await company(tx, ctx.companyId);
    const chosen = sel.map((s) => ({ s, line: src.lines.find((l) => l.id === s.lineId)! }));
    const totals = computeTotals(chosen.map(({ s, line }) => ({ qty: s.qty, rate: line.rate.toString(), discountPct: line.discountPct.toString(), taxRatePct: line.taxRatePct.toString() })), { supplierStateCode: stateCode, placeOfSupply: src.placeOfSupply, reverseCharge: src.reverseCharge });

    const created = await tx.salesDoc.create({
      data: {
        ...header, billingAddress: src.billingAddress ?? undefined, shippingAddress: src.shippingAddress ?? undefined,
        docType: target, docNo, docDate: today, status: "DRAFT", companyId: ctx.companyId, branchId: ctx.branchId, fyId: ctx.fyId, createdById: ctx.user?.id,
        subtotal: totals.subtotal, discountTotal: totals.discountTotal, taxableTotal: totals.taxableTotal, cgstTotal: totals.cgstTotal, sgstTotal: totals.sgstTotal,
        igstTotal: totals.igstTotal, taxTotal: totals.taxTotal, roundOff: totals.roundOff, grandTotal: totals.grandTotal, isInterState: totals.isInterState,
        lines: {
          create: chosen.map(({ s, line }, i) => {
            const r = totals.lines[i]!;
            return {
              lineNo: i + 1, itemId: line.itemId, description: line.description, hsnSac: line.hsnSac, uomCode: line.uomCode, qty: s.qty, rate: line.rate,
              discountPct: line.discountPct, taxRatePct: line.taxRatePct, taxableAmount: r.taxable, cgst: r.cgst, sgst: r.sgst, igst: r.igst, lineTotal: r.total,
              unitCost: line.unitCost, sourceLineId: line.id,
            };
          }),
        },
      },
    });
    if (target === "SO") await resetMilestones(tx, created.id, totals.grandTotal);
    if (target === "TI" && src.kind === "MACHINE") {
      const fg = await defaultLocation(tx, ctx.companyId, "FG");
      if (fg) await tx.salesDoc.update({ where: { id: created.id }, data: { locationId: fg.id } });
    }
    await tx.documentLink.create({ data: { companyId: ctx.companyId, parentType: src.docType, parentId: src.id, parentNo: docDisplayNo(src), childType: target, childId: created.id, childNo: docNo } });

    const after = await getBalances(src.id, tx);
    const srcStatus = statusAfterConversion(after);
    await tx.salesDoc.update({ where: { id: src.id }, data: { status: srcStatus } });
    if (target === "SO") {
      const leadId = await findLeadAncestor(tx, src.id);
      if (leadId) {
        const lead = await tx.lead.update({ where: { id: leadId }, data: { stage: "WON" } });
        await tx.leadActivity.create({ data: { leadId, kind: "STAGE", note: `Won — sales order ${docNo} created`, userId: ctx.user?.id, userName: ctx.user?.name } });
        await tx.notification.updateMany({ where: { entity: "Lead", entityId: lead.id, readAt: null }, data: { readAt: new Date() } });
      }
    }
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "convert", entity: "SalesDoc", entityId: src.id, label: `${docDisplayNo(src)} → ${docNo}`, before: { status: src.status }, after: { status: srcStatus, createdDoc: docNo, lines: sel.length } }, tx);
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "SalesDoc", entityId: created.id, label: `${DOC_LABEL[target]} ${docNo}`, after: { convertedFrom: docDisplayNo(src), grandTotal: totals.grandTotal } }, tx);
    return created;
  });
}

/** Walk parent links upwards (QTN ← CPO ← PI …) to the originating lead, if any. */
async function findLeadAncestor(tx: Tx, docId: string, depth = 0): Promise<string | null> {
  if (depth > 8) return null;
  const parents = await tx.documentLink.findMany({ where: { childId: docId } });
  const lead = parents.find((p) => p.parentType === "LEAD");
  if (lead) return lead.parentId;
  for (const p of parents) {
    const found = await findLeadAncestor(tx, p.parentId, depth + 1);
    if (found) return found;
  }
  return null;
}

// ── Chain ─────────────────────────────────────────────────────
export { getChain, type ChainEntry } from "./chain";
