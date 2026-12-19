import { describe, expect, it } from "vitest";
import { stockIn, stockOut, countDifference, StockError } from "@/lib/stock";
import { explodeBom, netRequirements, type BomMap } from "@/lib/mrp";
import { jobCost, workOrderProgress } from "@/lib/costing";
import { threeWayMatch, tdsFor, purchaseNextStatus, purchaseStatusLabel, grnCountedQty } from "@/lib/purchase";
import { woCanMove, testCertResult, serialNumbers } from "@/lib/make";
import { lineBalances } from "@/lib/conversions";

describe("stock valuation (weighted average)", () => {
  it("averages receipts and issues at the average", () => {
    let b = { qty: "0", value: "0" };
    b = stockIn(b, 10, 100);
    b = stockIn(b, 10, 130);
    expect(b).toMatchObject({ qty: "20.000", value: "2300.00" });
    const out = stockOut(b, 5);
    expect(out.rate).toBe("115");
    expect(out.movedValue).toBe("575.00");
    expect(out.value).toBe("1725.00");
  });
  it("takes the exact remaining value on the last unit", () => {
    const b = { qty: "3", value: "100.00" };
    const out = stockOut(b, 3);
    expect(out.movedValue).toBe("100.00");
    expect(out.value).toBe("0.00");
  });
  it("refuses to go negative unless the location allows it (rule 7)", () => {
    expect(() => stockOut({ qty: "2", value: "20" }, 3, { itemLabel: "Heater 18 kW" })).toThrow(StockError);
    expect(() => stockOut({ qty: "2", value: "20" }, 3, { itemLabel: "Heater 18 kW" })).toThrow(/only 2 in stock/);
    expect(stockOut({ qty: "2", value: "20" }, 3, { allowNegative: true }).qty).toBe("-1.000");
  });
  it("computes count differences", () => {
    expect(countDifference("10", "8.5")).toBe("-1.500");
  });
});

describe("MRP", () => {
  const boms: BomMap = new Map([
    ["PLANT", { lines: [{ itemId: "FRAME", qty: 1 }, { itemId: "VAC-SKID", qty: 1 }, { itemId: "HEATER", qty: 2 }] }],
    ["VAC-SKID", { name: "Vacuum skid", lines: [{ itemId: "PUMP", qty: 1 }, { itemId: "HEATER", qty: 1 }] }],
  ]);
  it("explodes sub-assemblies and multiplies quantities", () => {
    const r = explodeBom("PLANT", 2, boms);
    const heater = r.filter((x) => x.itemId === "HEATER");
    expect(heater.map((h) => h.qty).sort()).toEqual(["2.000", "4.000"]);
    expect(r.find((x) => x.itemId === "PUMP")).toMatchObject({ qty: "2.000", path: "Vacuum skid", qtyPer: "1.000" });
  });
  it("detects BOM loops", () => {
    const loop: BomMap = new Map([["A", { lines: [{ itemId: "B", qty: 1 }] }], ["B", { lines: [{ itemId: "A", qty: 1 }] }]]);
    expect(() => explodeBom("A", 1, loop)).toThrow(/loop/);
  });
  it("nets demand against stock, open POs and indents, then tops up to reorder level", () => {
    const s = netRequirements(
      [{ itemId: "HEATER", qty: 6, workOrderNo: "WO/1" }, { itemId: "PUMP", qty: 2, workOrderNo: "WO/1" }],
      new Map([
        ["HEATER", { onHand: 2, onOrder: 1, indented: 0 }],
        ["PUMP", { onHand: 5, onOrder: 0, indented: 0, reorderLevel: 4 }],
      ]),
    );
    expect(s.find((x) => x.itemId === "HEATER")).toMatchObject({ net: "3.000", suggest: "3.000", reason: "SHORTAGE", workOrders: ["WO/1"] });
    // projected 5 - 2 = 3 < reorder 4 → indent 1
    expect(s.find((x) => x.itemId === "PUMP")).toMatchObject({ net: "0.000", suggest: "1.000", reason: "REORDER" });
  });
});

describe("job costing", () => {
  it("compares estimate and actual and gives margins", () => {
    const c = jobCost({ bom: [{ requiredQty: 2, stdRate: 1000 }, { requiredQty: 1, stdRate: 3000 }], plannedHours: 10, actualHours: 12, labourRate: 500, overheadPct: 10, issuedValue: 5200, actualJobWork: 800, saleValue: 20000 });
    expect(c.estimated).toMatchObject({ material: "5000.00", labour: "5000.00", overhead: "1000.00", total: "11000.00" });
    expect(c.actual).toMatchObject({ material: "5200.00", labour: "6000.00", jobWork: "800.00", overhead: "1200.00", total: "13200.00" });
    expect(c.variance).toBe("2200.00");
    expect(c.estMarginPct).toBe("45");
    expect(c.actMarginPct).toBe("34");
  });
  it("weights progress by planned hours", () => {
    expect(workOrderProgress([{ status: "DONE", plannedHours: 30 }, { status: "IN_PROGRESS", plannedHours: 20 }, { status: "PENDING", plannedHours: 50 }])).toBe(40);
    expect(workOrderProgress([{ status: "DONE", plannedHours: 0 }, { status: "PENDING", plannedHours: 0 }])).toBe(50);
  });
});

describe("purchase", () => {
  it("runs the status machine with approval", () => {
    expect(purchaseNextStatus("PO", "DRAFT", "submit", true)).toBe("PENDING_APPROVAL");
    expect(purchaseNextStatus("GRN", "DRAFT", "submit")).toBe("APPROVED");
    expect(purchaseStatusLabel("GRN", "APPROVED")).toBe("Posted");
    expect(() => purchaseNextStatus("GRN", "APPROVED", "markSent")).toThrow();
  });
  it("counts only accepted GRN quantity against the PO", () => {
    const bal = lineBalances([{ id: "po1", qty: 10 }], [{ sourceLineId: "po1", qty: grnCountedQty({ qty: 6, acceptedQty: 4 }).toString(), docStatus: "APPROVED" }]);
    expect(bal[0]!.remaining).toBe("6.000");
  });
  it("flags 3-way mismatches", () => {
    const r = threeWayMatch([
      { lineNo: 1, description: "Pump", billQty: 2, billRate: 1000, poRate: 1000, receivedQty: 2, billedBefore: 0 },
      { lineNo: 2, description: "Heater", billQty: 3, billRate: 1100, poRate: 1000, receivedQty: 4, billedBefore: 2 },
    ]);
    expect(r.status).toBe("MISMATCH");
    expect(r.lines[0]!.ok).toBe(true);
    expect(r.lines[1]!.issues).toHaveLength(2);
    expect(threeWayMatch([{ lineNo: 1, description: "x", billQty: 1, billRate: 1040, poRate: 1000, receivedQty: 1, billedBefore: 0 }], 5).status).toBe("MATCHED");
  });
  it("computes TDS by section and PAN", () => {
    expect(tdsFor("194C", 50000, { pan: "AAACX1234B" })).toEqual({ ratePct: "2", amount: "1000.00" });
    expect(tdsFor("194C", 50000, { pan: "ABCPX1234B" })).toEqual({ ratePct: "1", amount: "500.00" });
    expect(tdsFor("194J", 12345, { pan: "AAACX1234B" }).amount).toBe("1235.00");
    expect(tdsFor("194J", 1000, { pan: null }).ratePct).toBe("20");
    expect(tdsFor(null, 1000).amount).toBe("0.00");
  });
});

describe("make", () => {
  it("guards work order moves", () => {
    expect(woCanMove("DRAFT", "RELEASED")).toBe(true);
    expect(woCanMove("COMPLETED", "IN_PROGRESS")).toBe(false);
  });
  it("judges a test certificate", () => {
    expect(testCertResult({ capacityLph: 4000, flowRateLph: 3950, vacuumMbar: 0.8, bdvAfterKv: 72, moistureAfterPpm: 6 }).result).toBe("PASS");
    const f = testCertResult({ capacityLph: 4000, flowRateLph: 3500, bdvAfterKv: 55 });
    expect(f.result).toBe("FAIL");
    expect(f.reasons).toHaveLength(2);
  });
  it("numbers units", () => {
    expect(serialNumbers("SPF", 7, 2, 2026)).toEqual(["SPF-26007-1", "SPF-26007-2"]);
  });
});
