import { describe, expect, it } from "vitest";
import { evaluateReading, evaluateValue, improvement, recommendation, type OilParam } from "@/lib/oil";
import { slaDue, slaState } from "@/lib/sla";
import { billingPeriods, renewalDue, renewalPeriod, scheduleVisits } from "@/lib/amc";
import { suggestTechnicians } from "@/lib/tech-suggest";
import { assertTransition, canTransition, coverageFor } from "@/lib/rent-serve";
import { BUSINESS_CONFIG } from "@/lib/config";
import { canConvert, conversionsFor } from "@/lib/conversions";
import { availableActions, statusLabel } from "@/lib/doc-status";

const PARAMS: OilParam[] = [
  { code: "BDV", name: "Breakdown voltage", unit: "kV", direction: "MIN", warnLimit: "60", failLimit: "50", sortOrder: 1 },
  { code: "PPM", name: "Moisture", unit: "ppm", direction: "MAX", warnLimit: "15", failLimit: "25", sortOrder: 2 },
  { code: "ACID", name: "Acidity", unit: "mg KOH/g", direction: "MAX", warnLimit: "0.1", failLimit: "0.2", sortOrder: 3 },
];

describe("oil test evaluation", () => {
  it("applies MIN and MAX limits with a watch band", () => {
    expect(evaluateValue(PARAMS[0]!, "72")).toBe("PASS");
    expect(evaluateValue(PARAMS[0]!, "55")).toBe("WARN");
    expect(evaluateValue(PARAMS[0]!, "38")).toBe("FAIL");
    expect(evaluateValue(PARAMS[1]!, "18")).toBe("WARN");
    expect(evaluateValue(PARAMS[1]!, "")).toBeNull();
  });
  it("takes the worst parameter and explains it", () => {
    const r = evaluateReading(PARAMS, { BDV: "38", PPM: "32", ACID: "0.05" });
    expect(r.verdict).toBe("FAIL");
    expect(r.flags).toBe("Breakdown voltage 38 kV below 50 kV; Moisture 32 ppm above 25 ppm");
    expect(recommendation("FAIL", ["BDV", "PPM"])).toMatch(/Re-filtration/);
    expect(recommendation("FAIL", ["ACID"])).toMatch(/reclamation/);
  });
  it("shows before/after improvement", () => {
    const imp = improvement(PARAMS, { BDV: "38", PPM: "32" }, { BDV: "68", PPM: "8" });
    expect(imp.map((i) => i.better)).toEqual([true, true]);
  });
});

describe("SLA", () => {
  const at = new Date("2026-12-19T04:00:00Z");
  it("sets due times by priority; an AMC can shorten response", () => {
    expect(slaDue(BUSINESS_CONFIG.slaHours, "CRITICAL", at).responseDueAt.toISOString()).toBe("2026-12-19T08:00:00.000Z");
    expect(slaDue(BUSINESS_CONFIG.slaHours, "NORMAL", at, 8).responseDueAt.toISOString()).toBe("2026-12-19T12:00:00.000Z");
    expect(slaDue(BUSINESS_CONFIG.slaHours, "NORMAL", at, 48).responseDueAt.toISOString()).toBe("2026-12-20T04:00:00.000Z");
  });
  it("tracks state", () => {
    const due = new Date("2026-12-20T04:00:00Z");
    expect(slaState(at, due, null, new Date("2026-12-19T10:00:00Z"))).toBe("ON_TRACK");
    expect(slaState(at, due, null, new Date("2026-12-20T00:00:00Z"))).toBe("AT_RISK");
    expect(slaState(at, due, null, new Date("2026-12-20T05:00:00Z"))).toBe("BREACHED");
    expect(slaState(at, due, new Date("2026-12-19T20:00:00Z"))).toBe("MET");
    expect(slaState(at, due, new Date("2026-12-21T20:00:00Z"))).toBe("MISSED");
  });
});

describe("AMC", () => {
  it("spreads visits evenly through the year", () => {
    expect(scheduleVisits("2026-04-01", "2027-03-31", 4)).toEqual(["2026-05-16", "2026-08-15", "2026-11-15", "2027-02-14"]);
    expect(scheduleVisits("2026-04-01", "2026-09-30", 4)).toHaveLength(2);
  });
  it("splits billing into equal periods; the last absorbs rounding", () => {
    const q = billingPeriods("2026-04-01", "2027-03-31", "QUARTERLY", "100000");
    expect(q.map((p) => [p.from, p.to])).toEqual([["2026-04-01", "2026-06-30"], ["2026-07-01", "2026-09-30"], ["2026-10-01", "2026-12-31"], ["2027-01-01", "2027-03-31"]]);
    expect(q.map((p) => p.amount)).toEqual(["25000.00", "25000.00", "25000.00", "25000.00"]);
    expect(billingPeriods("2026-04-01", "2027-03-31", "QUARTERLY", "100000.01").at(-1)!.amount).toBe("25000.01");
    expect(billingPeriods("2026-04-01", "2027-03-31", "UPFRONT", "90000")).toHaveLength(1);
  });
  it("drafts renewal 30 days ahead", () => {
    expect(renewalDue("2027-01-10", "2026-12-19")).toBe(true);
    expect(renewalDue("2027-02-10", "2026-12-19")).toBe(false);
    expect(renewalPeriod("2026-01-11", "2027-01-10")).toEqual({ start: "2027-01-11", end: "2028-01-10" });
  });
});

describe("technician suggestion", () => {
  it("prefers free, skilled, local technicians", () => {
    const s = suggestTechnicians(
      [
        { id: "a", name: "Demo Tech A", skills: ["FILTRATION"], baseCity: "Vadodara" },
        { id: "b", name: "Demo Tech B", skills: ["FILTRATION", "DRY_OUT"], baseCity: "Surat" },
        { id: "c", name: "Demo Tech C", skills: ["DRY_OUT"], baseCity: "Surat" },
      ],
      [{ technicianId: "b", from: "2026-12-21", to: "2026-12-23", label: "JC/26-27/0004" }],
      { kind: "DRY_OUT", city: "Surat", from: "2026-12-22", to: "2026-12-22" },
    );
    expect(s.map((x) => x.id)).toEqual(["c", "a", "b"]);
    expect(s[2]!.clash).toBe("JC/26-27/0004");
  });
});

describe("status machines and coverage", () => {
  it("allows only defined moves", () => {
    expect(canTransition("contract", "DRAFT", "CONFIRMED")).toBe(true);
    expect(canTransition("contract", "ACTIVE", "CANCELLED")).toBe(false);
    expect(() => assertTransition("call", "CLOSED", "OPEN")).toThrow(/closed service call cannot be moved to open/);
  });
  it("decides coverage", () => {
    expect(coverageFor({ warrantyUntil: "2027-06-30", onDate: "2026-12-19", hasActiveAmc: true, isRentalMachine: false })).toBe("WARRANTY");
    expect(coverageFor({ warrantyUntil: "2026-06-30", onDate: "2026-12-19", hasActiveAmc: true, isRentalMachine: false })).toBe("AMC");
    expect(coverageFor({ onDate: "2026-12-19", hasActiveAmc: false, isRentalMachine: false })).toBe("CHARGEABLE");
  });
  it("invoices services from quotes; machines only from the sales order at dispatch", () => {
    expect(canConvert("QTN", "TI", "SERVICE")).toBe(true);
    expect(canConvert("QTN", "TI", "MACHINE")).toBe(false);
    expect(conversionsFor("SO", "MACHINE").map((c) => c.to)).toEqual(["TI"]);
    expect(canConvert("TI", "CN", "MACHINE")).toBe(false);
    expect(statusLabel("CN", "APPROVED")).toBe("Posted");
    expect(statusLabel("TI", "APPROVED")).toBe("Posted");
    expect(availableActions("TI", "APPROVED")).toEqual(["markSent", "cancel"]);
  });
});
