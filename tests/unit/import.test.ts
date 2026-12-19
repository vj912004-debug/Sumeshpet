import { describe, expect, it } from "vitest";
import { cleanMoney, customerTypeFrom, itemTypeFrom, mountingFrom, stateCodeFrom } from "@/lib/import-parse";
import { autoMap } from "@/lib/import-specs";

describe("import parsing", () => {
  it("cleans rupee amounts written the Indian way", () => {
    expect(cleanMoney("₹ 1,23,456.50")).toBe("123456.50");
    expect(cleanMoney("Rs. 4,50,000")).toBe("450000");
    expect(cleanMoney("")).toBe("0");
  });
  it("reads states by GST code or name", () => {
    expect(stateCodeFrom("24")).toBe("24");
    expect(stateCodeFrom("7")).toBe("07");
    expect(stateCodeFrom("maharashtra")).toBe("27");
    expect(stateCodeFrom("Atlantis")).toBe("");
  });
  it("maps loose labels to enum values with safe defaults", () => {
    expect(customerTypeFrom("Utility")).toBe("UTILITY");
    expect(customerTypeFrom("")).toBe("INDUSTRIAL");
    expect(itemTypeFrom("nonsense")).toBe("SPARE");
    expect(mountingFrom("Trolley mounted")).toBe("TROLLEY");
    expect(mountingFrom("")).toBe("");
  });
  it("auto-maps STERP / Tally style headers", () => {
    const m = autoMap("customers", ["Party Name", "GST No", "Address 1", "Town", "PIN", "Mobile No"]);
    expect(m).toMatchObject({ name: "Party Name", gstin: "GST No", line1: "Address 1", city: "Town", pincode: "PIN", phone: "Mobile No" });
  });
});
