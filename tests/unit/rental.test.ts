import { describe, expect, it } from "vitest";
import { billingWindow, chargeForRange, minimumShortfall, planInvoice, type BillableLine } from "@/lib/rental-billing";
import { clashMessage, findClashes, machineStateOn, nextFreeDate, utilisation, type Block } from "@/lib/availability";
import { addMonths, daysInclusive, monthEnd } from "@/lib/dates";

describe("dates", () => {
  it("handles month ends and inclusive days", () => {
    expect(monthEnd("2027-02-10")).toBe("2027-02-28");
    expect(monthEnd("2028-02-10")).toBe("2028-02-29");
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(daysInclusive("2026-12-01", "2026-12-31")).toBe(31);
  });
});

describe("rental charges (business rule 3)", () => {
  it("bills a full calendar month at the monthly rate", () => {
    expect(chargeForRange("MONTH", "185000", "2026-11-01", "2026-11-30")).toMatchObject({ days: 30, amount: "185000.00", note: "1 month" });
  });
  it("pro-rates part months by days of that month", () => {
    // 12 of 31 days of December
    expect(chargeForRange("MONTH", "186000", "2026-12-20", "2026-12-31").amount).toBe("72000.00");
    // 20 Nov – 10 Dec: 11/30 + 10/31
    const c = chargeForRange("MONTH", "93000", "2026-11-20", "2026-12-10");
    expect(c.amount).toBe("64100.00");
    expect(c.note).toBe("11/30 days + 10/31 days");
  });
  it("bills weeks and days", () => {
    expect(chargeForRange("WEEK", "70000", "2026-12-01", "2026-12-17")).toMatchObject({ days: 17, amount: "170000.00", note: "2 weeks + 3 days" });
    expect(chargeForRange("DAY", "9500", "2026-12-01", "2026-12-03").amount).toBe("28500.00");
  });
  const line = (o: Partial<BillableLine>): BillableLine => ({ id: "l1", description: "6000 LPH plant on rent", machineLabel: "RM-01", rate: "186000", hsnSac: "997319", taxRatePct: "18", status: "DISPATCHED", dispatchedAt: "2026-11-20", returnedAt: null, billedUpTo: null, minChargeBilled: false, ...o });
  it("bills only unbilled, elapsed days of the period", () => {
    expect(billingWindow(line({}), "2026-11-01", "2026-11-30", "2026-12-19")).toEqual({ from: "2026-11-20", to: "2026-11-30" });
    expect(billingWindow(line({ billedUpTo: "2026-11-30" }), "2026-12-01", "2026-12-31", "2026-12-19")).toEqual({ from: "2026-12-01", to: "2026-12-19" });
    expect(billingWindow(line({ billedUpTo: "2026-12-31" }), "2026-12-01", "2026-12-31", "2027-01-01")).toBeNull();
    expect(billingWindow(line({ status: "BOOKED", dispatchedAt: null }), "2026-12-01", "2026-12-31", "2027-01-01")).toBeNull();
  });
  it("never bills the same days twice across runs", () => {
    const terms = { basis: "MONTH" as const, minDays: 30, transportCharges: "24000", transportBilled: false, operatorRequired: false, operatorDayRate: "0" };
    const p1 = planInvoice(terms, [line({})], [], "2026-11-01", "2026-11-30", "2026-12-01");
    expect(p1.billedUpTo.l1).toBe("2026-11-30");
    expect(p1.lines.map((l) => l.kind)).toEqual(["RENT", "TRANSPORT"]);
    const p2 = planInvoice({ ...terms, transportBilled: true }, [line({ billedUpTo: "2026-11-30" })], [], "2026-11-01", "2026-11-30", "2026-12-01");
    expect(p2.lines).toHaveLength(0);
  });
  it("charges the minimum period once when returned early", () => {
    const terms = { basis: "MONTH" as const, minDays: 30, transportCharges: "0", transportBilled: true, operatorRequired: true, operatorDayRate: "2500" };
    const l = line({ dispatchedAt: "2026-12-01", returnedAt: "2026-12-12", status: "RETURNED" });
    expect(minimumShortfall(l, 30)).toBe(18);
    const p = planInvoice(terms, [l], [{ id: "d1", description: "Hose damaged", chargeAmount: "8500", machineLabel: "RM-01" }], "2026-12-01", "2026-12-31", "2027-01-01");
    const kinds = p.lines.map((x) => x.kind);
    expect(kinds).toEqual(["RENT", "MINIMUM", "OPERATOR", "DAMAGE"]);
    const min = p.lines[1]!;
    expect(min.qty).toBe("18");
    expect(min.rate).toBe("6200.00"); // 186000 / 30
    expect(p.lines[2]!.qty).toBe("12");
    expect(p.minChargeLineIds).toEqual(["l1"]);
    // already charged → not again
    const again = planInvoice(terms, [{ ...l, billedUpTo: "2026-12-12", minChargeBilled: true }], [], "2026-12-01", "2026-12-31", "2027-01-01");
    expect(again.lines).toHaveLength(0);
  });
});

describe("availability (business rule 4)", () => {
  const blocks: Block[] = [
    { id: "b1", machineId: "m1", fromDate: "2026-12-01", toDate: "2027-01-31", kind: "CONTRACT", label: "RC/26-27/0003" },
    { id: "b2", machineId: "m1", fromDate: "2027-02-05", toDate: "2027-02-10", kind: "MAINTENANCE", label: "MJ/26-27/0002" },
    { id: "b3", machineId: "m2", fromDate: "2026-12-01", toDate: "2027-01-31", kind: "CONTRACT", label: "other", isActive: false },
  ];
  it("detects overlap, including maintenance, and ignores cancelled blocks", () => {
    expect(findClashes(blocks, "m1", "2027-01-31", "2027-02-02").map((b) => b.id)).toEqual(["b1"]);
    expect(findClashes(blocks, "m1", "2027-02-01", "2027-02-04")).toHaveLength(0);
    expect(findClashes(blocks, "m1", "2027-02-08", "2027-02-20").map((b) => b.id)).toEqual(["b2"]);
    expect(findClashes(blocks, "m2", "2026-12-10", "2026-12-20")).toHaveLength(0);
    expect(findClashes(blocks, "m1", "2026-12-10", "2026-12-20", ["b1"])).toHaveLength(0);
  });
  it("finds the next free start for the same length", () => {
    expect(nextFreeDate(blocks, "m1", "2026-12-15", 10)).toBe("2027-02-11");
    expect(nextFreeDate(blocks, "m1", "2026-12-15", 4)).toBe("2027-02-01");
    expect(clashMessage("RM-01", findClashes(blocks, "m1", "2026-12-15", "2026-12-24"), blocks, "m1", "2026-12-15", "2026-12-24")).toContain("Next free from 11-02-2027");
  });
  it("derives fleet status", () => {
    const yard = { isActive: true };
    expect(machineStateOn("2027-02-06", yard, blocks, [])).toBe("MAINTENANCE");
    expect(machineStateOn("2026-11-25", yard, blocks, [])).toBe("RESERVED");
    expect(machineStateOn("2026-12-05", yard, blocks, [{ status: "DISPATCHED", dispatchedAt: "2026-12-01", returnedAt: null }])).toBe("ON_RENT");
    expect(machineStateOn("2026-12-01", yard, blocks, [{ status: "DISPATCHED", dispatchedAt: "2026-12-01", returnedAt: null }])).toBe("IN_TRANSIT");
    expect(machineStateOn("2027-03-01", yard, blocks, [])).toBe("AVAILABLE");
    expect(machineStateOn("2027-03-01", { isActive: false }, blocks, [])).toBe("RETIRED");
  });
  it("measures utilisation without double counting", () => {
    const u = utilisation([{ dispatchedAt: "2026-11-01", returnedAt: "2026-11-15" }, { dispatchedAt: "2026-11-10", returnedAt: "2026-11-20" }], "2026-11-01", "2026-11-30");
    expect(u).toEqual({ daysOnRent: 20, totalDays: 30, pct: 67 });
  });
});
