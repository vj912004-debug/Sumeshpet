import { describe, expect, it } from "vitest";
import { gstinCheckChar, gstinMatchesState, validateGstin } from "@/lib/gstin";

describe("GSTIN validation", () => {
  it("accepts a known valid GSTIN", () => {
    const r = validateGstin("27AAPFU0939F1ZV");
    expect(r.valid).toBe(true);
    if (r.valid) {
      expect(r.stateName).toBe("Maharashtra");
      expect(r.pan).toBe("AAPFU0939F");
    }
  });
  it("computes check character", () => {
    expect(gstinCheckChar("27AAPFU0939F1Z")).toBe("V");
  });
  it("rejects bad checksum, length, format, state", () => {
    expect(validateGstin("27AAPFU0939F1ZA")).toMatchObject({ valid: false, error: expect.stringMatching(/checksum/) });
    expect(validateGstin("27AAPFU0939F1Z")).toMatchObject({ valid: false, error: expect.stringMatching(/15 characters/) });
    expect(validateGstin("27AAPFU0939F1XV")).toMatchObject({ valid: false, error: expect.stringMatching(/format/) });
    const bogusState = "25AAPFU0939F1Z";
    expect(validateGstin(bogusState + gstinCheckChar(bogusState))).toMatchObject({ valid: false, error: expect.stringMatching(/State code 25/) });
  });
  it("is case/whitespace tolerant", () => {
    expect(validateGstin(" 27aapfu0939f1zv ").valid).toBe(true);
  });
  it("plain-language state mismatch", () => {
    expect(gstinMatchesState("24AAACS1234A1Z5", "27")).toBe("GSTIN state code 24 does not match billing state Maharashtra.");
    expect(gstinMatchesState("27AAPFU0939F1ZV", "27")).toBeNull();
  });
});
