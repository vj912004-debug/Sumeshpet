import { describe, expect, it } from "vitest";
import { can, isFieldHidden, ROLE_TEMPLATES, stripHiddenFields, type PermissionSet } from "@/lib/permissions";
import { computeDiff } from "@/lib/audit-diff";

const fromTemplate = (key: string): PermissionSet => {
  const t = ROLE_TEMPLATES.find((r) => r.key === key)!;
  return { roleKey: t.key, grants: new Set(t.grants), hidden: new Set(t.hidden) };
};

describe("permissions", () => {
  it("owner can do everything", () => {
    const owner = fromTemplate("owner");
    expect(can(owner, "money.invoice", "cancel")).toBe(true);
    expect(isFieldHidden(owner, "Item", "standardCost")).toBe(false);
  });
  it("sales can create quotes but not approve or touch money", () => {
    const sales = fromTemplate("sales");
    expect(can(sales, "sell.quotation", "create")).toBe(true);
    expect(can(sales, "sell.quotation", "approve")).toBe(false);
    expect(can(sales, "money.invoice", "view")).toBe(false);
    expect(can(sales, "home", "view")).toBe(true);
  });
  it("strips hidden cost fields from API payloads", () => {
    const sales = fromTemplate("sales");
    const items = [{ code: "OFP-6000", standardCost: "100", salePrice: "150" }];
    expect(stripHiddenFields(sales, "Item", items)).toEqual([{ code: "OFP-6000", salePrice: "150" }]);
    expect(stripHiddenFields(fromTemplate("owner"), "Item", items)).toEqual(items);
  });
  it("null permission set denies", () => {
    expect(can(null, "home")).toBe(false);
  });
});

describe("audit diff", () => {
  it("reports changed fields only, ignoring timestamps", () => {
    const d = computeDiff(
      { name: "A", city: "Vadodara", updatedAt: new Date(1) },
      { name: "B", city: "Vadodara", updatedAt: new Date(2) },
    );
    expect(d).toEqual({ name: ["A", "B"] });
  });
  it("handles create (null before)", () => {
    expect(computeDiff(null, { name: "X" })).toEqual({ name: [null, "X"] });
  });
});
