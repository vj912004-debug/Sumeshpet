import { describe, expect, it } from "vitest";
import {
  detectLanguage, asciiDigits, extractCapacity, extractStages, extractMounting, extractQty, extractAutomation, extractAddOns,
  nextWeek, extractDateRange, matchCustomer, parseIntent, parseIndianDate, parseBillText, printableText, parseEnquiryText, billExtractionSchema,
} from "@/lib/ai";
import { resolveModel } from "@/server/ai/drafts";
import type { ConfigItem } from "@/lib/configurator";

const TODAY = "2026-12-20"; // a Sunday

describe("language and numbers", () => {
  it("detects the script", () => {
    expect(detectLanguage("Which machines are free?")).toBe("en");
    expect(detectLanguage("अगले हफ्ते कौन सी मशीन खाली है?")).toBe("hi");
    expect(detectLanguage("આવતા અઠવાડિયે કયું મશીન ખાલી છે?")).toBe("gu");
  });
  it("turns Devanagari and Gujarati digits into ASCII", () => {
    expect(asciiDigits("६०००")).toBe("6000");
    expect(asciiDigits("૪૫૦૦")).toBe("4500");
  });
  it("reads a capacity in many forms", () => {
    expect(extractCapacity("6000 LPH plant")).toBe(6000);
    expect(extractCapacity("6,000 lph")).toBe(6000);
    expect(extractCapacity("6k LPH")).toBe(6000);
    expect(extractCapacity("4.5 k litres per hour")).toBe(4500);
    expect(extractCapacity("६००० एलपीएच")).toBe(6000);
    expect(extractCapacity("૩૦૦૦ લિટર")).toBe(3000);
    expect(extractCapacity("call me on 98250 12345")).toBeNull();
    expect(extractCapacity("90 lph")).toBeNull();
  });
  it("reads stages, mounting, qty, automation and add-ons", () => {
    expect(extractStages("double stage")).toBe(2);
    expect(extractStages("डबल स्टेज")).toBe(2);
    expect(extractStages("સિંગલ સ્ટેજ")).toBe(1);
    expect(extractStages("plant")).toBeNull();
    expect(extractMounting("on a truck")).toBe("VEHICLE");
    expect(extractMounting("skid mounted")).toBe("SKID");
    expect(extractMounting("ट्रॉली")).toBe("TROLLEY");
    expect(extractQty("2 nos of plant")).toBe(2);
    expect(extractQty("a plant")).toBe(1);
    expect(extractQty("99 units")).toBe(1);
    expect(extractAutomation("with PLC and HMI")).toBe("PLC");
    expect(extractAutomation("semi-automatic panel")).toBe("Semi");
    expect(extractAutomation("plant")).toBeNull();
    expect(extractAddOns("online moisture sensor, BDV kit and flameproof motors")).toEqual(["moisture", "BDV", "Flameproof"]);
  });
});

describe("dates", () => {
  it("next week runs Monday to Sunday", () => {
    expect(nextWeek(TODAY)).toEqual({ from: "2026-12-21", to: "2026-12-27" });
    expect(nextWeek("2026-12-21")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
  });
  it("reads date ranges in three languages", () => {
    expect(extractDateRange("free next week", TODAY).from).toBe("2026-12-21");
    expect(extractDateRange("अगले हफ्ते", TODAY).said).toBe("next week");
    expect(extractDateRange("આવતા અઠવાડિયે", TODAY).said).toBe("next week");
    expect(extractDateRange("from 2027-01-10 to 2027-01-05", TODAY)).toMatchObject({ from: "2027-01-05", to: "2027-01-10" });
    expect(extractDateRange("anything", TODAY)).toMatchObject({ from: TODAY, to: "2026-12-27" });
  });
  it("parses Indian day-first dates", () => {
    expect(parseIndianDate("05/12/2026")).toBe("2026-12-05");
    expect(parseIndianDate("5-12-26")).toBe("2026-12-05");
    expect(parseIndianDate("Date: 5 Dec 2026")).toBe("2026-12-05");
    expect(parseIndianDate("2026-12-05")).toBe("2026-12-05");
    expect(parseIndianDate("13/13/2026")).toBeNull();
  });
});

describe("matchCustomer", () => {
  const cs = [
    { id: "1", name: "Demo Gujarat Power Transmission Ltd" },
    { id: "2", name: "Demo Steel Works Ltd" },
    { id: "3", name: "Demo Rajasthan Discom" },
  ];
  it("matches by distinctive words, ignoring Demo/Ltd", () => {
    expect(matchCustomer("quote for steel works", cs)?.id).toBe("2");
    expect(matchCustomer("Gujarat Power ka balance", cs)?.id).toBe("1");
    expect(matchCustomer("nobody here", cs)).toBeNull();
  });
});

describe("parseIntent (offline sandbox)", () => {
  it("routes English questions", () => {
    expect(parseIntent("Which machines are free next week?", TODAY)).toMatchObject({ tool: "find_available_machines", input: { dateFrom: "2026-12-21", dateTo: "2026-12-27" } });
    expect(parseIntent("What is the status of SO/26-27/0095?", TODAY)).toMatchObject({ tool: "get_order_status", input: { docNo: "SO/26-27/0095" } });
    expect(parseIntent("Service history of DEMO-TR-22011", TODAY)).toMatchObject({ tool: "get_service_history", input: { serial: "DEMO-TR-22011" } });
    expect(parseIntent("Which rentals are overdue for return?", TODAY).tool).toBe("list_overdue_rentals");
    expect(parseIntent("Overdue AMC visits", TODAY)).toMatchObject({ tool: "list_service_calls", input: { overdueOnly: true, amcOnly: true } });
    expect(parseIntent("How much does Steel Works owe us?", TODAY).tool).toBe("get_outstanding");
    expect(parseIntent("Give me today's summary", TODAY).tool).toBe("business_snapshot");
    expect(parseIntent("Tell me a joke", TODAY).tool).toBeNull();
  });
  it("drafts a quote with the plant spec", () => {
    const i = parseIntent("Draft a quote for a 6000 LPH double-stage plant for Demo Steel Works, PLC, with moisture sensor", TODAY);
    expect(i).toMatchObject({ tool: "draft_quotation", input: { capacityLph: 6000, stages: 2, automation: "PLC", addOns: ["moisture"], qty: 1 } });
  });
  it("understands Hindi and Gujarati", () => {
    expect(parseIntent("स्टील वर्क्स के लिए ६००० एलपीएच डबल स्टेज प्लांट का कोटेशन बनाओ", TODAY)).toMatchObject({ tool: "draft_quotation", input: { capacityLph: 6000, stages: 2 } });
    expect(parseIntent("अगले हफ्ते कौन सी मशीन खाली है?", TODAY).tool).toBe("find_available_machines");
    expect(parseIntent("ગુજરાત પાવરનું બાકી રકમ કેટલું છે?", TODAY).tool).toBe("get_outstanding");
    expect(parseIntent("કઈ AMC વિઝિટ બાકી છે?", TODAY)).toMatchObject({ tool: "list_service_calls", input: { amcOnly: true } });
  });
  it("does not treat a document number as a draft request", () => {
    expect(parseIntent("status of quotation QTN/26-27/0103", TODAY).tool).toBe("get_order_status");
  });
});

const BILL = `Demo Seals & Gaskets Pvt Ltd
GSTIN: 24AABCD1234E1Z5
Tax Invoice
Invoice No: DSG/2026/0451
Invoice Date: 12/12/2026
1. Nitrile gasket 150 NB 40169330 50 NOS 120.00 18%
2. Filter cartridge 5 micron 84212190 20 NOS 1,450.50 18%
Grand Total 41,309.80`;

describe("bill reading", () => {
  it("parses a text bill into fields and lines", () => {
    const b = parseBillText(BILL);
    expect(billExtractionSchema.parse(b)).toBeTruthy();
    expect(b).toMatchObject({ vendorName: "Demo Seals & Gaskets Pvt Ltd", vendorGstin: "24AABCD1234E1Z5", invoiceNo: "DSG/2026/0451", invoiceDate: "2026-12-12", grandTotal: 41309.8 });
    expect(b.lines).toEqual([
      { description: "Nitrile gasket 150 NB", hsnSac: "40169330", qty: 50, uom: "NOS", rate: 120, taxRatePct: 18 },
      { description: "Filter cartridge 5 micron", hsnSac: "84212190", qty: 20, uom: "NOS", rate: 1450.5, taxRatePct: 18 },
    ]);
    expect(b.warnings).toEqual([]);
  });
  it("warns about what it could not read", () => {
    const b = parseBillText("some scanned noise");
    expect(b.lines).toEqual([]);
    expect(b.warnings.length).toBe(4);
  });
  it("pulls the text layer out of an uncompressed PDF", () => {
    const pdf = "%PDF-1.4\n1 0 obj<<>>stream\nBT /F1 10 Tf 50 800 Td (Invoice No: A\\(1\\)) Tj ET\nBT 50 780 Td [(Grand ) (Total 100)] TJ ET\nendstream";
    expect(printableText(new TextEncoder().encode(pdf))).toBe("Invoice No: A(1)\nGrand Total 100");
  });
});

describe("enquiry reading", () => {
  it("extracts the plant and lists open questions", () => {
    const e = parseEnquiryText("Dear Sir,\nPlease quote a 6000 LPH plant, trolley mounted, with BDV kit, by 3 weeks.\nRegards,\nR. Demo\nDemo Steel Works Ltd", "Sumesh Petroleum");
    expect(e).toMatchObject({ capacityLph: 6000, stages: 2, mounting: "TROLLEY", addOns: ["BDV"], contactName: "R. Demo", customerName: "Demo Steel Works Ltd", deliveryNeededBy: "3 weeks" });
    expect(e.openQuestions).toEqual(["Single or double stage is not stated; double stage assumed for transformer oil."]);
    expect(e.coverNote).toContain("Dear R. Demo");
  });
});

describe("resolveModel", () => {
  const base = (code: string, cap: number, stages: number, mounting: string) => ({ id: code, code, name: code, isConfigurable: true, capacityLph: cap, stages, mounting }) as unknown as ConfigItem;
  const items = [base("A", 6000, 2, "TROLLEY"), base("B", 6000, 2, "SKID"), base("C", 6000, 1, "TROLLEY"), base("D", 3000, 2, "TROLLEY")];
  it("picks the exact model", () => {
    expect(resolveModel(items, { capacityLph: 6000, stages: 2, mounting: "SKID" })).toMatchObject({ stages: 2, mounting: "SKID", notes: [] });
  });
  it("falls back on stages and mounting with a note", () => {
    const r = resolveModel(items, { capacityLph: 3000, stages: 1, mounting: "VEHICLE" });
    expect(r).toMatchObject({ stages: 2, mounting: "TROLLEY" });
    expect((r as { notes: string[] }).notes).toHaveLength(2);
  });
  it("explains an unknown or missing capacity", () => {
    expect(resolveModel(items, { capacityLph: 5000, stages: 2, mounting: null })).toMatchObject({ error: expect.stringContaining("6,000 LPH") });
    expect(resolveModel(items, { capacityLph: null, stages: null, mounting: null })).toMatchObject({ error: expect.stringContaining("Which capacity") });
  });
});
