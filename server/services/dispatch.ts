import Decimal from "decimal.js";
import { prisma } from "../db";
import { writeAudit } from "../audit";
import { nextDocNo } from "../number-series";
import { computeTotals } from "@/lib/tax";
import { buildEInvoicePayload, validateEInvoice, einvoiceRequired, ewayRequired, canCancelIrn, ewbValidUntil, IRN_CANCEL_HOURS, type EInvoiceDoc } from "@/lib/einvoice";
import { isoDate, addDays } from "@/lib/dates";
import { isStocked } from "@/lib/stock";
import { einvoiceProvider } from "../integrations/einvoice";
import { moveStock, reverseStock, defaultLocation } from "./stock";
import { postSalesDocVoucher, cancelVouchersFor, invoiceBalance } from "./accounts";
import { linkDocs } from "./chain";
import { notifyRole } from "./notify";
import { BusinessError, emptyToNull, type ServiceCtx, type Tx } from "./types";

const D = (v: Decimal.Value | { toString(): string } | null | undefined) => new Decimal(v == null ? 0 : v.toString());
type Addr = { label?: string; line1: string; line2?: string | null; city: string; state?: string; stateCode: string; pincode: string; gstin?: string | null } | null;

/**
 * A tax invoice or credit note became posted (directly or after approval):
 * due date, stock out of finished goods for machines, ledger voucher, e-invoice status, IRN.
 */
export async function onSalesDocPosted(tx: Tx, ctx: ServiceCtx, docId: string) {
  const doc = await tx.salesDoc.findUniqueOrThrow({ where: { id: docId }, include: { lines: { include: { item: { select: { type: true } } } }, customer: { select: { paymentTermsDays: true } } } });
  if (doc.docType !== "TI" && doc.docType !== "CN") return;
  const data: Record<string, unknown> = {};
  if (doc.docType === "TI") {
    data.dueDate = new Date(`${addDays(isoDate(doc.docDate), doc.customer.paymentTermsDays)}T00:00:00Z`);
    if (doc.kind === "MACHINE") {
      const loc = doc.locationId ?? (await defaultLocation(tx, ctx.companyId, "FG"))?.id;
      const stocked = doc.lines.filter((l) => l.itemId && l.item && isStocked(l.item.type));
      if (stocked.length && !loc) throw new BusinessError("Set the dispatch location (finished goods).");
      for (const l of stocked) await moveStock(tx, ctx, { itemId: l.itemId!, locationId: loc!, qty: D(l.qty).neg(), refType: "DISPATCH", refId: doc.id, refNo: doc.docNo, refLineId: l.id, date: isoDate(doc.docDate), note: doc.customerName });
      data.locationId = loc ?? null;
      data.dispatchedAt = new Date();
      data.ewbStatus = ewayRequired({ kind: doc.kind, grandTotal: doc.grandTotal.toString(), lines: doc.lines }) ? "PENDING" : "NOT_REQUIRED";
    }
    // sales order milestones are now invoiced
    const so = await tx.documentLink.findMany({ where: { childId: doc.id, parentType: "SO" } });
    for (const l of so) await tx.paymentMilestone.updateMany({ where: { docId: l.parentId, status: "PENDING" }, data: { status: "INVOICED" } });
  }
  data.einvoiceStatus = einvoiceRequired({ buyerGstin: doc.billingGstin }) ? "PENDING" : "NOT_REQUIRED";
  await tx.salesDoc.update({ where: { id: doc.id }, data });
  await postSalesDocVoucher(tx, ctx, doc.id);
  if (data.einvoiceStatus === "PENDING") await generateIrn(tx, ctx, doc.id, { quiet: true });
}

async function einvoiceDoc(tx: Tx, docId: string): Promise<{ doc: EInvoiceDoc; fy: string; companyId: string }> {
  const d = await tx.salesDoc.findUniqueOrThrow({ where: { id: docId }, include: { lines: { orderBy: { lineNo: "asc" } } } });
  const fy = await tx.financialYear.findUniqueOrThrow({ where: { id: d.fyId } });
  const bill = d.billingAddress as Addr;
  const ship = d.shippingAddress as Addr;
  let original: EInvoiceDoc["original"] = null;
  if (d.docType === "CN") {
    const link = await tx.documentLink.findFirst({ where: { childId: d.id, parentType: "TI" } });
    const ti = link ? await tx.salesDoc.findUnique({ where: { id: link.parentId } }) : null;
    if (ti) original = { docNo: ti.docNo, docDate: isoDate(ti.docDate) };
  }
  return {
    fy: fy.code, companyId: d.companyId,
    doc: {
      docType: d.docType as "TI" | "CN", docNo: d.docNo, docDate: isoDate(d.docDate), kind: d.kind, placeOfSupply: d.placeOfSupply, isInterState: d.isInterState, reverseCharge: d.reverseCharge,
      buyer: { gstin: d.billingGstin, name: d.customerName, line1: bill?.line1 ?? "", line2: bill?.line2, city: bill?.city ?? "", pincode: bill?.pincode ?? "", stateCode: bill?.stateCode ?? d.placeOfSupply },
      ship: ship && bill && ship.line1 !== bill.line1 ? { name: d.customerName, line1: ship.line1, city: ship.city, pincode: ship.pincode, stateCode: ship.stateCode } : null,
      lines: d.lines.map((l) => ({ description: l.description, hsnSac: l.hsnSac, uomCode: l.uomCode, qty: l.qty.toString(), rate: l.rate.toString(), discountPct: l.discountPct.toString(), taxRatePct: l.taxRatePct.toString(), taxable: l.taxableAmount.toString(), cgst: l.cgst.toString(), sgst: l.sgst.toString(), igst: l.igst.toString(), total: l.lineTotal.toString() })),
      totals: { taxable: d.taxableTotal.toString(), cgst: d.cgstTotal.toString(), sgst: d.sgstTotal.toString(), igst: d.igstTotal.toString(), roundOff: d.roundOff.toString(), grandTotal: d.grandTotal.toString() },
      transport: { distanceKm: d.distanceKm, vehicleNo: d.vehicleNo, transporterGstin: d.transporterGstin, transporterName: d.transporterName, mode: d.transportMode },
      original,
    },
  };
}

/** Generate the IRN (and signed QR) through the provider. Failures are recorded, not thrown, when quiet. */
export async function generateIrn(tx: Tx, ctx: ServiceCtx, docId: string, opts: { quiet?: boolean } = {}) {
  const d = await tx.salesDoc.findFirst({ where: { id: docId, companyId: ctx.companyId } });
  if (!d) throw new BusinessError("Invoice not found.");
  if (!["APPROVED", "SENT"].includes(d.status)) throw new BusinessError("Post the invoice before generating the IRN.");
  if (d.irn && d.einvoiceStatus === "GENERATED") throw new BusinessError("The IRN is already generated.");
  if (d.einvoiceStatus === "NOT_REQUIRED") throw new BusinessError("E-invoice is not required for an unregistered buyer.");
  const company = await tx.company.findUniqueOrThrow({ where: { id: ctx.companyId } });
  const { doc, fy } = await einvoiceDoc(tx, d.id);
  const payload = buildEInvoicePayload(doc, { gstin: company.gstin, legalName: company.legalName, tradeName: company.tradeName, line1: company.addressLine1, line2: company.addressLine2, city: company.city, pincode: company.pincode, stateCode: company.stateCode, phone: company.phone, email: company.email });
  const errors = validateEInvoice(payload);
  const fail = async (msg: string) => {
    await tx.salesDoc.update({ where: { id: d.id }, data: { einvoiceStatus: "FAILED", einvoiceError: msg } });
    await notifyRole(tx, ctx.companyId, "accounts", { title: `IRN failed for ${d.docNo}`, body: msg.slice(0, 300), href: `/money/invoices/${d.id}`, kind: "overdue", entity: "SalesDoc", entityId: d.id });
    if (!opts.quiet) throw new BusinessError(`IRN not generated: ${msg}`);
    return null;
  };
  if (errors.length) return fail(errors.join(" "));
  const res = await einvoiceProvider().generateIrn(payload, fy);
  if (!res.ok) return fail(res.error);
  await tx.salesDoc.update({ where: { id: d.id }, data: { einvoiceStatus: "GENERATED", irn: res.irn, ackNo: res.ackNo, ackDate: res.ackDate, signedQr: res.signedQr, einvoiceError: null } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "SalesDoc", entityId: d.id, label: `IRN for ${d.docNo}`, after: { ackNo: res.ackNo, provider: einvoiceProvider().name } }, tx);
  return res;
}

export type DispatchInput = { locationId?: string | null; transportMode?: string | null; transporterName?: string | null; transporterGstin?: string | null; vehicleNo?: string | null; lrNo?: string | null; lrDate?: string | null; distanceKm?: number | null; packages?: { no: number; description: string; dimensions?: string | null; grossKg?: string | null; netKg?: string | null }[] };

/** Transport details and packing list. Location is fixed once posted; transport once the e-way bill exists. */
export async function updateDispatch(ctx: ServiceCtx, docId: string, u: DispatchInput, tx: Tx) {
  const d = await tx.salesDoc.findFirst({ where: { id: docId, companyId: ctx.companyId, docType: "TI" } });
  if (!d) throw new BusinessError("Invoice not found.");
  if (d.status === "CANCELLED") throw new BusinessError("The invoice is cancelled.");
  const data: Record<string, unknown> = {};
  if (u.locationId !== undefined) {
    if (d.status !== "DRAFT" && u.locationId !== d.locationId) throw new BusinessError("Stock has left the location; it cannot change after posting.");
    if (u.locationId && !(await tx.location.findFirst({ where: { id: u.locationId, companyId: ctx.companyId } }))) throw new BusinessError("Location not found.");
    data.locationId = u.locationId || null;
  }
  const transport = ["transportMode", "transporterName", "transporterGstin", "vehicleNo", "lrNo", "lrDate", "distanceKm"] as const;
  if (transport.some((k) => u[k] !== undefined)) {
    if (d.ewbNo && d.ewbStatus === "GENERATED") throw new BusinessError("The e-way bill is generated; cancel it to change transport details.");
    if (u.transporterGstin && !/^[0-9A-Z]{15}$/.test(u.transporterGstin.toUpperCase())) throw new BusinessError("Transporter GSTIN / ID must be 15 characters.", { fieldErrors: { transporterGstin: "15 characters" } });
    if (u.distanceKm != null && (u.distanceKm < 0 || u.distanceKm > 4000)) throw new BusinessError("Distance must be between 0 and 4000 km.", { fieldErrors: { distanceKm: "0–4000" } });
    Object.assign(data, {
      transportMode: emptyToNull(u.transportMode ?? d.transportMode), transporterName: emptyToNull(u.transporterName ?? d.transporterName), transporterGstin: emptyToNull((u.transporterGstin ?? d.transporterGstin)?.toUpperCase()),
      vehicleNo: emptyToNull((u.vehicleNo ?? d.vehicleNo)?.toUpperCase().replace(/\s+/g, "")), lrNo: emptyToNull(u.lrNo ?? d.lrNo), lrDate: u.lrDate !== undefined ? (u.lrDate ? new Date(`${u.lrDate}T00:00:00Z`) : null) : d.lrDate, distanceKm: u.distanceKm ?? d.distanceKm,
    });
  }
  if (u.packages) {
    if (u.packages.some((p) => !p.description.trim())) throw new BusinessError("Describe each package.");
    data.packages = u.packages.map((p, i) => ({ ...p, no: i + 1 }));
  }
  await tx.salesDoc.update({ where: { id: d.id }, data });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "SalesDoc", entityId: d.id, label: `Dispatch details ${d.docNo}`, before: { vehicleNo: d.vehicleNo, distanceKm: d.distanceKm }, after: { vehicleNo: (data.vehicleNo as string) ?? d.vehicleNo, distanceKm: (data.distanceKm as number) ?? d.distanceKm, packages: u.packages?.length ?? null } }, tx);
}

export async function generateEwb(ctx: ServiceCtx, docId: string, tx: Tx) {
  const d = await tx.salesDoc.findFirst({ where: { id: docId, companyId: ctx.companyId, docType: "TI" } });
  if (!d) throw new BusinessError("Invoice not found.");
  if (!["APPROVED", "SENT"].includes(d.status)) throw new BusinessError("Post the invoice before the e-way bill.");
  if (d.ewbStatus === "GENERATED") throw new BusinessError("The e-way bill is already generated.");
  if (d.einvoiceStatus === "PENDING" || d.einvoiceStatus === "FAILED") throw new BusinessError("Generate the IRN first; the e-way bill is made from it.");
  if (!d.distanceKm) throw new BusinessError("Enter the distance in km.", { fieldErrors: { distanceKm: "Required" } });
  if (!d.vehicleNo && !d.transporterGstin) throw new BusinessError("Enter the vehicle number or the transporter ID.", { fieldErrors: { vehicleNo: "Vehicle or transporter required" } });
  const res = await einvoiceProvider().generateEwb({ irn: d.irn ?? d.id, distanceKm: d.distanceKm, vehicleNo: d.vehicleNo, transporterGstin: d.transporterGstin });
  if (!res.ok) throw new BusinessError(`E-way bill not generated: ${res.error}`);
  const valid = ewbValidUntil(res.ewbDate, d.distanceKm);
  await tx.salesDoc.update({ where: { id: d.id }, data: { ewbNo: res.ewbNo, ewbDate: res.ewbDate, ewbValidUntil: valid, ewbStatus: "GENERATED" } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "SalesDoc", entityId: d.id, label: `E-way bill for ${d.docNo}`, after: { ewbNo: res.ewbNo, validUntil: valid.toISOString() } }, tx);
  return res;
}

export async function cancelEwb(ctx: ServiceCtx, docId: string, reason: string, tx: Tx) {
  if (!reason.trim()) throw new BusinessError("A reason is required.");
  const d = await tx.salesDoc.findFirst({ where: { id: docId, companyId: ctx.companyId } });
  if (!d?.ewbNo || d.ewbStatus !== "GENERATED") throw new BusinessError("There is no e-way bill to cancel.");
  if (d.ewbDate && Date.now() - d.ewbDate.getTime() > 24 * 3600_000) throw new BusinessError("An e-way bill can be cancelled only within 24 hours.");
  const res = await einvoiceProvider().cancelEwb(d.ewbNo, reason);
  if (!res.ok) throw new BusinessError(res.error);
  await tx.salesDoc.update({ where: { id: d.id }, data: { ewbStatus: "CANCELLED" } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "SalesDoc", entityId: d.id, label: `E-way bill ${d.ewbNo} cancelled`, after: { reason } }, tx);
}

/**
 * Before a posted invoice is cancelled (rule 6): refuse once receipts are allocated, or the IRN is
 * past the cancellation window (raise a credit note). Otherwise cancel IRN/EWB, put stock back, cancel vouchers.
 */
export async function beforeInvoiceCancel(tx: Tx, ctx: ServiceCtx, docId: string, reason: string) {
  const d = await tx.salesDoc.findUniqueOrThrow({ where: { id: docId } });
  if (!["APPROVED", "SENT"].includes(d.status)) return;
  if (D(d.paidAmount).gt(0)) throw new BusinessError("Receipts or credit notes are allocated to this invoice. Cancel those first, or raise a credit note.");
  if (d.docType === "TI" && (await tx.documentLink.count({ where: { parentId: d.id, childType: "CN" } }))) {
    const live = await tx.salesDoc.count({ where: { id: { in: (await tx.documentLink.findMany({ where: { parentId: d.id, childType: "CN" } })).map((l) => l.childId) }, status: { not: "CANCELLED" } } });
    if (live) throw new BusinessError("A credit note is raised against this invoice. Cancel it first.");
  }
  if (d.irn && d.einvoiceStatus === "GENERATED") {
    if (!canCancelIrn(d.ackDate)) throw new BusinessError(`The IRN is older than ${IRN_CANCEL_HOURS} hours and cannot be cancelled. Raise a credit note instead.`);
    const res = await einvoiceProvider().cancelIrn(d.irn, reason);
    if (!res.ok) throw new BusinessError(`IRN not cancelled: ${res.error}`);
  }
  if (d.ewbStatus === "GENERATED" && d.ewbNo) await einvoiceProvider().cancelEwb(d.ewbNo, reason);
  await reverseStock(tx, ctx, d.id, `Invoice cancelled: ${reason}`);
  await cancelVouchersFor(tx, d.id, reason);
  if (d.docType === "CN") {
    // a cancelled credit note gives back what it credited to the invoice
    const link = await tx.documentLink.findFirst({ where: { childId: d.id, parentType: "TI" } });
    if (link) await tx.salesDoc.update({ where: { id: link.parentId }, data: { paidAmount: { decrement: d.grandTotal } } });
  }
  await tx.salesDoc.update({ where: { id: d.id }, data: { ...(d.irn ? { einvoiceStatus: "CANCELLED", irnCancelledAt: new Date() } : {}), ...(d.ewbStatus === "GENERATED" ? { ewbStatus: "CANCELLED" } : {}) } });
  const so = await tx.documentLink.findMany({ where: { childId: d.id, parentType: "SO" } });
  for (const l of so) await tx.paymentMilestone.updateMany({ where: { docId: l.parentId, status: "INVOICED" }, data: { status: "PENDING" } });
}

export async function recordCommissioning(ctx: ServiceCtx, docId: string, c: { date: string; by: string; notes?: string | null }, tx: Tx) {
  const d = await tx.salesDoc.findFirst({ where: { id: docId, companyId: ctx.companyId, docType: "TI", kind: "MACHINE" } });
  if (!d) throw new BusinessError("Machine invoice not found.");
  if (!["APPROVED", "SENT"].includes(d.status)) throw new BusinessError("Only a dispatched invoice can be commissioned.");
  if (!c.by.trim()) throw new BusinessError("Who commissioned the machine?", { fieldErrors: { by: "Required" } });
  if (d.docDate > new Date(`${c.date}T00:00:00Z`)) throw new BusinessError("Commissioning cannot be before the invoice date.");
  await tx.salesDoc.update({ where: { id: d.id }, data: { commissionedOn: new Date(`${c.date}T00:00:00Z`), commissionedBy: c.by.trim(), commissioningNotes: emptyToNull(c.notes) } });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "SalesDoc", entityId: d.id, label: `Commissioned ${d.docNo}`, after: { on: c.date, by: c.by } }, tx);
  const bal = invoiceBalance(d);
  if (bal.gt(0)) await notifyRole(tx, ctx.companyId, "accounts", { title: `Collect balance for ${d.docNo}`, body: `${d.customerName} — machine commissioned on ${c.date}. ₹${bal.toFixed(0)} outstanding.`, href: `/money/invoices/${d.id}`, entity: "SalesDoc", entityId: d.id });
}

export type CreditNoteInput = { invoiceId: string; docDate: string; reason: string; returnToStock?: boolean; lines: { lineId: string; qty: string; rate?: string | null }[] };

/** Credit note against a posted invoice: posts at once, credits the invoice, optionally takes goods back into stock. */
export async function createCreditNote(ctx: ServiceCtx, input: CreditNoteInput, tx: Tx) {
  if (!input.reason.trim()) throw new BusinessError("Give the reason for the credit note.", { fieldErrors: { reason: "Required" } });
  const ti = await tx.salesDoc.findFirst({ where: { id: input.invoiceId, companyId: ctx.companyId, docType: "TI" }, include: { lines: { include: { item: { select: { type: true } } } } } });
  if (!ti) throw new BusinessError("Invoice not found.");
  if (!["APPROVED", "SENT"].includes(ti.status)) throw new BusinessError("A credit note is raised against a posted invoice.");
  const docDate = new Date(`${input.docDate}T00:00:00Z`);
  if (docDate < ti.docDate) throw new BusinessError("The credit note cannot be dated before the invoice.");
  // already credited per line
  const prior = await tx.salesDocLine.findMany({ where: { sourceLineId: { in: ti.lines.map((l) => l.id) }, doc: { docType: "CN", status: { not: "CANCELLED" } } } });
  const chosen = input.lines.filter((l) => D(l.qty).gt(0)).map((s) => {
    const line = ti.lines.find((l) => l.id === s.lineId);
    if (!line) throw new BusinessError("A line is not on this invoice.");
    const credited = prior.filter((p) => p.sourceLineId === line.id).reduce((a, p) => a.add(D(p.qty).mul(p.rate.toString())), new Decimal(0));
    const rate = s.rate ? D(s.rate) : D(line.rate);
    if (rate.gt(line.rate.toString())) throw new BusinessError(`${line.description}: the credit rate cannot exceed the invoiced rate.`);
    if (D(s.qty).gt(line.qty.toString())) throw new BusinessError(`${line.description}: only ${D(line.qty).toString()} was invoiced.`);
    if (credited.add(D(s.qty).mul(rate)).gt(D(line.qty).mul(line.rate.toString()).add(0.01))) throw new BusinessError(`${line.description}: the credit would exceed the invoiced value of the line.`);
    return { s, line, rate };
  });
  if (!chosen.length) throw new BusinessError("Enter the quantity to credit on at least one line.");
  const company = await tx.company.findUniqueOrThrow({ where: { id: ctx.companyId } });
  const totals = computeTotals(chosen.map(({ s, line, rate }) => ({ qty: s.qty, rate: rate.toFixed(2), discountPct: line.discountPct.toString(), taxRatePct: line.taxRatePct.toString() })), { supplierStateCode: company.stateCode, placeOfSupply: ti.placeOfSupply, reverseCharge: ti.reverseCharge });
  const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "CN", fyId: ctx.fyId }, tx);
  const cn = await tx.salesDoc.create({
    data: {
      docType: "CN", docNo, docDate, status: "APPROVED", approvedAt: new Date(), approvedById: ctx.user?.id, kind: ti.kind, companyId: ctx.companyId, branchId: ctx.branchId, fyId: ctx.fyId, createdById: ctx.user?.id,
      customerId: ti.customerId, billingAddressId: ti.billingAddressId, shippingAddressId: ti.shippingAddressId, contactId: ti.contactId, customerName: ti.customerName, billingGstin: ti.billingGstin,
      billingAddress: ti.billingAddress ?? undefined, shippingAddress: ti.shippingAddress ?? undefined, contactName: ti.contactName, placeOfSupply: ti.placeOfSupply, isInterState: totals.isInterState, reverseCharge: ti.reverseCharge,
      subtotal: totals.subtotal, discountTotal: totals.discountTotal, taxableTotal: totals.taxableTotal, cgstTotal: totals.cgstTotal, sgstTotal: totals.sgstTotal, igstTotal: totals.igstTotal, taxTotal: totals.taxTotal, roundOff: totals.roundOff, grandTotal: totals.grandTotal,
      creditNoteReason: input.reason.trim(), subject: `Credit note against ${ti.docNo}`, locationId: ti.locationId,
      lines: { create: chosen.map(({ s, line, rate }, i) => { const r = totals.lines[i]!; return { lineNo: i + 1, itemId: line.itemId, description: line.description, hsnSac: line.hsnSac, uomCode: line.uomCode, qty: s.qty, rate: rate.toFixed(2), discountPct: line.discountPct, taxRatePct: line.taxRatePct, taxableAmount: r.taxable, cgst: r.cgst, sgst: r.sgst, igst: r.igst, lineTotal: r.total, sourceLineId: line.id }; }) },
    },
  });
  await linkDocs(tx, ctx.companyId, { type: "TI", id: ti.id, no: ti.docNo }, { type: "CN", id: cn.id, no: docNo });
  // credit the invoice up to its open balance; any excess stays on the customer's account as an advance
  const credit = Decimal.min(D(totals.grandTotal), invoiceBalance(ti));
  if (credit.gt(0)) await tx.salesDoc.update({ where: { id: ti.id }, data: { paidAmount: { increment: credit.toFixed(2) } } });
  if (input.returnToStock && ti.kind === "MACHINE") {
    const loc = ti.locationId ?? (await defaultLocation(tx, ctx.companyId, "FG"))?.id;
    for (const { s, line } of chosen) {
      if (!line.itemId || !line.item || !isStocked(line.item.type) || !loc) continue;
      const out = await tx.stockLedger.findFirst({ where: { refId: ti.id, refLineId: line.id, refType: "DISPATCH" } });
      await moveStock(tx, ctx, { itemId: line.itemId, locationId: loc, qty: s.qty, rate: out?.rate ?? null, refType: "RETURN", refId: cn.id, refNo: docNo, refLineId: line.id, date: input.docDate, note: `Returned by ${ti.customerName}` });
    }
  }
  await onSalesDocPosted(tx, ctx, cn.id);
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "SalesDoc", entityId: cn.id, label: `Credit note ${docNo} against ${ti.docNo}`, after: { reason: input.reason, grandTotal: totals.grandTotal, returnToStock: !!input.returnToStock } }, tx);
  return cn;
}

/** Invoices posted but still without an IRN (retry job / dashboard). */
export async function pendingIrns(companyId: string, tx: Tx = prisma) {
  return tx.salesDoc.findMany({ where: { companyId, docType: { in: ["TI", "CN"] }, status: { in: ["APPROVED", "SENT"] }, einvoiceStatus: { in: ["PENDING", "FAILED"] } }, select: { id: true, docNo: true, customerName: true, einvoiceError: true, docDate: true } });
}

