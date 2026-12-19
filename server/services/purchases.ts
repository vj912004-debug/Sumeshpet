import Decimal from "decimal.js";
import { prisma } from "../db";
import { writeAudit } from "../audit";
import { nextDocNo } from "../number-series";
import { computeTotals } from "@/lib/tax";
import { lineBalances, validateConversion, statusAfterConversion } from "@/lib/conversions";
import { evaluateRules } from "@/lib/approvals";
import { PURCHASE_LABEL, PURCHASE_ROUTE, purchaseNextStatus, purchaseCanDo, purchaseCanConvert, PURCHASE_CONVERTIBLE, purchaseStatusLabel, threeWayMatch, tdsFor, grnCountedQty, type PurchaseDocType, type PurchaseAction } from "@/lib/purchase";
import { addDays, isoDate, todayIst } from "@/lib/dates";
import { isStocked } from "@/lib/stock";
import { QC_TEMPLATES } from "@/lib/make";
import { purchaseDocSchema, type PurchaseDocInput } from "@/lib/schemas/buy";
import { moveStock, reverseStock, defaultLocation } from "./stock";
import { postPurchaseBillVoucher, cancelVouchersFor } from "./accounts";
import { linkDocs } from "./chain";
import { notifyRole, clearNotifications } from "./notify";
import { BusinessError, emptyToNull, type ServiceCtx, type Tx } from "./types";

const toDate = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);
const D = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());
const href = (t: string, id: string) => `${PURCHASE_ROUTE[t as PurchaseDocType]}/${id}`;

async function assertFy(tx: Tx, fyId: string, d: Date) {
  const fy = await tx.financialYear.findUniqueOrThrow({ where: { id: fyId } });
  if (fy.isClosed) throw new BusinessError(`FY ${fy.code} is closed. Switch to the current financial year.`);
  if (d < fy.startDate || d > fy.endDate) throw new BusinessError(`Document date is outside FY ${fy.code}.`, { fieldErrors: { docDate: `Must be within FY ${fy.code}` } });
}

/** Lines + totals; tax follows the vendor's state against ours. Indents and RFQs carry no prices. */
async function build(ctx: ServiceCtx, data: ReturnType<typeof purchaseDocSchema.parse>, tx: Tx) {
  const company = await tx.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { stateCode: true } });
  const needsVendor = ["PO", "GRN", "BILL"].includes(data.docType);
  const vendor = data.vendorId ? await tx.vendor.findFirst({ where: { id: data.vendorId, companyId: ctx.companyId } }) : null;
  if (needsVendor && !vendor) throw new BusinessError("Pick a vendor.", { fieldErrors: { vendorId: "Pick a vendor" } });
  if (vendor && !vendor.isActive) throw new BusinessError(`${vendor.name} is inactive.`);
  if (data.docType === "BILL" && !data.vendorInvoiceNo) throw new BusinessError("Enter the vendor's invoice number.", { fieldErrors: { vendorInvoiceNo: "Required" } });
  if (data.docType === "RFQ" && data.rfqVendorIds.length < 1) throw new BusinessError("Pick the vendors to ask for quotes.", { fieldErrors: { rfqVendorIds: "Pick at least one vendor" } });
  const priced = needsVendor;
  const vendorState = vendor?.stateCode ?? company.stateCode;
  const totals = computeTotals(data.lines.map((l) => (priced ? l : { ...l, rate: "0" })), { supplierStateCode: vendorState, placeOfSupply: company.stateCode, reverseCharge: false });
  const items = await tx.item.findMany({ where: { id: { in: data.lines.map((l) => l.itemId).filter((x): x is string => !!x) }, companyId: ctx.companyId } });
  const lines = data.lines.map((l, i) => {
    const r = totals.lines[i]!;
    if (l.itemId && !items.some((x) => x.id === l.itemId)) throw new BusinessError(`Line ${i + 1}: item not found.`);
    const accepted = data.docType === "GRN" ? D(l.acceptedQty === "" || l.acceptedQty == null ? D(l.qty).sub(D(l.rejectedQty || 0)) : l.acceptedQty) : null;
    const rejected = data.docType === "GRN" ? D(l.qty).sub(accepted!) : null;
    if (accepted && (accepted.lt(0) || rejected!.lt(0))) throw new BusinessError(`Line ${i + 1}: accepted + rejected must equal the quantity received.`);
    return {
      lineNo: i + 1, itemId: l.itemId || null, description: l.description, hsnSac: l.hsnSac, uomCode: l.uomCode, qty: l.qty,
      rate: priced ? l.rate : "0", discountPct: priced ? l.discountPct : "0", taxRatePct: l.taxRatePct,
      taxableAmount: r.taxable, cgst: r.cgst, sgst: r.sgst, igst: r.igst, lineTotal: r.total, sourceLineId: l.sourceLineId || null,
      acceptedQty: accepted?.toFixed(3) ?? null, rejectedQty: rejected?.toFixed(3) ?? null, requiredBy: toDate(l.requiredBy), workOrderId: l.workOrderId || null,
    };
  });
  let tds = { ratePct: "0", amount: "0.00" };
  if (data.docType === "BILL" && vendor) tds = tdsFor(data.tdsSection ?? vendor.tdsSection, totals.taxableTotal, { pan: vendor.pan });
  const header = {
    docDate: toDate(data.docDate)!, vendorId: vendor?.id ?? null, vendorName: vendor?.name ?? null, vendorGstin: vendor?.gstin ?? null, vendorStateCode: vendor?.stateCode ?? null,
    placeOfSupply: company.stateCode, isInterState: totals.isInterState, subtotal: totals.subtotal, discountTotal: totals.discountTotal, taxableTotal: totals.taxableTotal,
    cgstTotal: totals.cgstTotal, sgstTotal: totals.sgstTotal, igstTotal: totals.igstTotal, taxTotal: totals.taxTotal, roundOff: totals.roundOff, grandTotal: totals.grandTotal,
    requiredBy: toDate(data.requiredBy), locationId: data.locationId || null, paymentTerms: emptyToNull(data.paymentTerms), deliveryTerms: emptyToNull(data.deliveryTerms),
    rfqVendorIds: data.rfqVendorIds, vendorInvoiceNo: emptyToNull(data.vendorInvoiceNo), vendorInvoiceDate: toDate(data.vendorInvoiceDate), challanNo: emptyToNull(data.challanNo),
    vehicleNo: emptyToNull(data.vehicleNo), tdsSection: data.docType === "BILL" ? (data.tdsSection ?? vendor?.tdsSection ?? null) : null, tdsRatePct: tds.ratePct, tdsAmount: tds.amount,
    netPayable: data.docType === "BILL" ? D(totals.grandTotal).sub(tds.amount).toFixed(2) : "0", costCentre: emptyToNull(data.costCentre), notes: emptyToNull(data.notes),
    source: data.source, workOrderId: data.workOrderId || null,
    dueDate: data.docType === "BILL" ? toDate(addDays(data.vendorInvoiceDate || data.docDate, vendor?.paymentTermsDays ?? 30)) : null,
  };
  return { header, lines };
}

/** A line converted from a source may not exceed what is open on it (GRN counts accepted quantity only). */
async function sourceBalances(tx: Tx, sourceLineIds: string[], excludeDocId?: string) {
  const sources = await tx.purchaseDocLine.findMany({ where: { id: { in: sourceLineIds } } });
  const children = await tx.purchaseDocLine.findMany({ where: { sourceLineId: { in: sourceLineIds }, docId: excludeDocId ? { not: excludeDocId } : undefined }, include: { doc: { select: { status: true, docType: true } } } });
  return lineBalances(
    sources.map((s) => ({ id: s.id, qty: s.qty.toString() })),
    children.map((c) => ({ sourceLineId: c.sourceLineId, qty: (c.doc.docType === "GRN" ? grnCountedQty({ qty: c.qty.toString(), acceptedQty: c.acceptedQty?.toString() }) : D(c.qty)).toString(), docStatus: c.doc.status })),
  );
}

async function checkSources(tx: Tx, lines: { sourceLineId: string | null; qty: string; acceptedQty: string | null }[], docType: string, excludeDocId?: string) {
  const ids = [...new Set(lines.map((l) => l.sourceLineId).filter((x): x is string => !!x))];
  if (!ids.length) return;
  const bal = await sourceBalances(tx, ids, excludeDocId);
  const req = ids.map((id) => ({ lineId: id, qty: lines.filter((l) => l.sourceLineId === id).reduce((s, l) => s.add(docType === "GRN" ? D(l.acceptedQty ?? l.qty) : D(l.qty)), new Decimal(0)).toString() }));
  const err = validateConversion(bal, req.filter((r) => D(r.qty).gt(0)));
  if (err && !err.startsWith("Select at least")) throw new BusinessError(err);
}

export async function savePurchaseDoc(ctx: ServiceCtx, input: PurchaseDocInput, tx: Tx = prisma) {
  const data = purchaseDocSchema.parse(input);
  const { header, lines } = await build(ctx, data, tx);
  await assertFy(tx, ctx.fyId, header.docDate);
  if (!data.id) {
    await checkSources(tx, lines, data.docType);
    const docNo = await nextDocNo({ companyId: ctx.companyId, docType: data.docType, fyId: ctx.fyId }, tx);
    const doc = await tx.purchaseDoc.create({ data: { ...header, docType: data.docType, docNo, companyId: ctx.companyId, branchId: ctx.branchId, fyId: ctx.fyId, createdById: ctx.user?.id, lines: { create: lines } } });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "PurchaseDoc", entityId: doc.id, label: `${PURCHASE_LABEL[data.docType]} ${docNo}`, after: { vendor: doc.vendorName, grandTotal: doc.grandTotal.toString() } }, tx);
    return doc;
  }
  const before = await tx.purchaseDoc.findFirst({ where: { id: data.id, companyId: ctx.companyId } });
  if (!before) throw new BusinessError("Document not found.");
  if (before.status !== "DRAFT") throw new BusinessError(`Only drafts can be edited; this one is ${purchaseStatusLabel(before.docType, before.status).toLowerCase()}.`);
  if (before.docType !== data.docType) throw new BusinessError("Document type cannot change.");
  await checkSources(tx, lines, data.docType, before.id);
  await tx.purchaseDocLine.deleteMany({ where: { docId: before.id } });
  const after = await tx.purchaseDoc.update({ where: { id: before.id }, data: { ...header, updatedById: ctx.user?.id, lines: { create: lines } } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "PurchaseDoc", entityId: after.id, label: `${PURCHASE_LABEL[after.docType as PurchaseDocType]} ${after.docNo}`, before: { vendor: before.vendorName, grandTotal: before.grandTotal.toString(), docDate: before.docDate }, after: { vendor: after.vendorName, grandTotal: after.grandTotal.toString(), docDate: after.docDate } }, tx);
  return after;
}

// ── Submit / post ────────────────────────────────────────────

/**
 * Submit: indent and PO go through approval rules (value); a GRN posts stock in;
 * a bill is 3-way matched — a mismatch waits for approval — then posted to the ledgers.
 */
export async function submitPurchaseDoc(ctx: ServiceCtx, id: string, tx: Tx) {
  const doc = await tx.purchaseDoc.findFirst({ where: { id, companyId: ctx.companyId }, include: { lines: { orderBy: { lineNo: "asc" }, include: { item: true } } } });
  if (!doc) throw new BusinessError("Document not found.");
  if (!doc.lines.length) throw new BusinessError("Add at least one line before submitting.");
  const t = doc.docType as PurchaseDocType;
  const triggered: { reason: string; approverRoleKey: string; ruleId: string | null; metric: string }[] = [];

  if (t === "PO" || t === "IND") {
    if (t === "PO" && doc.lines.some((l) => D(l.rate).lte(0))) throw new BusinessError("Every PO line needs a rate.");
    const rules = await tx.approvalRule.findMany({ where: { companyId: ctx.companyId, isActive: true, docType: t } });
    triggered.push(...evaluateRules(rules.map((r) => ({ ...r, threshold: r.threshold.toString() })), { docType: t, maxDiscountPct: doc.lines.reduce((m, l) => Decimal.max(m, D(l.discountPct)), new Decimal(0)).toString(), grandTotal: doc.grandTotal.toString() }));
  }
  if (t === "GRN") {
    if (!doc.locationId) throw new BusinessError("Pick the store the goods are received into.", { fieldErrors: { locationId: "Required" } });
    await checkSources(tx, doc.lines.map((l) => ({ sourceLineId: l.sourceLineId, qty: l.qty.toString(), acceptedQty: l.acceptedQty?.toString() ?? null })), "GRN", doc.id);
  }
  let matchStatus: string | null = null;
  let matchNotes: unknown = null;
  if (t === "BILL") {
    const dup = await tx.purchaseDoc.findFirst({ where: { companyId: ctx.companyId, docType: "BILL", vendorId: doc.vendorId, vendorInvoiceNo: doc.vendorInvoiceNo, status: { not: "CANCELLED" }, id: { not: doc.id } } });
    if (dup) throw new BusinessError(`Vendor invoice ${doc.vendorInvoiceNo} is already booked as ${dup.docNo}.`);
    const match = await matchBill(tx, doc);
    matchStatus = match.status;
    matchNotes = match.lines.filter((l) => !l.ok);
    if (match.status === "MISMATCH") triggered.push({ reason: `3-way match: ${match.lines.filter((l) => !l.ok).flatMap((l) => l.issues.map((i) => `line ${l.lineNo}: ${i}`)).join(" ")}`, approverRoleKey: "accounts", ruleId: null, metric: "THREE_WAY_MATCH" });
  }

  const status = purchaseNextStatus(t, doc.status, "submit", triggered.length > 0);
  const finalStatus = t === "RFQ" ? "SENT" : status;
  await tx.purchaseDoc.update({ where: { id: doc.id }, data: { status: finalStatus, updatedById: ctx.user?.id, matchStatus, matchNotes: matchNotes as never, ...(finalStatus === "APPROVED" ? { approvedById: ctx.user?.id, approvedAt: new Date() } : {}), ...(t === "RFQ" ? { sentAt: new Date() } : {}) } });
  for (const tr of triggered) {
    await tx.approvalRequest.create({ data: { companyId: ctx.companyId, docType: t, docId: doc.id, docNo: doc.docNo, ruleId: tr.ruleId, metric: tr.metric, reason: tr.reason, approverRoleKey: tr.approverRoleKey, requestedById: ctx.user?.id, requestedByName: ctx.user?.name } });
    await notifyRole(tx, ctx.companyId, tr.approverRoleKey, { title: `Approve ${PURCHASE_LABEL[t].toLowerCase()} ${doc.docNo}`, body: `${doc.vendorName ?? ""} · ${tr.reason}`.slice(0, 300), href: href(t, doc.id), entity: "PurchaseDoc", entityId: doc.id });
  }
  if (finalStatus === "APPROVED") await onApproved(tx, ctx, doc.id);
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "PurchaseDoc", entityId: doc.id, label: `${PURCHASE_LABEL[t]} ${doc.docNo}`, before: { status: doc.status }, after: { status: finalStatus, ...(triggered.length ? { approvalNeeded: triggered.map((x) => x.reason).join(" ") } : {}) } }, tx);
  return { status: finalStatus, triggered };
}

async function matchBill(tx: Tx, doc: { id: string; lines: { lineNo: number; description: string; qty: unknown; rate: unknown; sourceLineId: string | null }[] }) {
  const srcIds = doc.lines.map((l) => l.sourceLineId).filter((x): x is string => !!x);
  const sources = await tx.purchaseDocLine.findMany({ where: { id: { in: srcIds } }, include: { doc: { select: { docType: true } } } });
  const poLineIds = sources.map((s) => (s.doc.docType === "GRN" ? s.sourceLineId : s.id)).filter((x): x is string => !!x);
  const poLines = await tx.purchaseDocLine.findMany({ where: { id: { in: poLineIds } } });
  const billedBefore = await tx.purchaseDocLine.findMany({ where: { sourceLineId: { in: srcIds }, docId: { not: doc.id }, doc: { docType: "BILL", status: { notIn: ["CANCELLED", "DRAFT"] } } } });
  return threeWayMatch(doc.lines.map((l) => {
    const src = sources.find((s) => s.id === l.sourceLineId);
    const po = src ? poLines.find((p) => p.id === (src.doc.docType === "GRN" ? src.sourceLineId : src.id)) : null;
    return {
      lineNo: l.lineNo, description: l.description, billQty: String(l.qty), billRate: String(l.rate), poRate: po ? po.rate.toString() : null,
      receivedQty: src?.doc.docType === "GRN" ? (src.acceptedQty ?? src.qty).toString() : null, poQty: src?.doc.docType === "PO" ? src.qty.toString() : null,
      billedBefore: billedBefore.filter((b) => b.sourceLineId === l.sourceLineId).reduce((s, b) => s.add(b.qty.toString()), new Decimal(0)).toString(),
    };
  }));
}

/** Effects of a purchase document becoming approved / posted. */
async function onApproved(tx: Tx, ctx: ServiceCtx, id: string) {
  const doc = await tx.purchaseDoc.findUniqueOrThrow({ where: { id }, include: { lines: { include: { item: true } } } });
  if (doc.docType === "GRN") {
    for (const l of doc.lines) {
      if (!l.itemId || !l.item || !isStocked(l.item.type)) continue;
      const acc = D(l.acceptedQty ?? l.qty);
      if (acc.gt(0)) await moveStock(tx, ctx, { itemId: l.itemId, locationId: doc.locationId!, qty: acc.toFixed(3), rate: D(l.taxableAmount).div(D(l.qty)).toFixed(4), refType: "GRN", refId: doc.id, refNo: doc.docNo, refLineId: l.id, date: isoDate(doc.docDate), note: doc.vendorName });
      if (D(l.rate).gt(0)) await tx.item.update({ where: { id: l.itemId }, data: { lastPurchaseRate: l.rate } });
      // incoming inspection for raw material and bought-out parts
      if (["RAW", "BOUGHT_OUT"].includes(l.item.type) && acc.gt(0)) {
        const qcNo = await nextDocNo({ companyId: ctx.companyId, docType: "QC", fyId: ctx.fyId }, tx);
        await tx.qcInspection.create({ data: { companyId: ctx.companyId, fyId: ctx.fyId, createdById: ctx.user?.id, docNo: qcNo, kind: "INCOMING", purchaseDocId: doc.id, purchaseLineId: l.id, itemId: l.itemId, itemName: l.description, refNo: doc.docNo, qtyInspected: acc.toFixed(3), checks: QC_TEMPLATES.INCOMING!.map((c) => ({ ...c, observed: "", ok: true })) } });
        await tx.purchaseDocLine.update({ where: { id: l.id }, data: { qcStatus: "PENDING" } });
      }
    }
    await notifyRole(tx, ctx.companyId, "qc", { title: `Incoming inspection for ${doc.docNo}`, body: doc.vendorName ?? undefined, href: "/make/qc", entity: "PurchaseDoc", entityId: doc.id });
  }
  if (doc.docType === "BILL") await postPurchaseBillVoucher(tx, ctx, doc.id);
  // the source of a converted document moves to (partially) converted
  await refreshSourceStatus(tx, doc.lines.map((l) => l.sourceLineId));
}

async function refreshSourceStatus(tx: Tx, sourceLineIds: (string | null)[]) {
  const ids = [...new Set(sourceLineIds.filter((x): x is string => !!x))];
  if (!ids.length) return;
  const docIds = [...new Set((await tx.purchaseDocLine.findMany({ where: { id: { in: ids } }, select: { docId: true } })).map((l) => l.docId))];
  for (const docId of docIds) {
    const src = await tx.purchaseDoc.findUniqueOrThrow({ where: { id: docId }, include: { lines: true } });
    if (!PURCHASE_CONVERTIBLE.includes(src.status) && src.status !== "CONVERTED") continue;
    const bal = await sourceBalances(tx, src.lines.map((l) => l.id));
    const anyConverted = bal.some((b) => D(b.converted).gt(0));
    const status = anyConverted ? statusAfterConversion(bal) : src.docType === "PO" && src.sentAt ? "SENT" : "APPROVED";
    if (status !== src.status) await tx.purchaseDoc.update({ where: { id: src.id }, data: { status } });
  }
}

export async function decidePurchaseApproval(ctx: ServiceCtx & { roleKey: string }, requestId: string, approve: boolean, comment: string | undefined, tx: Tx) {
  const req = await tx.approvalRequest.findFirst({ where: { id: requestId, companyId: ctx.companyId } });
  if (!req) throw new BusinessError("Approval request not found.");
  if (req.status !== "PENDING") throw new BusinessError("This request has already been decided.");
  if (ctx.roleKey !== "owner" && ctx.roleKey !== req.approverRoleKey) throw new BusinessError("This approval is assigned to another role.");
  if (!approve && !comment?.trim()) throw new BusinessError("Give a reason when rejecting.");
  const doc = await tx.purchaseDoc.findUniqueOrThrow({ where: { id: req.docId } });
  if (doc.status !== "PENDING_APPROVAL") throw new BusinessError("The document is no longer waiting for approval.");
  await tx.approvalRequest.update({ where: { id: req.id }, data: { status: approve ? "APPROVED" : "REJECTED", decidedById: ctx.user?.id, decidedByName: ctx.user?.name, decidedAt: new Date(), comment: comment?.trim() || null } });
  let status = doc.status;
  if (!approve) {
    await tx.approvalRequest.updateMany({ where: { docId: doc.id, status: "PENDING" }, data: { status: "REJECTED", comment: "Closed: another approver rejected.", decidedAt: new Date() } });
    status = purchaseNextStatus(doc.docType as PurchaseDocType, doc.status, "reject");
  } else if ((await tx.approvalRequest.count({ where: { docId: doc.id, status: "PENDING" } })) === 0) {
    status = purchaseNextStatus(doc.docType as PurchaseDocType, doc.status, "approve");
  }
  if (status !== doc.status) {
    await tx.purchaseDoc.update({ where: { id: doc.id }, data: { status, ...(status === "APPROVED" ? { approvedById: ctx.user?.id, approvedAt: new Date(), ...(doc.matchStatus === "MISMATCH" ? { matchStatus: "OVERRIDDEN" } : {}) } : {}) } });
    if (status === "APPROVED") await onApproved(tx, ctx, doc.id);
  }
  if (req.requestedById) await tx.notification.create({ data: { companyId: ctx.companyId, userId: req.requestedById, kind: approve ? "success" : "overdue", title: `${req.docNo} ${approve ? "approved" : "rejected"} by ${ctx.user?.name}`, body: comment || req.reason, href: href(doc.docType, doc.id), entity: "PurchaseDoc", entityId: doc.id } });
  await tx.notification.updateMany({ where: { entityId: doc.id, readAt: null, title: { startsWith: "Approve" } }, data: { readAt: new Date() } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "PurchaseDoc", entityId: doc.id, label: `${PURCHASE_LABEL[doc.docType as PurchaseDocType]} ${doc.docNo}`, before: { status: doc.status }, after: { status, decision: approve ? "approved" : "rejected", comment: comment ?? null } }, tx);
  return { status };
}

export async function purchaseAction(ctx: ServiceCtx, id: string, action: Exclude<PurchaseAction, "submit" | "approve" | "reject">, reason: string | undefined, tx: Tx) {
  const doc = await tx.purchaseDoc.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!doc) throw new BusinessError("Document not found.");
  const t = doc.docType as PurchaseDocType;
  if (action === "cancel") {
    if (!reason?.trim()) throw new BusinessError("A reason is required to cancel.");
    const kids = await tx.purchaseDocLine.count({ where: { doc: { status: { not: "CANCELLED" } }, sourceLineId: { in: (await tx.purchaseDocLine.findMany({ where: { docId: doc.id }, select: { id: true } })).map((l) => l.id) } } });
    if (kids) throw new BusinessError("Cancel the documents created from this one first.");
    if (t === "BILL" && D(doc.paidAmount).gt(0)) throw new BusinessError("Payments are allocated to this bill. Cancel those payments first.");
    if (t === "GRN" && doc.status === "APPROVED") await reverseStock(tx, ctx, doc.id, `GRN cancelled: ${reason}`);
    if (t === "BILL" && doc.status === "APPROVED") await cancelVouchersFor(tx, doc.id, reason);
    if (t === "GRN") await tx.qcInspection.deleteMany({ where: { purchaseDocId: doc.id, status: "PENDING" } });
  }
  if (!purchaseCanDo(t, doc.status, action)) throw new BusinessError(`A ${purchaseStatusLabel(t, doc.status).toLowerCase()} ${PURCHASE_LABEL[t].toLowerCase()} cannot be ${action === "markSent" ? "sent" : action === "cancel" ? "cancelled" : "closed"}.`);
  const status = purchaseNextStatus(t, doc.status, action);
  await tx.purchaseDoc.update({ where: { id: doc.id }, data: { status, ...(action === "markSent" ? { sentAt: new Date() } : {}), ...(action === "cancel" ? { cancelledReason: reason, cancelledAt: new Date() } : {}) } });
  if (action === "cancel") {
    await tx.approvalRequest.updateMany({ where: { docId: doc.id, status: "PENDING" }, data: { status: "REJECTED", comment: "Closed: document cancelled.", decidedAt: new Date() } });
    await clearNotifications(tx, doc.id);
    await refreshSourceStatus(tx, (await tx.purchaseDocLine.findMany({ where: { docId: doc.id }, select: { sourceLineId: true } })).map((l) => l.sourceLineId));
  }
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: action === "cancel" ? "cancel" : "status", entity: "PurchaseDoc", entityId: doc.id, label: `${PURCHASE_LABEL[t]} ${doc.docNo}`, before: { status: doc.status }, after: { status, ...(reason ? { reason } : {}) } }, tx);
  return { status };
}

// ── Convert ──────────────────────────────────────────────────

export async function purchaseBalances(docId: string, tx: Tx = prisma) {
  const lines = await tx.purchaseDocLine.findMany({ where: { docId }, orderBy: { lineNo: "asc" } });
  return sourceBalances(tx, lines.map((l) => l.id));
}

/** Open a draft of the next document with the open quantities (or a selection). */
export async function convertPurchaseDoc(ctx: ServiceCtx, sourceId: string, target: PurchaseDocType, opts: { selection?: { lineId: string; qty: string }[]; vendorId?: string | null; rates?: Record<string, string> } = {}, tx: Tx) {
  const src = await tx.purchaseDoc.findFirst({ where: { id: sourceId, companyId: ctx.companyId }, include: { lines: { orderBy: { lineNo: "asc" }, include: { item: { select: { lastPurchaseRate: true } } } } } });
  if (!src) throw new BusinessError("Document not found.");
  if (!purchaseCanConvert(src.docType as PurchaseDocType, target)) throw new BusinessError(`A ${PURCHASE_LABEL[src.docType as PurchaseDocType]} cannot become a ${PURCHASE_LABEL[target]}.`);
  if (!PURCHASE_CONVERTIBLE.includes(src.status)) throw new BusinessError(`Only approved documents can be converted; this one is ${purchaseStatusLabel(src.docType, src.status).toLowerCase()}.`);
  const bal = await sourceBalances(tx, src.lines.map((l) => l.id));
  const sel = opts.selection ?? bal.filter((b) => D(b.remaining).gt(0)).map((b) => ({ lineId: b.lineId, qty: b.remaining }));
  const err = validateConversion(bal, sel);
  if (err) throw new BusinessError(err);
  const vendorId = target === "RFQ" ? null : (opts.vendorId ?? src.vendorId);
  if (["PO", "GRN", "BILL"].includes(target) && !vendorId) throw new BusinessError("Pick the vendor.", { fieldErrors: { vendorId: "Pick a vendor" } });
  const store = await defaultLocation(tx, ctx.companyId, "STORE");
  const today = todayIst();
  const draft = await savePurchaseDoc(ctx, {
    docType: target, docDate: today, vendorId, requiredBy: src.requiredBy ? isoDate(src.requiredBy) : null, locationId: target === "GRN" ? (src.locationId ?? store?.id ?? null) : src.locationId,
    paymentTerms: src.paymentTerms, deliveryTerms: src.deliveryTerms, rfqVendorIds: [], costCentre: src.costCentre, notes: src.notes, source: src.source as "MANUAL", workOrderId: src.workOrderId,
    vendorInvoiceNo: target === "BILL" ? "TBD" : null, vendorInvoiceDate: target === "BILL" ? today : null,
    lines: sel.map((s) => {
      const l = src.lines.find((x) => x.id === s.lineId)!;
      const rate = opts.rates?.[l.id] ?? (D(l.rate).gt(0) ? l.rate.toString() : (l.item?.lastPurchaseRate?.toString() ?? "0"));
      return { itemId: l.itemId, description: l.description, hsnSac: l.hsnSac, uomCode: l.uomCode, qty: D(s.qty).toFixed(3).replace(/\.?0+$/, "") || "0", rate: D(rate).toFixed(2), discountPct: l.discountPct.toString(), taxRatePct: l.taxRatePct.toString(), sourceLineId: l.id, requiredBy: l.requiredBy ? isoDate(l.requiredBy) : null, workOrderId: l.workOrderId };
    }),
  }, tx);
  await linkDocs(tx, ctx.companyId, { type: src.docType, id: src.id, no: src.docNo }, { type: target, id: draft.id, no: draft.docNo });
  return draft;
}

// ── RFQ comparison ───────────────────────────────────────────

export async function saveRfqQuotes(ctx: ServiceCtx, rfqId: string, quotes: { vendorId: string; lineId: string; rate: string; leadDays?: number | null; remarks?: string | null }[], tx: Tx) {
  const rfq = await tx.purchaseDoc.findFirst({ where: { id: rfqId, companyId: ctx.companyId, docType: "RFQ" }, include: { lines: true } });
  if (!rfq) throw new BusinessError("RFQ not found.");
  if (!["SENT", "DRAFT"].includes(rfq.status)) throw new BusinessError("Quotes can only be entered while the RFQ is open.");
  const vendors = await tx.vendor.findMany({ where: { id: { in: [...new Set(quotes.map((q) => q.vendorId))] }, companyId: ctx.companyId } });
  for (const q of quotes) {
    if (!rfq.lines.some((l) => l.id === q.lineId)) throw new BusinessError("A quote refers to a line of another RFQ.");
    const v = vendors.find((x) => x.id === q.vendorId);
    if (!v) throw new BusinessError("Vendor not found.");
    if (!q.rate || D(q.rate).lte(0)) { await tx.rfqQuote.deleteMany({ where: { rfqId, vendorId: q.vendorId, lineId: q.lineId } }); continue; }
    await tx.rfqQuote.upsert({ where: { rfqId_vendorId_lineId: { rfqId, vendorId: q.vendorId, lineId: q.lineId } }, create: { rfqId, vendorId: v.id, vendorName: v.name, lineId: q.lineId, rate: D(q.rate).toFixed(2), leadDays: q.leadDays ?? null, remarks: q.remarks ?? null }, update: { rate: D(q.rate).toFixed(2), leadDays: q.leadDays ?? null, remarks: q.remarks ?? null } });
  }
}

/** Award: one purchase order per chosen vendor, at the quoted rates. */
export async function awardRfq(ctx: ServiceCtx, rfqId: string, award: { lineId: string; vendorId: string }[], tx: Tx) {
  const rfq = await tx.purchaseDoc.findFirst({ where: { id: rfqId, companyId: ctx.companyId, docType: "RFQ" }, include: { lines: true, quotes: true } });
  if (!rfq) throw new BusinessError("RFQ not found.");
  if (rfq.status !== "SENT") throw new BusinessError("Send the RFQ and enter quotes before awarding.");
  if (!award.length) throw new BusinessError("Pick a vendor for at least one line.");
  // the RFQ's lines come from an indent: POs are made from the indent lines so the indent balance stays right
  const byVendor = new Map<string, { lineId: string; rate: string }[]>();
  for (const a of award) {
    const q = rfq.quotes.find((x) => x.lineId === a.lineId && x.vendorId === a.vendorId);
    if (!q) throw new BusinessError("Award a vendor that quoted for the line.");
    byVendor.set(a.vendorId, [...(byVendor.get(a.vendorId) ?? []), { lineId: a.lineId, rate: q.rate.toString() }]);
  }
  const pos = [];
  for (const [vendorId, lines] of byVendor) {
    const company = await tx.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { stateCode: true } });
    void company;
    const po = await savePurchaseDoc(ctx, {
      docType: "PO", docDate: todayIst(), vendorId, requiredBy: rfq.requiredBy ? isoDate(rfq.requiredBy) : null, locationId: rfq.locationId, notes: `Awarded from ${rfq.docNo}`, rfqVendorIds: [], source: rfq.source as "MANUAL",
      lines: lines.map((x) => {
        const l = rfq.lines.find((r) => r.id === x.lineId)!;
        return { itemId: l.itemId, description: l.description, hsnSac: l.hsnSac, uomCode: l.uomCode, qty: l.qty.toString(), rate: x.rate, taxRatePct: l.taxRatePct.toString(), sourceLineId: l.sourceLineId, requiredBy: l.requiredBy ? isoDate(l.requiredBy) : null, workOrderId: l.workOrderId };
      }),
    }, tx);
    await linkDocs(tx, ctx.companyId, { type: "RFQ", id: rfq.id, no: rfq.docNo }, { type: "PO", id: po.id, no: po.docNo });
    const indentIds = [...new Set((await tx.purchaseDocLine.findMany({ where: { id: { in: lines.map((x) => rfq.lines.find((r) => r.id === x.lineId)!.sourceLineId).filter((z): z is string => !!z) } }, select: { docId: true } })).map((r) => r.docId))];
    for (const i of indentIds) {
      const ind = await tx.purchaseDoc.findUniqueOrThrow({ where: { id: i } });
      await linkDocs(tx, ctx.companyId, { type: "IND", id: ind.id, no: ind.docNo }, { type: "PO", id: po.id, no: po.docNo });
    }
    pos.push(po);
  }
  await tx.rfqQuote.updateMany({ where: { rfqId }, data: { isAwarded: false } });
  for (const a of award) await tx.rfqQuote.updateMany({ where: { rfqId, lineId: a.lineId, vendorId: a.vendorId }, data: { isAwarded: true } });
  await tx.purchaseDoc.update({ where: { id: rfq.id }, data: { status: "CONVERTED" } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "convert", entity: "PurchaseDoc", entityId: rfq.id, label: `${rfq.docNo} awarded`, after: { purchaseOrders: pos.map((p) => `${p.docNo} · ${p.vendorName}`).join(", ") } }, tx);
  return pos;
}

// ── Incoming QC result → GRN acceptance ──────────────────────

/** Record an incoming inspection; rejected quantity leaves stock and reopens the PO balance. */
export async function applyIncomingQc(tx: Tx, ctx: ServiceCtx, inspectionId: string) {
  const qc = await tx.qcInspection.findUniqueOrThrow({ where: { id: inspectionId } });
  if (qc.kind !== "INCOMING" || !qc.purchaseLineId || !qc.purchaseDocId) return;
  const line = await tx.purchaseDocLine.findUniqueOrThrow({ where: { id: qc.purchaseLineId }, include: { doc: true } });
  const rejected = D(qc.qtyRejected);
  const prevAccepted = D(line.acceptedQty ?? line.qty);
  const newAccepted = Decimal.max(0, prevAccepted.sub(rejected));
  if (rejected.gt(0) && line.itemId && line.doc.locationId) {
    await moveStock(tx, ctx, { itemId: line.itemId, locationId: line.doc.locationId, qty: rejected.neg().toFixed(3), refType: "GRN", refId: line.doc.id, refNo: line.doc.docNo, refLineId: line.id, note: `Rejected at incoming QC ${qc.docNo}` });
  }
  await tx.purchaseDocLine.update({ where: { id: line.id }, data: { acceptedQty: newAccepted.toFixed(3), rejectedQty: D(line.rejectedQty).add(rejected).toFixed(3), qcStatus: qc.result === "FAIL" ? "FAILED" : "PASSED" } });
  await refreshSourceStatus(tx, [line.sourceLineId]);
  if (rejected.gt(0)) await notifyRole(tx, ctx.companyId, ["purchase", "stores"], { title: `${rejected.toString()} ${line.uomCode} of ${line.description} rejected`, body: `${line.doc.docNo} · ${line.doc.vendorName} — return to vendor and follow up the replacement.`, href: href("GRN", line.doc.id), kind: "attention", entity: "PurchaseDoc", entityId: line.doc.id });
}
