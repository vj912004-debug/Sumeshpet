import { describe, expect, it } from "vitest";
import { availableActions, canDo, nextStatus, statusLabel } from "@/lib/doc-status";
import { canConvert, lineBalances, statusAfterConversion, validateConversion } from "@/lib/conversions";
import { evaluateRules, type Rule } from "@/lib/approvals";

describe("status machine", () => {
  it("submit goes to approval only when a rule triggers", () => {
    expect(nextStatus("QTN", "DRAFT", "submit", false)).toBe("APPROVED");
    expect(nextStatus("QTN", "DRAFT", "submit", true)).toBe("PENDING_APPROVAL");
  });
  it("rejecting sends the document back to draft", () => {
    expect(nextStatus("QTN", "PENDING_APPROVAL", "reject")).toBe("DRAFT");
  });
  it("blocks illegal moves with a plain message", () => {
    expect(() => nextStatus("QTN", "CONVERTED", "cancel")).toThrow(/Cannot cancel a QTN that is converted/);
    expect(canDo("CPO", "APPROVED", "markLost")).toBe(false);
  });
  it("lists actions per status", () => {
    expect(availableActions("QTN", "APPROVED")).toEqual(["markSent", "markLost", "cancel", "close", "revise"]);
    expect(statusLabel("SO", "APPROVED")).toBe("Confirmed");
  });
});

describe("conversion balances (rule 2: never convert twice)", () => {
  const src = [{ id: "a", qty: "3" }, { id: "b", qty: "1" }];
  it("partial conversion leaves the rest open", () => {
    const bal = lineBalances(src, [{ sourceLineId: "a", qty: "2", docStatus: "DRAFT" }]);
    expect(bal[0]).toMatchObject({ converted: "2.000", remaining: "1.000" });
    expect(statusAfterConversion(bal)).toBe("PARTIALLY_CONVERTED");
  });
  it("cancelled children release quantity", () => {
    const bal = lineBalances(src, [{ sourceLineId: "a", qty: "3", docStatus: "CANCELLED" }]);
    expect(bal[0]!.remaining).toBe("3.000");
  });
  it("rejects converting more than remaining", () => {
    const bal = lineBalances(src, [{ sourceLineId: "a", qty: "2", docStatus: "APPROVED" }]);
    expect(validateConversion(bal, [{ lineId: "a", qty: "2" }])).toMatch(/Only 1 remaining/);
    expect(validateConversion(bal, [{ lineId: "a", qty: "1" }])).toBeNull();
    expect(validateConversion(bal, [])).toMatch(/at least one line/);
  });
  it("fully converted → CONVERTED", () => {
    const bal = lineBalances(src, [{ sourceLineId: "a", qty: "3", docStatus: "DRAFT" }, { sourceLineId: "b", qty: "1", docStatus: "SENT" }]);
    expect(statusAfterConversion(bal)).toBe("CONVERTED");
  });
  it("conversion map", () => {
    expect(canConvert("QTN", "PI")).toBe(true);
    expect(canConvert("PI", "QTN")).toBe(false);
    expect(canConvert("SO", "PI")).toBe(false);
  });
});

describe("approval rules", () => {
  const rules: Rule[] = [
    { id: "r1", name: "Discount", docType: "QTN", metric: "DISCOUNT_PCT", threshold: "7.5", approverRoleKey: "owner", isActive: true },
    { id: "r2", name: "Big order", docType: "QTN", metric: "GRAND_TOTAL", threshold: "5000000", approverRoleKey: "owner", isActive: true },
    { id: "r3", name: "Credit", docType: "SO", metric: "CREDIT_LIMIT", threshold: "0", approverRoleKey: "owner", isActive: true },
    { id: "r4", name: "Off", docType: "QTN", metric: "DISCOUNT_PCT", threshold: "0", approverRoleKey: "owner", isActive: false },
  ];
  it("triggers discount and value rules", () => {
    const t = evaluateRules(rules, { docType: "QTN", maxDiscountPct: "9.5", grandTotal: "6000000" });
    expect(t.map((x) => x.ruleId)).toEqual(["r1", "r2"]);
    expect(t[0]!.reason).toBe("Discount 9.5% exceeds the 7.5% limit.");
  });
  it("credit limit (rule 5)", () => {
    const t = evaluateRules(rules, { docType: "SO", maxDiscountPct: 0, grandTotal: 0, creditExposure: "1840000", creditLimit: "1600000" });
    expect(t[0]!.reason).toMatch(/exceeds the limit of ₹16,00,000 by ₹2,40,000/);
    expect(evaluateRules(rules, { docType: "SO", maxDiscountPct: 0, grandTotal: 0, creditExposure: "100", creditLimit: "0" })).toEqual([]);
  });
  it("nothing triggers within limits", () => {
    expect(evaluateRules(rules, { docType: "QTN", maxDiscountPct: "5", grandTotal: "100" })).toEqual([]);
  });
});
