import { describe, expect, it } from "vitest";
import { amountInWords, numberToIndianWords } from "@/lib/amount-words";
import { configure, configuratorChoices, type ConfigItem } from "@/lib/configurator";
import { leadScore } from "@/lib/lead-score";

describe("amount in words (Indian system)", () => {
  it("lakh / crore", () => {
    expect(numberToIndianWords(2214566)).toBe("Twenty Two Lakh Fourteen Thousand Five Hundred Sixty Six");
    expect(numberToIndianWords(125000000)).toBe("Twelve Crore Fifty Lakh");
    expect(numberToIndianWords(100)).toBe("One Hundred");
    expect(numberToIndianWords(0)).toBe("Zero");
  });
  it("with paise", () => {
    expect(amountInWords("1001.50")).toBe("Rupees One Thousand One and Fifty Paise Only");
    expect(amountInWords("2177100")).toBe("Rupees Twenty One Lakh Seventy Seven Thousand One Hundred Only");
  });
});

const item = (p: Partial<ConfigItem> & { id: string }): ConfigItem => ({ code: p.id, name: p.id, type: "FINISHED", capacityLph: null, stages: null, mounting: null, optionGroup: null, isConfigurable: false, salePrice: 0, ...p });
const catalogue: ConfigItem[] = [
  item({ id: "ofp6000ds", capacityLph: 6000, stages: 2, mounting: "TROLLEY", isConfigurable: true, salePrice: 1845000, priceListRate: 1800000 }),
  item({ id: "ofp6000ss", capacityLph: 6000, stages: 1, mounting: "TROLLEY", isConfigurable: true, salePrice: 1450000 }),
  item({ id: "plc", type: "OPTION", optionGroup: "AUTOMATION", salePrice: 285000 }),
  item({ id: "heater", type: "OPTION", optionGroup: "ADDON", salePrice: 95000 }),
];

describe("machine configurator", () => {
  it("lists choices", () => {
    const c = configuratorChoices(catalogue);
    expect(c.capacities).toEqual([6000]);
    expect(c.stages).toEqual([1, 2]);
    expect(c.automation.map((a) => a.id)).toEqual(["plc"]);
  });
  it("picks base + options and uses price-list rate when present", () => {
    const r = configure(catalogue, { capacityLph: 6000, stages: 2, mounting: "TROLLEY", automationId: "plc", addOnIds: ["heater"] });
    if ("error" in r) throw new Error(r.error);
    expect(r.lines.map((l) => [l.itemId, l.rate])).toEqual([["ofp6000ds", "1800000.00"], ["plc", "285000.00"], ["heater", "95000.00"]]);
    expect(r.total).toBe("2180000.00");
  });
  it("explains when no standard model exists", () => {
    const r = configure(catalogue, { capacityLph: 6000, stages: 2, mounting: "VEHICLE", addOnIds: [] });
    expect("error" in r && r.error).toMatch(/No standard model.*Available at this capacity/);
  });
});

describe("lead score", () => {
  it("rewards referrals, value and engagement; stays within 0–100", () => {
    const hot = leadScore({ source: "REFERRAL", estimatedValue: 6_000_000, activities: 5, daysSinceLastActivity: 1, hasCustomer: true });
    const cold = leadScore({ source: "DIAL4TRADE", estimatedValue: 0, activities: 0, daysSinceLastActivity: 40, hasCustomer: false });
    expect(hot).toBe(100);
    expect(cold).toBeGreaterThanOrEqual(0);
    expect(hot).toBeGreaterThan(cold);
  });
});

import { keepsApprovedPrice, priceMetrics } from "@/lib/approvals";

describe("approved price carries down the chain", () => {
  const src = { rate: "500000", discountPct: "9" };
  it("an unchanged converted line does not count towards discount or floor rules", () => {
    const m = priceMetrics([{ rate: "500000", discountPct: "9", floorPrice: "480000", source: src }]);
    expect(m).toEqual({ maxDiscountPct: "0", belowFloorLines: 0, carriedLines: 1 });
  });
  it("a lower discount or higher rate still counts as the approved price", () => {
    expect(keepsApprovedPrice({ rate: "500000", discountPct: "5", source: src })).toBe(true);
    expect(keepsApprovedPrice({ rate: "520000", discountPct: "9", source: src })).toBe(true);
  });
  it("a bigger discount, a lower net rate or a new line is checked again", () => {
    expect(keepsApprovedPrice({ rate: "500000", discountPct: "10", source: src })).toBe(false);
    expect(keepsApprovedPrice({ rate: "450000", discountPct: "5", source: src })).toBe(false);
    const m = priceMetrics([
      { rate: "500000", discountPct: "12", source: src },
      { rate: "1000", discountPct: "8", floorPrice: "950" },
    ]);
    expect(m).toEqual({ maxDiscountPct: "12", belowFloorLines: 1, carriedLines: 0 });
  });
});
