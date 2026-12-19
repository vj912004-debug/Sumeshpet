import Decimal from "decimal.js";

/**
 * GST return data (pure). GSTR-1 sections from posted invoices and credit
 * notes, GSTR-3B summary with input tax credit from booked purchase bills.
 */
export type GstDoc = {
  docType: "TI" | "CN";
  docNo: string;
  docDate: string; // yyyy-mm-dd
  gstin: string | null;
  customerName: string;
  placeOfSupply: string;
  isInterState: boolean;
  reverseCharge: boolean;
  grandTotal: Decimal.Value;
  originalNo?: string | null;
  originalDate?: string | null;
  lines: { hsnSac: string; description: string; uomCode: string; qty: Decimal.Value; taxRatePct: Decimal.Value; taxable: Decimal.Value; cgst: Decimal.Value; sgst: Decimal.Value; igst: Decimal.Value }[];
};
export type GstBill = { gstin: string | null; isInterState: boolean; taxable: Decimal.Value; cgst: Decimal.Value; sgst: Decimal.Value; igst: Decimal.Value; reverseCharge?: boolean };

/** B2C large: inter-state invoice to an unregistered buyer above ₹1,00,000 (from Aug 2024). */
export const B2CL_LIMIT = 100000;

const D = (v: Decimal.Value) => new Decimal(v);
const f2 = (d: Decimal) => d.toFixed(2);
type Rated = { rate: string; taxable: Decimal; igst: Decimal; cgst: Decimal; sgst: Decimal };

function byRate(lines: GstDoc["lines"]): Rated[] {
  const m = new Map<string, Rated>();
  for (const l of lines) {
    const k = D(l.taxRatePct).toString();
    const r = m.get(k) ?? { rate: k, taxable: D(0), igst: D(0), cgst: D(0), sgst: D(0) };
    r.taxable = r.taxable.add(l.taxable); r.igst = r.igst.add(l.igst); r.cgst = r.cgst.add(l.cgst); r.sgst = r.sgst.add(l.sgst);
    m.set(k, r);
  }
  return [...m.values()];
}
const outRated = (r: Rated) => ({ rate: r.rate, taxable: f2(r.taxable), igst: f2(r.igst), cgst: f2(r.cgst), sgst: f2(r.sgst) });

export function gstr1(docs: GstDoc[]) {
  const inv = docs.filter((d) => d.docType === "TI");
  const cns = docs.filter((d) => d.docType === "CN");
  const b2b = inv.filter((d) => d.gstin).map((d) => ({ gstin: d.gstin!, name: d.customerName, docNo: d.docNo, docDate: d.docDate, value: D(d.grandTotal).toFixed(2), pos: d.placeOfSupply, reverseCharge: d.reverseCharge, rates: byRate(d.lines).map(outRated) }));
  const b2cl = inv.filter((d) => !d.gstin && d.isInterState && D(d.grandTotal).gt(B2CL_LIMIT)).map((d) => ({ docNo: d.docNo, docDate: d.docDate, value: D(d.grandTotal).toFixed(2), pos: d.placeOfSupply, rates: byRate(d.lines).map(outRated) }));
  const small = inv.filter((d) => !d.gstin && !(d.isInterState && D(d.grandTotal).gt(B2CL_LIMIT)));
  const b2csMap = new Map<string, Rated & { pos: string; supplyType: string }>();
  for (const d of small) for (const r of byRate(d.lines)) {
    const k = `${d.placeOfSupply}|${r.rate}`;
    const p = b2csMap.get(k) ?? { ...r, taxable: D(0), igst: D(0), cgst: D(0), sgst: D(0), pos: d.placeOfSupply, supplyType: d.isInterState ? "INTER" : "INTRA" };
    p.taxable = p.taxable.add(r.taxable); p.igst = p.igst.add(r.igst); p.cgst = p.cgst.add(r.cgst); p.sgst = p.sgst.add(r.sgst);
    b2csMap.set(k, p);
  }
  const b2cs = [...b2csMap.values()].map((r) => ({ pos: r.pos, supplyType: r.supplyType, ...outRated(r) }));
  const cdnr = cns.filter((d) => d.gstin).map((d) => ({ gstin: d.gstin!, name: d.customerName, noteNo: d.docNo, noteDate: d.docDate, originalNo: d.originalNo ?? null, originalDate: d.originalDate ?? null, value: D(d.grandTotal).toFixed(2), pos: d.placeOfSupply, rates: byRate(d.lines).map(outRated) }));
  const cdnur = cns.filter((d) => !d.gstin).map((d) => ({ noteNo: d.docNo, noteDate: d.docDate, value: D(d.grandTotal).toFixed(2), pos: d.placeOfSupply, rates: byRate(d.lines).map(outRated) }));

  // HSN summary: credit notes reduce
  const hsn = new Map<string, { hsn: string; description: string; uqc: string; qty: Decimal; taxable: Decimal; igst: Decimal; cgst: Decimal; sgst: Decimal; rate: string }>();
  for (const d of docs) {
    const sign = d.docType === "CN" ? -1 : 1;
    for (const l of d.lines) {
      const k = `${l.hsnSac}|${D(l.taxRatePct).toString()}`;
      const h = hsn.get(k) ?? { hsn: l.hsnSac, description: l.description.slice(0, 30), uqc: l.uomCode, qty: D(0), taxable: D(0), igst: D(0), cgst: D(0), sgst: D(0), rate: D(l.taxRatePct).toString() };
      h.qty = h.qty.add(D(l.qty).mul(sign)); h.taxable = h.taxable.add(D(l.taxable).mul(sign)); h.igst = h.igst.add(D(l.igst).mul(sign)); h.cgst = h.cgst.add(D(l.cgst).mul(sign)); h.sgst = h.sgst.add(D(l.sgst).mul(sign));
      hsn.set(k, h);
    }
  }
  const hsnRows = [...hsn.values()].sort((a, b) => a.hsn.localeCompare(b.hsn)).map((h) => ({ hsn: h.hsn, description: h.description, uqc: h.uqc, rate: h.rate, qty: h.qty.toFixed(3), taxable: f2(h.taxable), igst: f2(h.igst), cgst: f2(h.cgst), sgst: f2(h.sgst) }));

  const nums = (xs: GstDoc[]) => xs.map((d) => d.docNo).sort();
  const docSummary = [
    { nature: "Invoices for outward supply", from: nums(inv)[0] ?? null, to: nums(inv).at(-1) ?? null, total: inv.length },
    { nature: "Credit notes", from: nums(cns)[0] ?? null, to: nums(cns).at(-1) ?? null, total: cns.length },
  ];
  const sum = (xs: { taxable: string; igst: string; cgst: string; sgst: string }[]) => xs.reduce((s, r) => ({ taxable: s.taxable.add(r.taxable), igst: s.igst.add(r.igst), cgst: s.cgst.add(r.cgst), sgst: s.sgst.add(r.sgst) }), { taxable: D(0), igst: D(0), cgst: D(0), sgst: D(0) });
  return { b2b, b2cl, b2cs, cdnr, cdnur, hsn: hsnRows, docSummary, totals: { hsn: Object.fromEntries(Object.entries(sum(hsnRows)).map(([k, v]) => [k, f2(v)])) } };
}

export type Gstr3b = ReturnType<typeof gstr3b>;

/**
 * GSTR-3B: 3.1(a) outward taxable supplies (net of credit notes), 4(A)(5) ITC from
 * bills, and tax payable after set-off. Set-off order: IGST credit → IGST, CGST, SGST;
 * CGST credit → CGST, IGST; SGST credit → SGST, IGST (CGST and SGST never cross).
 */
export function gstr3b(docs: GstDoc[], bills: GstBill[]) {
  const out = { taxable: D(0), igst: D(0), cgst: D(0), sgst: D(0) };
  for (const d of docs) {
    const s = d.docType === "CN" ? -1 : 1;
    for (const l of d.lines) { out.taxable = out.taxable.add(D(l.taxable).mul(s)); out.igst = out.igst.add(D(l.igst).mul(s)); out.cgst = out.cgst.add(D(l.cgst).mul(s)); out.sgst = out.sgst.add(D(l.sgst).mul(s)); }
  }
  const itc = { igst: D(0), cgst: D(0), sgst: D(0) };
  for (const b of bills) if (b.gstin && !b.reverseCharge) { itc.igst = itc.igst.add(b.igst); itc.cgst = itc.cgst.add(b.cgst); itc.sgst = itc.sgst.add(b.sgst); }

  const pay = { igst: Decimal.max(0, out.igst), cgst: Decimal.max(0, out.cgst), sgst: Decimal.max(0, out.sgst) };
  const credit = { ...itc };
  const use = (from: keyof typeof credit, to: keyof typeof pay) => { const x = Decimal.min(credit[from], pay[to]); credit[from] = credit[from].sub(x); pay[to] = pay[to].sub(x); };
  use("igst", "igst"); use("igst", "cgst"); use("igst", "sgst");
  use("cgst", "cgst"); use("cgst", "igst");
  use("sgst", "sgst"); use("sgst", "igst");
  const o = (x: { igst: Decimal; cgst: Decimal; sgst: Decimal }) => ({ igst: f2(x.igst), cgst: f2(x.cgst), sgst: f2(x.sgst), total: f2(x.igst.add(x.cgst).add(x.sgst)) });
  return { outward: { taxable: f2(out.taxable), ...o(out) }, itc: o(itc), cashPayable: o(pay), creditCarriedForward: o(credit) };
}

/** Period helpers: "2026-12" → first and last day. */
export function periodRange(period: string): { from: string; to: string; label: string } {
  const [y, m] = period.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return { from: `${period}-01`, to: `${period}-${String(last).padStart(2, "0")}`, label: `${names[m - 1]} ${y}` };
}
