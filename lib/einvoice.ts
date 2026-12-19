import Decimal from "decimal.js";
import { validateGstin } from "./gstin";

/**
 * E-invoice (IRN) and e-way bill rules (pure). The payload follows the NIC
 * e-invoice schema v1.1; the provider adapter (sandbox first) signs it.
 */
export const IRN_CANCEL_HOURS = 24;
export const EWB_THRESHOLD = 50000;

export type EInvoiceDoc = {
  docType: "TI" | "CN";
  docNo: string;
  docDate: string; // yyyy-mm-dd
  kind: string; // MACHINE | SERVICE | RENTAL
  placeOfSupply: string;
  isInterState: boolean;
  reverseCharge: boolean;
  buyer: { gstin: string | null; name: string; line1: string; line2?: string | null; city: string; pincode: string; stateCode: string };
  ship?: { name: string; line1: string; city: string; pincode: string; stateCode: string } | null;
  lines: { description: string; hsnSac: string; uomCode: string; qty: Decimal.Value; rate: Decimal.Value; discountPct: Decimal.Value; taxRatePct: Decimal.Value; taxable: Decimal.Value; cgst: Decimal.Value; sgst: Decimal.Value; igst: Decimal.Value; total: Decimal.Value }[];
  totals: { taxable: Decimal.Value; cgst: Decimal.Value; sgst: Decimal.Value; igst: Decimal.Value; roundOff: Decimal.Value; grandTotal: Decimal.Value };
  transport?: { distanceKm?: number | null; vehicleNo?: string | null; transporterGstin?: string | null; transporterName?: string | null; mode?: string | null } | null;
  original?: { docNo: string; docDate: string } | null;
};
export type Seller = { gstin: string; legalName: string; tradeName?: string | null; line1: string; line2?: string | null; city: string; pincode: string; stateCode: string; phone?: string | null; email?: string | null };

/** GST unit quantity codes (UQC) for our units of measure. */
const UQC: Record<string, string> = { NOS: "NOS", PCS: "PCS", SET: "SET", KG: "KGS", KGS: "KGS", LTR: "LTR", L: "LTR", MTR: "MTR", M: "MTR", HRS: "OTH", DAY: "OTH", MONTH: "OTH", JOB: "OTH", LOT: "OTH", BOX: "BOX", ROL: "ROL", KL: "KLR" };
export const uqc = (u: string) => UQC[u.toUpperCase()] ?? "OTH";

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const n2 = (v: Decimal.Value) => Number(new Decimal(v).toFixed(2));
const n3 = (v: Decimal.Value) => Number(new Decimal(v).toFixed(3));
/** SAC codes start with 99. */
export const isService = (hsn: string) => hsn.startsWith("99");

/** B2B invoices need an IRN; unregistered (B2C) buyers do not. */
export function einvoiceRequired(doc: { buyerGstin: string | null | undefined }): boolean {
  return !!doc.buyerGstin && validateGstin(doc.buyerGstin).valid;
}

/** An e-way bill is needed to move goods worth more than ₹50,000 (not for services or rental billing). */
export function ewayRequired(doc: { kind: string; grandTotal: Decimal.Value; lines: { hsnSac: string }[] }): boolean {
  if (doc.kind !== "MACHINE") return false;
  return doc.lines.some((l) => !isService(l.hsnSac)) && new Decimal(doc.grandTotal).gt(EWB_THRESHOLD);
}

export function buildEInvoicePayload(doc: EInvoiceDoc, seller: Seller) {
  const services = doc.lines.every((l) => isService(l.hsnSac));
  return {
    Version: "1.1",
    TranDtls: { TaxSch: "GST", SupTyp: "B2B", RegRev: doc.reverseCharge ? "Y" : "N", IgstOnIntra: "N" },
    DocDtls: { Typ: doc.docType === "CN" ? "CRN" : "INV", No: doc.docNo, Dt: dmy(doc.docDate) },
    SellerDtls: { Gstin: seller.gstin, LglNm: seller.legalName, TrdNm: seller.tradeName ?? undefined, Addr1: seller.line1, Addr2: seller.line2 ?? undefined, Loc: seller.city, Pin: Number(seller.pincode), Stcd: seller.stateCode, Ph: seller.phone ?? undefined, Em: seller.email ?? undefined },
    BuyerDtls: { Gstin: doc.buyer.gstin ?? "URP", LglNm: doc.buyer.name, Pos: doc.placeOfSupply, Addr1: doc.buyer.line1, Addr2: doc.buyer.line2 ?? undefined, Loc: doc.buyer.city, Pin: Number(doc.buyer.pincode), Stcd: doc.buyer.stateCode },
    ShipDtls: doc.ship ? { LglNm: doc.ship.name, Addr1: doc.ship.line1, Loc: doc.ship.city, Pin: Number(doc.ship.pincode), Stcd: doc.ship.stateCode } : undefined,
    ItemList: doc.lines.map((l, i) => {
      const gross = new Decimal(l.qty).mul(l.rate);
      return {
        SlNo: String(i + 1), PrdDesc: l.description.slice(0, 300), IsServc: isService(l.hsnSac) ? "Y" : "N", HsnCd: l.hsnSac,
        Qty: n3(l.qty), Unit: uqc(l.uomCode), UnitPrice: n2(l.rate), TotAmt: n2(gross), Discount: n2(gross.sub(l.taxable)),
        AssAmt: n2(l.taxable), GstRt: Number(new Decimal(l.taxRatePct).toString()), IgstAmt: n2(l.igst), CgstAmt: n2(l.cgst), SgstAmt: n2(l.sgst), TotItemVal: n2(l.total),
      };
    }),
    ValDtls: { AssVal: n2(doc.totals.taxable), CgstVal: n2(doc.totals.cgst), SgstVal: n2(doc.totals.sgst), IgstVal: n2(doc.totals.igst), RndOffAmt: n2(doc.totals.roundOff), TotInvVal: n2(doc.totals.grandTotal) },
    RefDtls: doc.original ? { PrecDocDtls: [{ InvNo: doc.original.docNo, InvDt: dmy(doc.original.docDate) }] } : undefined,
    EwbDtls: !services && doc.transport?.distanceKm ? { TransId: doc.transport.transporterGstin ?? undefined, TransName: doc.transport.transporterName ?? undefined, Distance: doc.transport.distanceKm, TransMode: "1", VehNo: doc.transport.vehicleNo?.replace(/\s/g, "") ?? undefined, VehType: "R" } : undefined,
  };
}
export type EInvoicePayload = ReturnType<typeof buildEInvoicePayload>;

/** Schema checks the IRP would reject, in plain language. */
export function validateEInvoice(p: EInvoicePayload): string[] {
  const errs: string[] = [];
  if (p.DocDtls.No.length > 16) errs.push(`Document number ${p.DocDtls.No} is longer than 16 characters.`);
  if (!/^[A-Za-z1-9][A-Za-z0-9/-]{0,15}$/.test(p.DocDtls.No)) errs.push("Document number may only use letters, digits, / and -, and cannot start with 0, / or -.");
  if (!validateGstin(p.SellerDtls.Gstin).valid) errs.push("Our GSTIN is not valid.");
  if (p.BuyerDtls.Gstin !== "URP" && !validateGstin(p.BuyerDtls.Gstin).valid) errs.push("Buyer GSTIN is not valid.");
  for (const [who, pin] of [["Buyer", p.BuyerDtls.Pin], ["Seller", p.SellerDtls.Pin]] as const) if (!(pin >= 100000 && pin <= 999999)) errs.push(`${who} pincode must have 6 digits.`);
  if (!p.ItemList.length) errs.push("The invoice has no lines.");
  p.ItemList.forEach((l) => {
    if (!/^\d{4}(\d{2})?(\d{2})?$/.test(l.HsnCd)) errs.push(`Line ${l.SlNo}: HSN/SAC must be 4, 6 or 8 digits.`);
    if (![0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28].includes(l.GstRt)) errs.push(`Line ${l.SlNo}: GST rate ${l.GstRt}% is not a valid rate.`);
  });
  const sum = p.ItemList.reduce((s, l) => s.add(l.TotItemVal), new Decimal(0)).add(p.ValDtls.RndOffAmt);
  if (sum.sub(p.ValDtls.TotInvVal).abs().gt(1)) errs.push("Line totals do not add up to the invoice value.");
  return errs;
}

/** An IRN can be cancelled only within 24 hours of generation; after that, issue a credit note (rule 6). */
export function canCancelIrn(ackDate: Date | string | null | undefined, now = new Date()): boolean {
  if (!ackDate) return false;
  return now.getTime() - new Date(ackDate).getTime() <= IRN_CANCEL_HOURS * 3600_000;
}

/** E-way bill validity: one day per 200 km (regular cargo); a day ends at midnight IST after the generation date. */
export function ewbValidUntil(generatedAt: Date, distanceKm: number): Date {
  const days = Math.max(1, Math.ceil(distanceKm / 200));
  const ist = new Date(generatedAt.getTime() + 5.5 * 3600_000);
  const endIst = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + days, 23, 59, 59);
  return new Date(endIst - 5.5 * 3600_000);
}

export const EINVOICE_STATUS_LABEL: Record<string, string> = { NOT_REQUIRED: "Not required (B2C)", PENDING: "IRN pending", GENERATED: "IRN generated", FAILED: "IRN failed", CANCELLED: "IRN cancelled" };
