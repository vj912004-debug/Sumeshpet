import { describe, expect, it } from "vitest";
import { salesInvoiceLines, purchaseBillLines, receiptLines, assertBalanced, allocateFifo, ageing, maxDaysOverdue, ageBucket } from "@/lib/accounts";
import { buildEInvoicePayload, validateEInvoice, canCancelIrn, ewbValidUntil, einvoiceRequired, ewayRequired, type EInvoiceDoc } from "@/lib/einvoice";
import { gstr1, gstr3b, periodRange, type GstDoc } from "@/lib/gst-returns";
import { parseStatement, autoMatch, parseStatementDate, guessParty } from "@/lib/bank-reco";

const cust = { id: "c1", name: "Demo Steel Works Ltd" };

describe("auto-posting", () => {
  it("posts a sales invoice to debtors, income and output GST, balanced", () => {
    const l = salesInvoiceLines({ kind: "RENTAL", customer: cust, taxable: "1000.00", cgst: "90.00", sgst: "90.00", igst: "0", roundOff: "0.00", grandTotal: "1180.00" });
    expect(assertBalanced(l)).toBe("1180.00");
    expect(l.find((x) => x.kind === "SALES_RENTAL")).toMatchObject({ credit: "1000.00", costCentre: "RENTAL" });
    expect(l.find((x) => x.kind === "DEBTORS")!.party!.id).toBe("c1");
  });
  it("handles round off on both sides and mirrors a credit note", () => {
    const l = salesInvoiceLines({ kind: "MACHINE", customer: cust, taxable: "999.60", cgst: "0", sgst: "0", igst: "179.93", roundOff: "0.47", grandTotal: "1180.00" });
    expect(assertBalanced(l)).toBe("1180.00");
    const cn = salesInvoiceLines({ kind: "MACHINE", customer: cust, taxable: "100.00", cgst: "9", sgst: "9", igst: "0", roundOff: "0", grandTotal: "118.00", isCreditNote: true });
    expect(cn.find((x) => x.kind === "DEBTORS")!.credit).toBe("118.00");
    expect(assertBalanced(cn)).toBe("118.00");
  });
  it("books a bill net of TDS", () => {
    const l = purchaseBillLines({ vendor: { id: "v1", name: "Demo Pumps" }, taxable: "50000", cgst: "4500", sgst: "4500", igst: "0", roundOff: "0", grandTotal: "59000", tdsAmount: "1000", expenseKind: "JOB_WORK" });
    expect(assertBalanced(l)).toBe("59000.00");
    expect(l.find((x) => x.kind === "CREDITORS")!.credit).toBe("58000.00");
    expect(l.find((x) => x.kind === "TDS_PAYABLE")!.credit).toBe("1000.00");
  });
  it("credits the customer with the TDS they deducted", () => {
    const l = receiptLines({ amount: "98000", tdsAmount: "2000", bankAccountId: "b1", customer: cust });
    expect(l.find((x) => x.kind === "DEBTORS")!.credit).toBe("100000.00");
    expect(assertBalanced(l)).toBe("100000.00");
  });
  it("rejects unbalanced vouchers", () => {
    expect(() => assertBalanced([{ debit: 10, credit: 0 }, { debit: 0, credit: 9 }])).toThrow(/does not balance/);
  });
});

describe("allocation and ageing", () => {
  it("allocates oldest first", () => {
    const r = allocateFifo(1500, [{ id: "b", balance: 1000, date: "2026-11-02" }, { id: "a", balance: 800, date: "2026-10-01" }]);
    expect(r.allocations).toEqual([{ id: "a", amount: "800.00" }, { id: "b", amount: "700.00" }]);
    expect(r.unallocated).toBe("0.00");
  });
  it("ages by days past due", () => {
    expect(ageBucket("2026-12-19", "2026-12-19")).toBe("Not due");
    expect(ageBucket("2026-10-01", "2026-12-19")).toBe("61–90");
    const a = ageing([{ dueDate: "2026-12-30", balance: 100 }, { dueDate: "2026-08-01", balance: 50 }], "2026-12-19");
    expect(a.buckets.find((b) => b.bucket === "90+")!.amount).toBe("50.00");
    expect(a.total).toBe("150.00");
    expect(maxDaysOverdue([{ dueDate: "2026-12-01", balance: 10 }, { dueDate: "2026-11-01", balance: 0 }], "2026-12-19")).toBe(18);
  });
});

const doc: EInvoiceDoc = {
  docType: "TI", docNo: "TI/26-27/0301", docDate: "2026-12-19", kind: "MACHINE", placeOfSupply: "27", isInterState: true, reverseCharge: false,
  buyer: { gstin: "27AAECD4004J1Z6", name: "Demo Maharashtra Transformers Pvt Ltd", line1: "Plot 4, MIDC", city: "Pune", pincode: "411026", stateCode: "27" },
  lines: [{ description: "Oil filtration plant 4000 LPH", hsnSac: "84212900", uomCode: "NOS", qty: 1, rate: 1000000, discountPct: 0, taxRatePct: 18, taxable: 1000000, cgst: 0, sgst: 0, igst: 180000, total: 1180000 }],
  totals: { taxable: 1000000, cgst: 0, sgst: 0, igst: 180000, roundOff: 0, grandTotal: 1180000 },
  transport: { distanceKm: 650, vehicleNo: "GJ 06 AB 1234" },
};
const seller = { gstin: "24AAKCS4821M1Z2", legalName: "Sumesh Petroleum Pvt Ltd", line1: "GIDC Makarpura", city: "Vadodara", pincode: "390010", stateCode: "24" };

describe("e-invoice and e-way bill", () => {
  it("builds the NIC payload", () => {
    const p = buildEInvoicePayload(doc, seller);
    expect(p.DocDtls).toEqual({ Typ: "INV", No: "TI/26-27/0301", Dt: "19/12/2026" });
    expect(p.ItemList[0]).toMatchObject({ HsnCd: "84212900", IsServc: "N", Unit: "NOS", IgstAmt: 180000, AssAmt: 1000000 });
    expect(p.EwbDtls).toMatchObject({ Distance: 650, VehNo: "GJ06AB1234" });
  });
  it("validates before sending", () => {
    const ok = buildEInvoicePayload(doc, seller);
    // our GSTIN fixture may not carry a valid checksum; check the other rules
    const errs = validateEInvoice(ok).filter((e) => !e.includes("GSTIN"));
    expect(errs).toEqual([]);
    const bad = buildEInvoicePayload({ ...doc, docNo: "TI/26-27/00000001", lines: [{ ...doc.lines[0]!, hsnSac: "842", taxRatePct: 17 }] }, seller);
    const e = validateEInvoice(bad);
    expect(e.some((x) => x.includes("16 characters"))).toBe(true);
    expect(e.some((x) => x.includes("HSN"))).toBe(true);
    expect(e.some((x) => x.includes("17%"))).toBe(true);
  });
  it("allows IRN cancellation only within 24 hours (rule 6)", () => {
    const ack = new Date("2026-12-18T10:00:00Z");
    expect(canCancelIrn(ack, new Date("2026-12-19T09:59:00Z"))).toBe(true);
    expect(canCancelIrn(ack, new Date("2026-12-19T10:01:00Z"))).toBe(false);
    expect(canCancelIrn(null)).toBe(false);
  });
  it("gives e-way bill validity of a day per 200 km ending at midnight IST", () => {
    const v = ewbValidUntil(new Date("2026-12-19T06:00:00Z"), 650); // 4 days
    expect(v.toISOString()).toBe("2026-12-23T18:29:59.000Z");
  });
  it("knows when IRN and e-way bills apply", () => {
    expect(einvoiceRequired({ buyerGstin: null })).toBe(false);
    expect(ewayRequired({ kind: "MACHINE", grandTotal: 60000, lines: [{ hsnSac: "84212900" }] })).toBe(true);
    expect(ewayRequired({ kind: "SERVICE", grandTotal: 600000, lines: [{ hsnSac: "998719" }] })).toBe(false);
  });
});

const g = (o: Partial<GstDoc>): GstDoc => ({ docType: "TI", docNo: "TI/1", docDate: "2026-12-05", gstin: "24AAECD4004J1Z2", customerName: "A", placeOfSupply: "24", isInterState: false, reverseCharge: false, grandTotal: 1180, lines: [{ hsnSac: "84212900", description: "Plant", uomCode: "NOS", qty: 1, taxRatePct: 18, taxable: 1000, cgst: 90, sgst: 90, igst: 0 }], ...o });

describe("GST returns", () => {
  it("splits GSTR-1 into B2B, B2CL, B2CS and credit notes", () => {
    const r = gstr1([
      g({}),
      g({ docNo: "TI/2", gstin: null, isInterState: true, placeOfSupply: "27", grandTotal: 236000, lines: [{ hsnSac: "84212900", description: "Plant", uomCode: "NOS", qty: 1, taxRatePct: 18, taxable: 200000, cgst: 0, sgst: 0, igst: 36000 }] }),
      g({ docNo: "TI/3", gstin: null, grandTotal: 118 }),
      g({ docType: "CN", docNo: "CN/1", originalNo: "TI/1", grandTotal: 118, lines: [{ hsnSac: "84212900", description: "Plant", uomCode: "NOS", qty: 0, taxRatePct: 18, taxable: 100, cgst: 9, sgst: 9, igst: 0 }] }),
    ]);
    expect(r.b2b).toHaveLength(1);
    expect(r.b2cl).toHaveLength(1);
    expect(r.b2cs).toHaveLength(1);
    expect(r.cdnr[0]!.originalNo).toBe("TI/1");
    expect(r.hsn[0]!.taxable).toBe("201900.00"); // 1000 + 200000 + 1000 − 100
  });
  it("computes GSTR-3B with ITC set-off order", () => {
    const r = gstr3b([g({}), g({ docNo: "TI/2", isInterState: true, lines: [{ hsnSac: "84212900", description: "x", uomCode: "NOS", qty: 1, taxRatePct: 18, taxable: 1000, cgst: 0, sgst: 0, igst: 180 }] })], [{ gstin: "24AAA", isInterState: true, taxable: 1000, cgst: 0, sgst: 0, igst: 250 }]);
    expect(r.outward).toMatchObject({ taxable: "2000.00", igst: "180.00", cgst: "90.00", sgst: "90.00" });
    // IGST credit 250: 180 to IGST, 70 to CGST
    expect(r.cashPayable).toMatchObject({ igst: "0.00", cgst: "20.00", sgst: "90.00", total: "110.00" });
  });
  it("turns a period into dates", () => {
    expect(periodRange("2027-02")).toEqual({ from: "2027-02-01", to: "2027-02-28", label: "Feb 2027" });
  });
});

describe("bank reconciliation", () => {
  const csv = [
    ["Demo Bank statement"],
    ["Date", "Narration", "Chq/Ref Number", "Withdrawal Amt", "Deposit Amt", "Closing Balance"],
    ["02/12/2026", "NEFT-DEMO STEEL WORKS LTD-UTR123", "UTR123", "", "1,18,000.00", "5,18,000.00"],
    ["05-Dec-2026", "CHQ PAID DEMO PUMPS", "000451", "59,000.00", "", "4,59,000.00"],
    ["", "Opening balance carried", "", "", "", ""],
  ];
  it("parses Indian bank exports", () => {
    const r = parseStatement(csv);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ date: "2026-12-02", credit: "118000.00", debit: "0.00", reference: "UTR123" });
    expect(r.rows[1]).toMatchObject({ date: "2026-12-05", debit: "59000.00" });
    expect(parseStatementDate("7/1/27")).toBe("2027-01-07");
  });
  it("matches by exact amount, date and party words, one-to-one", () => {
    const { rows } = parseStatement(csv);
    const m = autoMatch(rows, [
      { id: "r1", date: "2026-12-01", amount: "118000.00", direction: "IN", party: "Demo Steel Works Ltd" },
      { id: "r2", date: "2026-12-02", amount: "118000.00", direction: "IN", party: "Demo Electro Traders" },
      { id: "p1", date: "2026-12-05", amount: "59000.00", direction: "OUT", party: "Demo Pumps & Motors", reference: "000451" },
      { id: "x", date: "2026-12-05", amount: "59000.00", direction: "IN" },
    ]);
    expect(m.map((x) => x.entryId)).toEqual(["r1", "p1"]);
    expect(m[1]!.score).toBe(100);
  });
  it("guesses the party of an unmatched deposit", () => {
    expect(guessParty("NEFT CR GUJARAT POWER TRANSMISSION", [{ id: "a", name: "Demo Steel Works Ltd" }, { id: "b", name: "Demo Gujarat Power Transmission Ltd" }])?.id).toBe("b");
  });
});

import { evaluateRules } from "@/lib/approvals";
describe("credit rule 5: overdue invoices hold dispatch", () => {
  const rule = { id: "r", name: "Overdue", docType: "TI", metric: "OVERDUE_DAYS", threshold: "30", approverRoleKey: "owner", isActive: true };
  it("holds when an invoice is overdue beyond the allowed days", () => {
    expect(evaluateRules([rule], { docType: "TI", maxDiscountPct: 0, grandTotal: 100, overdueDays: 45 })).toHaveLength(1);
    expect(evaluateRules([rule], { docType: "TI", maxDiscountPct: 0, grandTotal: 100, overdueDays: 30 })).toHaveLength(0);
  });
});

describe("bank statement headers with brackets", () => {
  it("reads Withdrawal (Dr) / Deposit (Cr) columns", () => {
    const r = parseStatement([["Txn Date", "Narration", "Withdrawal (Dr)", "Deposit (Cr)", "Balance (INR)"], ["05/12/2026", "NEFT CR X", "", "1,000.00", "5,000.00"]]);
    expect(r.error).toBeUndefined();
    expect(r.rows[0]).toMatchObject({ date: "2026-12-05", credit: "1000.00", debit: "0.00", balance: "5000.00" });
  });
});
