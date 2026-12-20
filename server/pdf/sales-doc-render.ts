import "server-only";
import { renderToBuffer } from "@react-pdf/renderer";
import QRCode from "qrcode";
import { createElement } from "react";
import { prisma } from "@/server/db";
import { DOC_LABEL } from "@/lib/config";
import { withRevision } from "@/lib/number-series";
import { computeTotals } from "@/lib/tax";
import { formatDate } from "@/lib/format";
import { statusLabel } from "@/lib/doc-status";
import { SalesDocPdf, type PdfData } from "./sales-doc-pdf";
import { loadPrint, type ResolvedPrint } from "../print";

const TITLE: Record<string, string> = { QTN: "Quotation", CPO: "Order acknowledgement", PI: "Proforma invoice", SO: "Sales order", TI: "Tax invoice", CN: "Credit note" };

export async function loadSalesDocForPdf(companyId: string, id: string) {
  return prisma.salesDoc.findFirst({ where: { id, companyId }, include: { lines: { orderBy: { lineNo: "asc" } }, milestones: { orderBy: { seq: "asc" } } } });
}
type Doc = NonNullable<Awaited<ReturnType<typeof loadSalesDocForPdf>>>;

/** Render a sales document (quote … invoice, credit note) with the company's print format. */
export async function renderSalesDocPdf(companyId: string, d: Doc, opts: { templateId?: string | null; print?: ResolvedPrint } = {}): Promise<{ buf: Buffer; docNo: string; fileName: string }> {
  const user = { companyId };
  const [company, bank] = await Promise.all([
    prisma.company.findUniqueOrThrow({ where: { id: user.companyId } }),
    prisma.companyBankAccount.findFirst({ where: { companyId: user.companyId, isActive: true }, orderBy: { isDefault: "desc" } }),
  ]);
  const byRate = computeTotals(d.lines.map((l) => ({ qty: l.qty.toString(), rate: l.rate.toString(), discountPct: l.discountPct.toString(), taxRatePct: l.taxRatePct.toString() })), { supplierStateCode: company.stateCode, placeOfSupply: d.placeOfSupply, reverseCharge: d.reverseCharge }).byRate;
  const docNo = withRevision(d.docNo, d.revision);
  const meta: [string, string][] = [];
  if (d.validUntil) meta.push(["Valid until", formatDate(d.validUntil)]);
  if (d.customerPoNo) meta.push(["Your PO", `${d.customerPoNo}${d.customerPoDate ? ` / ${formatDate(d.customerPoDate)}` : ""}`]);
  if (d.periodFrom && d.periodTo) meta.push(["Billing period", `${formatDate(d.periodFrom)} – ${formatDate(d.periodTo)}`]);
  if (d.deliveryDate) meta.push(["Delivery by", formatDate(d.deliveryDate)]);
  if (d.docType === "TI" && d.dueDate) meta.push(["Due date", formatDate(d.dueDate)]);
  if (d.docType === "TI" && d.vehicleNo) meta.push(["Vehicle / LR", [d.vehicleNo, d.lrNo].filter(Boolean).join(" / ")]);
  if (d.docType === "CN") {
    const parent = await prisma.documentLink.findFirst({ where: { childId: d.id, parentType: "TI" } });
    if (parent) meta.push(["Against invoice", parent.parentNo ?? ""]);
    if (d.creditNoteReason) meta.push(["Reason", d.creditNoteReason]);
  }
  const einvoice = d.irn && d.signedQr && d.ackNo && d.ackDate
    ? { irn: d.irn, ackNo: d.ackNo, ackDate: d.ackDate.toISOString(), qrDataUrl: await QRCode.toDataURL(d.signedQr, { margin: 0, width: 240 }), ewbNo: d.ewbStatus === "GENERATED" ? d.ewbNo : null, cancelled: d.einvoiceStatus === "CANCELLED" }
    : null;
  const data: PdfData = {
    title: TITLE[d.docType] ?? DOC_LABEL[d.docType] ?? d.docType, docNo, docDate: d.docDate.toISOString(), status: statusLabel(d.docType, d.status), draft: ["DRAFT", "PENDING_APPROVAL", "CANCELLED"].includes(d.status),
    company: { legalName: company.legalName, gstin: company.gstin, pan: company.pan, cin: company.cin, address: [company.addressLine1, company.addressLine2, company.city, `${company.state} ${company.pincode}`].filter(Boolean).join(", "), phone: company.phone, email: company.email, website: company.website, stateCode: company.stateCode },
    bank: bank && { bankName: bank.bankName, branchName: bank.branchName, accountName: bank.accountName, accountNumber: bank.accountNumber, ifsc: bank.ifsc },
    customerName: d.customerName, billingGstin: d.billingGstin ?? "", billing: (d.billingAddress ?? {}) as Record<string, string>, shipping: (d.shippingAddress ?? {}) as Record<string, string>, contactName: d.contactName ?? "",
    placeOfSupply: d.placeOfSupply, isInterState: d.isInterState, reverseCharge: d.reverseCharge, meta, subject: d.subject ?? "",
    lines: d.lines.map((l) => ({ lineNo: l.lineNo, description: l.description, hsnSac: l.hsnSac, qty: l.qty.toString(), uomCode: l.uomCode, rate: l.rate.toString(), discountPct: l.discountPct.toString(), taxRatePct: l.taxRatePct.toString(), taxableAmount: l.taxableAmount.toString(), cgst: l.cgst.toString(), sgst: l.sgst.toString(), igst: l.igst.toString(), lineTotal: l.lineTotal.toString() })),
    totals: { subtotal: d.subtotal.toString(), discountTotal: d.discountTotal.toString(), taxableTotal: d.taxableTotal.toString(), cgstTotal: d.cgstTotal.toString(), sgstTotal: d.sgstTotal.toString(), igstTotal: d.igstTotal.toString(), roundOff: d.roundOff.toString(), grandTotal: d.grandTotal.toString() },
    byRate,
    terms: ([["Payment", d.paymentTerms], ["Delivery", d.deliveryTerms], ["Warranty", d.warrantyTerms], ["Other", d.otherTerms]] as [string, string | null][]).filter((t): t is [string, string] => !!t[1]),
    notes: d.notes ?? "",
    einvoice,
    milestones: d.docType === "SO" ? d.milestones.map((m) => ({ label: m.label, percent: m.percent.toString(), amount: m.amount.toString() })) : [],
  };
  data.print = opts.print ?? (await loadPrint(companyId, "SALES", opts.templateId));
  const buf = await renderToBuffer(createElement(SalesDocPdf, { d: data }) as Parameters<typeof renderToBuffer>[0]);
  return { buf, docNo, fileName: `${docNo.replace(/[^\w.-]+/g, "_")}.pdf` };
}
