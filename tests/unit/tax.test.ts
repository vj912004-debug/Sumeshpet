import { describe, expect, it } from "vitest";
import { computeTotals, computeLine, placeOfSupply } from "@/lib/tax";

const GJ = "24";

describe("GST tax engine", () => {
  it("Gujarat → Gujarat customer = CGST + SGST", () => {
    const t = computeTotals([{ qty: 1, rate: "1845000", taxRatePct: 18 }], { supplierStateCode: GJ, placeOfSupply: "24" });
    expect(t.isInterState).toBe(false);
    expect(t.cgstTotal).toBe("166050.00");
    expect(t.sgstTotal).toBe("166050.00");
    expect(t.igstTotal).toBe("0.00");
    expect(t.grandTotal).toBe("2177100.00");
  });
  it("Gujarat → Maharashtra customer = IGST", () => {
    const t = computeTotals([{ qty: 1, rate: "1845000", taxRatePct: 18 }], { supplierStateCode: GJ, placeOfSupply: "27" });
    expect(t.isInterState).toBe(true);
    expect(t.igstTotal).toBe("332100.00");
    expect(t.cgstTotal).toBe("0.00");
  });
  it("discounts, multiple rates, round-off to the rupee", () => {
    const t = computeTotals(
      [
        { qty: "4", rate: "6850.50", discountPct: "5", taxRatePct: 18 },
        { qty: "1", rate: "35000", taxRatePct: 18 },
        { qty: "2.5", rate: "99.99", taxRatePct: 5 },
      ],
      { supplierStateCode: GJ, placeOfSupply: GJ },
    );
    // line 1: gross 27402.00, disc 1370.10, taxable 26031.90, cgst = sgst = 2342.87
    expect(t.lines[0]).toMatchObject({ gross: "27402.00", discount: "1370.10", taxable: "26031.90", cgst: "2342.87", sgst: "2342.87" });
    expect(t.subtotal).toBe("62651.98");
    expect(t.taxableTotal).toBe("61281.88");
    const payable = 61281.88 + Number(t.taxTotal);
    expect(Number(t.grandTotal)).toBe(Math.round(payable));
    expect(Number(t.roundOff)).toBeCloseTo(Math.round(payable) - payable, 2);
    expect(t.byRate.map((b) => b.ratePct)).toEqual(["5.00", "18.00"]);
  });
  it("CGST always equals SGST even with odd paise", () => {
    const l = computeLine({ qty: 1, rate: "100.01", taxRatePct: 18 }, false);
    expect(l.cgst).toBe(l.sgst);
  });
  it("reverse charge: tax shown but not payable", () => {
    const t = computeTotals([{ qty: 1, rate: 1000, taxRatePct: 18 }], { supplierStateCode: GJ, placeOfSupply: GJ, reverseCharge: true });
    expect(t.taxTotal).toBe("180.00");
    expect(t.grandTotal).toBe("1000.00");
  });
  it("place of supply: goods → ship-to; services/rental → site by default, billing when configured", () => {
    expect(placeOfSupply({ kind: "MACHINE", billingStateCode: "24", shippingStateCode: "27" })).toBe("27");
    expect(placeOfSupply({ kind: "SERVICE", billingStateCode: "24", shippingStateCode: "27" })).toBe("27");
    expect(placeOfSupply({ kind: "RENTAL", billingStateCode: "24", shippingStateCode: "27", servicePosRule: "BILLING" })).toBe("24");
    expect(placeOfSupply({ kind: "MACHINE", billingStateCode: "24" })).toBe("24");
  });
});
