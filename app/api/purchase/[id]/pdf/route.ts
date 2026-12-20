import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getCurrentUser } from "@/server/session";
import { writeAudit } from "@/server/audit";
import { can, isFieldHidden } from "@/lib/permissions";
import { formatDate, formatINR, formatIndianNumber } from "@/lib/format";
import { amountInWords } from "@/lib/amount-words";
import { PURCHASE_LABEL, PURCHASE_MODULE, purchaseStatusLabel, type PurchaseDocType } from "@/lib/purchase";
import { pdfCompany, simplePdfResponse } from "@/server/pdf/respond";
import type { PdfBlock } from "@/server/pdf/simple-pdf";

export const runtime = "nodejs";
const TITLE: Record<string, string> = { IND: "Purchase indent", RFQ: "Request for quotation", PO: "Purchase order", GRN: "Goods receipt note", BILL: "Purchase bill voucher" };
const q = (v: { toString(): string } | null | undefined) => (v == null ? "—" : formatIndianNumber(v.toString(), Number(v.toString()) % 1 ? 3 : 0));

/** PO for the vendor; GRN for stores (no values when rates are hidden); indent / RFQ without prices. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const { id } = await params;
  const d = await prisma.purchaseDoc.findFirst({ where: { id, companyId: user.companyId }, include: { lines: { orderBy: { lineNo: "asc" } }, vendor: true } });
  if (!d || !can(user.permissions, PURCHASE_MODULE[d.docType as PurchaseDocType], "view")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const t = d.docType as PurchaseDocType;
  const priced = ["PO", "BILL", "GRN"].includes(t) && !isFieldHidden(user.permissions, "PurchaseDocLine", "rate");
  const company = await pdfCompany(user.companyId, "PURCHASE");
  const loc = d.locationId ? await prisma.location.findUnique({ where: { id: d.locationId } }) : null;
  const v = d.vendor;
  const vendorBox = { label: t === "BILL" ? "Supplier" : "To (vendor)", lines: [d.vendorName ?? "", [v?.line1, v?.city, v?.state && `${v.state} ${v.pincode ?? ""}`].filter(Boolean).join(", "), d.vendorGstin ? `GSTIN ${d.vendorGstin}` : "", [v?.phone, v?.email].filter(Boolean).join(" · ")] };
  const shipBox = { label: t === "GRN" ? "Received at" : "Deliver to", lines: [company.legalName, loc ? `${loc.name} (${loc.code})` : company.address, `GSTIN ${company.gstin}`] };
  const blocks: PdfBlock[] = [];
  if (t === "RFQ") {
    const vendors = await prisma.vendor.findMany({ where: { id: { in: d.rfqVendorIds } }, select: { name: true } });
    blocks.push({ kind: "parties", boxes: [{ label: "Vendors asked", lines: [vendors.map((x) => x.name).join(", ") || "—"] }, shipBox] });
  } else if (d.vendorName) blocks.push({ kind: "parties", boxes: [vendorBox, shipBox] });
  const facts: [string, string][] = [["Date", formatDate(d.docDate)], ["Status", purchaseStatusLabel(t, d.status)]];
  if (d.requiredBy) facts.push(["Needed by", formatDate(d.requiredBy)]);
  if (t === "GRN") facts.push(["Vendor challan", d.challanNo ?? ""], ["Vehicle", d.vehicleNo ?? ""]);
  if (t === "BILL") facts.push(["Vendor invoice", d.vendorInvoiceNo ?? ""], ["Invoice date", d.vendorInvoiceDate ? formatDate(d.vendorInvoiceDate) : ""], ["Due", d.dueDate ? formatDate(d.dueDate) : ""], ["3-way match", d.matchStatus ?? ""]);
  if (priced) facts.push(["Tax", d.isInterState ? "IGST" : "CGST + SGST"]);
  blocks.push({ kind: "facts", items: facts });
  if (priced) {
    blocks.push({ kind: "table", title: "Items", columns: [
      { label: "#", width: "4%" }, { label: "Description", width: "34%" }, { label: "HSN", width: "10%", mono: true }, { label: t === "GRN" ? "Accepted" : "Qty", width: "11%", align: "right", mono: true },
      { label: "Rate", width: "12%", align: "right", mono: true }, { label: "GST", width: "7%", align: "right", mono: true }, { label: "Taxable", width: "11%", align: "right", mono: true }, { label: "Total", width: "11%", align: "right", mono: true },
    ], rows: d.lines.map((l) => [String(l.lineNo), l.description, l.hsnSac, `${q(t === "GRN" ? (l.acceptedQty ?? l.qty) : l.qty)} ${l.uomCode}`, formatINR(l.rate.toString()), `${Number(l.taxRatePct)}%`, formatINR(l.taxableAmount.toString()), formatINR(l.lineTotal.toString())]) });
    const tot: [string, string][] = [["Taxable value", formatINR(d.taxableTotal.toString())], ...(d.isInterState ? [["IGST", formatINR(d.igstTotal.toString())] as [string, string]] : [["CGST", formatINR(d.cgstTotal.toString())] as [string, string], ["SGST", formatINR(d.sgstTotal.toString())] as [string, string]]), ["Grand total", formatINR(d.grandTotal.toString())]];
    if (t === "BILL") tot.push([`TDS ${d.tdsSection ?? ""} @ ${Number(d.tdsRatePct)}%`, formatINR(d.tdsAmount.toString())], ["Net payable", formatINR(d.netPayable.toString())]);
    blocks.push({ kind: "facts", title: "Totals", items: tot });
    blocks.push({ kind: "text", body: amountInWords(t === "BILL" ? d.netPayable.toString() : d.grandTotal.toString()) });
  } else {
    blocks.push({ kind: "table", title: "Items", columns: t === "GRN"
      ? [{ label: "#", width: "5%" }, { label: "Description", width: "45%" }, { label: "Received", width: "16%", align: "right", mono: true }, { label: "Accepted", width: "17%", align: "right", mono: true }, { label: "Rejected", width: "17%", align: "right", mono: true }]
      : [{ label: "#", width: "5%" }, { label: "Description", width: "50%" }, { label: "HSN", width: "13%", mono: true }, { label: "Qty", width: "16%", align: "right", mono: true }, { label: "Needed by", width: "16%" }],
    rows: d.lines.map((l) => t === "GRN" ? [String(l.lineNo), l.description, `${q(l.qty)} ${l.uomCode}`, q(l.acceptedQty), q(l.rejectedQty)] : [String(l.lineNo), l.description, l.hsnSac, `${q(l.qty)} ${l.uomCode}`, l.requiredBy ? formatDate(l.requiredBy) : ""]) });
  }
  if (d.paymentTerms) blocks.push({ kind: "text", title: "Payment terms", body: d.paymentTerms });
  if (d.deliveryTerms) blocks.push({ kind: "text", title: "Delivery terms", body: d.deliveryTerms });
  if (t === "PO") blocks.push({ kind: "text", title: "Conditions", body: "Please quote our PO number on your invoice and delivery challan. Goods are subject to our incoming inspection; rejected material will be returned at your cost. Supply against this order is accepted only with a valid tax invoice." });
  if (t === "RFQ") blocks.push({ kind: "text", title: "Please quote", body: "Your best rate per unit before GST, GST rate, delivery period and payment terms, valid for at least 30 days." });
  if (d.notes) blocks.push({ kind: "text", title: "Notes", body: d.notes });
  blocks.push({ kind: "signatures", left: t === "GRN" ? "Received by (stores)" : "Prepared by", right: `For ${company.legalName}` });
  const res = await simplePdfResponse(req, { title: TITLE[t] ?? PURCHASE_LABEL[t], docNo: d.docNo, docDate: d.docDate.toISOString(), company, blocks, watermark: ["DRAFT", "PENDING_APPROVAL", "CANCELLED"].includes(d.status) ? (d.status === "CANCELLED" ? "CANCELLED" : "DRAFT") : undefined, footerNote: d.vendorName ?? "" });
  await writeAudit({ companyId: user.companyId, user, action: "print", entity: "PurchaseDoc", entityId: d.id, label: d.docNo });
  return res;
}
