/**
 * Demo seed — Phase 1 (masters + sell).
 * Everything goes through the same services as the screens, so the demo data
 * obeys the real rules (GSTIN checksum, numbering, approvals, conversions).
 * All names are clearly fake ("Demo …"); GSTINs are checksum-valid but invented.
 */
import type { PrismaClient } from "@prisma/client";
import { gstinCheckChar } from "../lib/gstin";
import { saveCustomer, saveItem, saveVendor } from "../server/services/masters";
import { saveLead, addLeadActivity, setLeadStage } from "../server/services/leads";
import { convertDoc, decideApproval, docAction, reviseDoc, saveSalesDoc, submitDoc } from "../server/services/sales-docs";
import type { ServiceCtx } from "../server/services/types";
import type { DocLineInput, SalesDocInput } from "../lib/schemas/sell";

const gstin = (state: string, pan: string) => `${state}${pan}1Z` + gstinCheckChar(`${state}${pan}1Z`);
const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

type Ctx = { company: { id: string }; fyId: string; branchId: string; users: Record<string, { id: string; name: string }> };

export async function seedSell(prisma: PrismaClient, c: Ctx) {
  const companyId = c.company.id;
  const ownerCtx: ServiceCtx = { companyId, user: c.users.owner!, branchId: c.branchId, fyId: c.fyId };
  const salesCtx: ServiceCtx = { companyId, user: c.users.sales!, branchId: c.branchId, fyId: c.fyId };
  const mk = <T,>(data: T) => ({ ...data, companyId, createdById: c.users.owner!.id });

  // ── Simple masters ───────────────────────────────────────────
  const uoms = ["NOS:Numbers:0", "SET:Set:0", "LOT:Lot:0", "KG:Kilogram:3", "LTR:Litre:3", "KL:Kilolitre:3", "MTR:Metre:2", "HRS:Hours:2", "DAY:Day:0", "MONTH:Month:0"];
  const uom: Record<string, string> = {};
  for (const u of uoms) { const [code, name, dec] = u.split(":"); uom[code!] = (await prisma.uom.create({ data: mk({ code: code!, name: name!, decimals: Number(dec) }) })).id; }
  const tax: Record<string, string> = {};
  for (const r of ["0", "5", "12", "18", "28"]) tax[r] = (await prisma.taxRate.create({ data: mk({ name: `GST ${r}%`, ratePct: r }) })).id;
  await prisma.location.createMany({ data: [
    mk({ code: "STORE", name: "Main store, Makarpura", kind: "STORE" }), mk({ code: "FG", name: "Finished goods bay", kind: "FG" }),
    mk({ code: "WIP", name: "Assembly shop floor", kind: "WIP" }), mk({ code: "RENT", name: "Rental yard", kind: "RENTAL_YARD" }), mk({ code: "KIT-01", name: "Site kit — service van 1", kind: "SITE_KIT" }),
  ] });
  const plStd = await prisma.priceList.create({ data: mk({ name: "Standard", isDefault: true }) });
  const plPsu = await prisma.priceList.create({ data: mk({ name: "Utilities & PSU" }) });
  await prisma.termsTemplate.createMany({ data: [
    mk({ name: "Standard machine payment", kind: "PAYMENT", isDefault: true, body: "30% advance with purchase order, 60% against proforma before dispatch, 10% within 30 days of commissioning." }),
    mk({ name: "PSU / utility payment", kind: "PAYMENT", body: "100% within 30 days of receipt and acceptance of material at site, against invoice and test certificate." }),
    mk({ name: "Service payment", kind: "PAYMENT", body: "100% within 15 days of job completion against service report." }),
    mk({ name: "Ex-works 6–8 weeks", kind: "DELIVERY", isDefault: true, body: "6 to 8 weeks from receipt of techno-commercially clear PO and advance. Ex-works Makarpura, Vadodara. Packing included; freight and transit insurance extra at actuals." }),
    mk({ name: "Door delivery", kind: "DELIVERY", body: "Door delivery to site included. Unloading and positioning by customer." }),
    mk({ name: "12/18 months", kind: "WARRANTY", isDefault: true, body: "12 months from commissioning or 18 months from dispatch, whichever is earlier, against manufacturing defects. Consumables (filters, oil, gaskets) excluded." }),
    mk({ name: "General conditions", kind: "GENERAL", isDefault: true, body: "Prices are firm for the validity of this offer. GST extra as applicable at the time of dispatch. Commissioning by our engineer; boarding and lodging by customer. Subject to Vadodara jurisdiction." }),
    mk({ name: "Monthly rental", kind: "RENTAL", body: "Minimum rental period one month. Rent billed monthly in advance. Transportation both ways and operator charges extra." }),
  ] });
  await prisma.approvalRule.createMany({ data: [
    mk({ name: "Quote discount above 7.5%", docType: "QTN", metric: "DISCOUNT_PCT", threshold: "7.5", approverRoleKey: "owner" }),
    mk({ name: "Quote below floor price", docType: "QTN", metric: "BELOW_FLOOR", threshold: "0", approverRoleKey: "owner" }),
    mk({ name: "Proforma discount above 7.5%", docType: "PI", metric: "DISCOUNT_PCT", threshold: "7.5", approverRoleKey: "owner" }),
    mk({ name: "Sales order over credit limit", docType: "SO", metric: "CREDIT_LIMIT", threshold: "0", approverRoleKey: "owner" }),
    mk({ name: "Sales order above ₹75 lakh", docType: "SO", metric: "GRAND_TOTAL", threshold: "7500000", approverRoleKey: "owner" }),
  ] });

  // ── Items: filtration plant catalogue ────────────────────────
  const item: Record<string, string> = {};
  const save = async (code: string, i: Omit<Parameters<typeof saveItem>[1], "code" | "taxRateId" | "uomId"> & { gst?: string; unit?: string; psu?: string }) => {
    const { gst = "18", unit = "NOS", psu, ...rest } = i;
    const r = await saveItem(ownerCtx, { code, taxRateId: tax[gst]!, uomId: uom[unit]!, prices: psu ? { [plPsu.id]: psu } : {}, ...rest });
    item[code] = r.id;
  };
  const MOUNT = { TROLLEY: "Trolley", SKID: "Skid", VEHICLE: "Vehicle mounted" } as const;
  const models: [number, 1 | 2, keyof typeof MOUNT][] = [
    [600, 1, "TROLLEY"], [1000, 1, "TROLLEY"], [2000, 1, "TROLLEY"], [2000, 2, "TROLLEY"], [3000, 2, "TROLLEY"], [4000, 1, "SKID"],
    [4000, 2, "TROLLEY"], [4000, 2, "SKID"], [6000, 2, "SKID"], [6000, 2, "VEHICLE"], [8000, 2, "SKID"], [12000, 2, "SKID"], [12000, 2, "VEHICLE"],
  ];
  for (const [cap, st, m] of models) {
    const base = 250000 + cap * 115;
    const price = Math.round((base * (st === 2 ? 1.45 : 1) * (m === "SKID" ? 1.05 : 1) + (m === "VEHICLE" ? 650000 : 0)) / 1000) * 1000;
    await save(`OFP-${cap}-${st === 2 ? "D" : "S"}-${m[0]}`, {
      name: `Transformer oil filtration plant ${cap.toLocaleString("en-IN")} LPH, ${st === 2 ? "double" : "single"} stage, ${MOUNT[m].toLowerCase()}`,
      description: `High-vacuum ${st === 2 ? "two-stage" : "single-stage"} plant for degassing, dehydration and filtration of transformer oil. Capacity ${cap} LPH, vacuum ${st === 2 ? "below 1 torr" : "below 5 torr"}, heater with thermostat, 1 micron final filtration. ${MOUNT[m]} construction.`,
      type: "FINISHED", hsnSac: "84212900", salePrice: String(price), floorPrice: String(Math.round(price * 0.9)), standardCost: String(Math.round(price * 0.66)),
      capacityLph: cap, stages: st, mounting: m, isConfigurable: true, psu: String(Math.round(price * 0.96)),
    });
  }
  const options: [string, string, "AUTOMATION" | "ADDON", number][] = [
    ["OPT-AUTO-SEMI", "Semi-automatic control panel (relay logic)", "AUTOMATION", 85000],
    ["OPT-AUTO-PLC", "PLC automation with 7\" HMI and data logging", "AUTOMATION", 245000],
    ["OPT-MOIST", "Online moisture (ppm) sensor with display", "ADDON", 165000],
    ["OPT-BDV", "Online BDV tester, 0–100 kV", "ADDON", 210000],
    ["OPT-PART", "Inline particle counter (NAS 1638)", "ADDON", 295000],
    ["OPT-FLP", "Flameproof motors and panel", "ADDON", 120000],
    ["OPT-HOSE", "Oil transfer hose set, 2 × 15 m with couplings", "ADDON", 38000],
    ["OPT-DRY", "Transformer drying (vacuum) attachment", "ADDON", 140000],
  ];
  for (const [code, name, group, price] of options) await save(code, { name, type: "OPTION", hsnSac: "84219900", optionGroup: group, salePrice: String(price), floorPrice: String(Math.round(price * 0.9)), standardCost: String(Math.round(price * 0.6)) });
  const misc: [string, string, string, string, string, number, string][] = [
    ["SP-FLT-01", "Filter cartridge, 1 micron, 10\"", "SPARE", "84219900", "NOS", 1850, "18"],
    ["SP-FLT-05", "Filter cartridge, 5 micron, 20\"", "SPARE", "84219900", "NOS", 2350, "18"],
    ["SP-HTR-12", "Heater element 12 kW", "SPARE", "85168000", "NOS", 14500, "18"],
    ["SP-VAC-OIL", "Vacuum pump oil, 20 L", "CONSUMABLE", "27101980", "NOS", 6200, "18"],
    ["SP-SEAL-KIT", "Gasket and seal kit (standard plant)", "SPARE", "40169390", "SET", 8800, "18"],
    ["SP-GAUGE-VAC", "Vacuum gauge, Pirani type", "SPARE", "90262000", "NOS", 18500, "18"],
    ["CON-FULLER", "Fuller's earth, activated, 25 kg bag", "CONSUMABLE", "25081010", "NOS", 2900, "5"],
    ["BO-PUMP-ROOTS", "Roots vacuum booster pump", "BOUGHT_OUT", "84141090", "NOS", 210000, "18"],
  ];
  for (const [code, name, type, hsn, unit, price, gst] of misc) await save(code, { name, type: type as "SPARE", hsnSac: hsn, unit, gst, salePrice: String(price), floorPrice: "0", standardCost: String(Math.round(price * 0.62)) });
  await save("SRV-FILT-KL", { name: "Transformer oil filtration service at site", description: "Filtration of insulating oil at site with our plant and operator, till BDV of at least 60 kV and moisture below 10 ppm.", type: "SERVICE", hsnSac: "998719", unit: "KL", salePrice: "3800", floorPrice: "3200", standardCost: "2100" });
  await save("SRV-COMM-DAY", { name: "Commissioning and training (per engineer-day)", type: "SERVICE", hsnSac: "998719", unit: "DAY", salePrice: "9500", floorPrice: "0", standardCost: "4200" });
  await save("SRV-OIL-TEST", { name: "Oil testing — BDV, PPM, tan delta, IFT", type: "SERVICE", hsnSac: "998346", unit: "NOS", salePrice: "4500", floorPrice: "0", standardCost: "1800" });
  await save("RNT-OFP-4000", { name: "Filtration plant 4,000 LPH on rent (per month)", description: "Double stage trolley mounted plant on monthly rent; operator optional.", type: "RENTAL", hsnSac: "997319", unit: "MONTH", salePrice: "185000", floorPrice: "160000", standardCost: "0" });
  await save("RNT-OFP-6000", { name: "Filtration plant 6,000 LPH on rent (per month)", type: "RENTAL", hsnSac: "997319", unit: "MONTH", salePrice: "245000", floorPrice: "210000", standardCost: "0" });

  // ── Customers ────────────────────────────────────────────────
  const cust: Record<string, string> = {};
  const addCustomer = async (key: string, input: Parameters<typeof saveCustomer>[1]) => { cust[key] = (await saveCustomer(ownerCtx, { confirmDuplicate: true, ...input })).id; };
  await addCustomer("gptl", {
    name: "Demo Gujarat Power Transmission Ltd", type: "UTILITY", pan: "AABCD1001F", phone: "0265 0000101", email: "purchase@gptl.example", paymentTermsDays: 30, creditLimit: "15000000", openingBalance: "1240000", priceListId: plPsu.id, salespersonId: c.users.sales!.id,
    addresses: [
      { label: "Corporate office", kind: "BILLING", gstin: gstin("24", "AABCD1001F"), line1: "Demo Vidyut Bhavan, Race Course", city: "Vadodara", state: "Gujarat", stateCode: "24", pincode: "390007", isDefaultBilling: true, isDefaultShipping: false },
      { label: "220 kV substation, Jambuva", kind: "SITE", gstin: "", line1: "Jambuva GIDC Road", city: "Vadodara", state: "Gujarat", stateCode: "24", pincode: "390010", isDefaultBilling: false, isDefaultShipping: true },
    ],
    contacts: [{ name: "Demo Purchase Head", designation: "Superintending Engineer (Purchase)", phone: "9800000101", email: "se.purchase@gptl.example", isPrimary: true }, { name: "Demo Site Engineer", designation: "Dy. Engineer", phone: "9800000102", isPrimary: false }],
  });
  await addCustomer("mhtr", {
    name: "Demo Maharashtra Transformers Pvt Ltd", type: "OEM", pan: "AACCD2002G", phone: "020 0000202", email: "buy@mhtr.example", paymentTermsDays: 45, creditLimit: "8000000", openingBalance: "0", salespersonId: c.users.sales!.id,
    addresses: [
      { label: "Works, Chakan", kind: "BOTH", gstin: gstin("27", "AACCD2002G"), line1: "Plot D-14, Chakan MIDC Phase II", city: "Pune", state: "Maharashtra", stateCode: "27", pincode: "410501", isDefaultBilling: true, isDefaultShipping: true },
      { label: "Unit 2, Halol", kind: "BOTH", gstin: gstin("24", "AACCD2002G"), line1: "GIDC Halol, Plot 77", city: "Halol", state: "Gujarat", stateCode: "24", pincode: "389350", isDefaultBilling: false, isDefaultShipping: false },
    ],
    contacts: [{ name: "Demo Plant Manager", designation: "Plant Manager", phone: "9800000201", email: "pm@mhtr.example", isPrimary: true }],
  });
  await addCustomer("epc", {
    name: "Demo Rajasthan EPC Contractors Ltd", type: "EPC", pan: "AADCD3003H", phone: "0141 0000303", paymentTermsDays: 60, creditLimit: "1500000", openingBalance: "980000", salespersonId: c.users.sales!.id,
    addresses: [{ label: "Head office", kind: "BOTH", gstin: gstin("08", "AADCD3003H"), line1: "Demo Tower, Tonk Road", city: "Jaipur", state: "Rajasthan", stateCode: "08", pincode: "302018", isDefaultBilling: true, isDefaultShipping: true }],
    contacts: [{ name: "Demo Projects Manager", phone: "9800000301", email: "projects@epc.example", isPrimary: true }],
  });
  await addCustomer("steel", {
    name: "Demo Steel Works Ltd", type: "INDUSTRIAL", pan: "AAECD4004J", paymentTermsDays: 30, creditLimit: "5000000", openingBalance: "0",
    addresses: [{ label: "Plant", kind: "BOTH", gstin: gstin("24", "AAECD4004J"), line1: "Demo Steel Complex, Hazira", city: "Surat", state: "Gujarat", stateCode: "24", pincode: "394270", isDefaultBilling: true, isDefaultShipping: true }],
    contacts: [{ name: "Demo Electrical Head", designation: "GM Electrical", phone: "9800000401", isPrimary: true }],
  });
  await addCustomer("mpdisc", {
    name: "Demo Madhya Pradesh Discom", type: "UTILITY", pan: "AAFCD5005K", paymentTermsDays: 45, creditLimit: "0", openingBalance: "0", priceListId: plPsu.id,
    addresses: [{ label: "Stores division", kind: "BOTH", gstin: gstin("23", "AAFCD5005K"), line1: "Demo Shakti Bhawan, Rampur", city: "Jabalpur", state: "Madhya Pradesh", stateCode: "23", pincode: "482008", isDefaultBilling: true, isDefaultShipping: true }],
    contacts: [{ name: "Demo Executive Engineer", phone: "9800000501", isPrimary: true }],
  });
  await addCustomer("kaoem", {
    name: "Demo Karnataka Electricals", type: "OEM", pan: "AAGCD6006L", paymentTermsDays: 30, creditLimit: "4000000", openingBalance: "0",
    addresses: [{ label: "Factory", kind: "BOTH", gstin: gstin("29", "AAGCD6006L"), line1: "Peenya Industrial Area, 3rd Phase", city: "Bengaluru", state: "Karnataka", stateCode: "29", pincode: "560058", isDefaultBilling: true, isDefaultShipping: true }],
    contacts: [{ name: "Demo Maintenance Lead", phone: "9800000601", isPrimary: true }],
  });
  await addCustomer("dealer", {
    name: "Demo Electro Traders", type: "DEALER", paymentTermsDays: 15, creditLimit: "500000", openingBalance: "0",
    addresses: [{ label: "Shop", kind: "BOTH", gstin: "", line1: "Demo Market, Station Road", city: "Anand", state: "Gujarat", stateCode: "24", pincode: "388001", isDefaultBilling: true, isDefaultShipping: true }],
    contacts: [],
  });

  // ── Vendors ──────────────────────────────────────────────────
  for (const v of [
    { name: "Demo Vacuum Pumps Pvt Ltd", pan: "AAHCD7007M", state: "24", city: "Ahmedabad", items: "Rotary vane pumps, roots boosters", rating: 5, tds: "194Q" },
    { name: "Demo Heaters & Controls", pan: "AAJCD8008N", state: "24", city: "Vadodara", items: "Heater elements, thermostats, control panels", rating: 4, tds: "" },
    { name: "Demo Filter Media Co", pan: "AAKCD9009P", state: "27", city: "Thane", items: "Filter cartridges and housings", rating: 4, tds: "" },
    { name: "Demo Fabricators", pan: "AALCD1010Q", state: "24", city: "Vadodara", items: "Skid and trolley fabrication, painting", rating: 3, tds: "194C" },
    { name: "Demo Instruments Ltd", pan: "AAMCD1111R", state: "29", city: "Bengaluru", items: "Moisture sensors, BDV testers, gauges", rating: 5, tds: "" },
  ]) {
    await saveVendor(ownerCtx, { name: v.name, gstin: gstin(v.state, v.pan), pan: v.pan, line1: "Demo Industrial Estate", city: v.city, stateCode: v.state, pincode: v.state === "24" ? "390010" : v.state === "27" ? "400604" : "560058", phone: "9800009999", email: "", tdsSection: v.tds, paymentTermsDays: 45, rating: v.rating, itemsSupplied: v.items, confirmDuplicate: true });
  }

  // ── Leads ────────────────────────────────────────────────────
  const lead: Record<string, string> = {};
  const L = async (key: string, i: Partial<Parameters<typeof saveLead>[1]> & { companyName: string; requirement: string }) => {
    lead[key] = (await saveLead(salesCtx, { docDate: daysAgo(10), source: "INDIAMART", kind: "MACHINE", estimatedValue: "0", ownerId: c.users.sales!.id, ...i })).id;
  };
  await L("gptl", { companyName: "Demo Gujarat Power Transmission Ltd", customerId: cust.gptl, contactName: "Demo Purchase Head", phone: "9800000101", city: "Vadodara", stateCode: "24", requirement: "6000 LPH double stage skid plant with PLC and online moisture sensor for 220 kV substations.", estimatedValue: "2800000", source: "REFERRAL", docDate: daysAgo(48) });
  await L("mhtr", { companyName: "Demo Maharashtra Transformers Pvt Ltd", customerId: cust.mhtr, contactName: "Demo Plant Manager", phone: "9800000201", city: "Pune", stateCode: "27", requirement: "Two 4000 LPH double stage trolley plants for factory testing bay.", estimatedValue: "3600000", docDate: daysAgo(30) });
  await L("epc", { companyName: "Demo Rajasthan EPC Contractors Ltd", customerId: cust.epc, city: "Jaipur", stateCode: "08", requirement: "12000 LPH vehicle mounted plant for solar park substations.", estimatedValue: "5200000", source: "TRADEINDIA", docDate: daysAgo(25) });
  await L("new1", { companyName: "Demo Cement Industries", contactName: "Demo Electrical Engineer", phone: "9800000701", email: "ee@cement.example", city: "Rajkot", stateCode: "24", requirement: "Filtration service for 3 × 10 MVA transformers, about 18 kL oil.", kind: "SERVICE", estimatedValue: "75000", source: "PHONE", docDate: daysAgo(2) });
  await L("new2", { companyName: "Demo Solar Parks Pvt Ltd", contactName: "Demo O&M Manager", phone: "9800000702", city: "Bikaner", stateCode: "08", requirement: "Need 6000 LPH plant on rent for 2 months from next month.", kind: "RENTAL", estimatedValue: "490000", source: "INDIAMART", docDate: daysAgo(1) });
  await L("new3", { companyName: "Demo Chemicals Ltd", contactName: "Demo Utility Head", city: "Bharuch", stateCode: "24", requirement: "Enquiry for 2000 LPH single stage trolley plant, budgetary offer.", estimatedValue: "520000", source: "WEBSITE", docDate: daysAgo(6) });
  await L("lost1", { companyName: "Demo Cables Ltd", city: "Daman", stateCode: "26", requirement: "1000 LPH plant, price sensitive.", estimatedValue: "380000", source: "DIAL4TRADE", docDate: daysAgo(40) });
  await L("qual", { companyName: "Demo Railway Workshop", contactName: "Demo SSE", city: "Bhopal", stateCode: "23", requirement: "8000 LPH skid plant for loco transformer overhauls; tender expected next month.", estimatedValue: "2400000", source: "EMAIL", docDate: daysAgo(12) });
  const soon = (h: number) => new Date(Date.now() + h * 3600000).toISOString();
  await addLeadActivity(salesCtx, lead.new1!, { kind: "CALL", note: "Called; site is Rajkot plant. Wants rate per kL and mobilisation charges.", nextFollowUpAt: soon(3) });
  await addLeadActivity(salesCtx, lead.new3!, { kind: "EMAIL", note: "Sent catalogue and budgetary price range.", nextFollowUpAt: soon(-26) });
  await addLeadActivity(salesCtx, lead.qual!, { kind: "MEETING", note: "Met SSE at workshop. Technical specs shared; tender in 4–5 weeks.", nextFollowUpAt: soon(72) });
  await setLeadStage(salesCtx, lead.qual!, "QUALIFIED");
  await addLeadActivity(salesCtx, lead.lost1!, { kind: "CALL", note: "Customer finalised with a local fabricator at a much lower price." });
  await setLeadStage(salesCtx, lead.lost1!, "LOST", "Price too high — local fabricator 25% lower");

  // ── Documents via services ──────────────────────────────────
  const tx = prisma as unknown as Parameters<typeof saveSalesDoc>[2];
  const addrOf = async (customerId: string) => {
    const a = await prisma.customerAddress.findMany({ where: { customerId, isActive: true } });
    const contact = await prisma.customerContact.findFirst({ where: { customerId, isPrimary: true } });
    return { billing: a.find((x) => x.isDefaultBilling)!.id, shipping: (a.find((x) => x.isDefaultShipping) ?? a[0]!).id, contact: contact?.id ?? null };
  };
  const itemLine = async (code: string, qty: string, discountPct = "0", rate?: string): Promise<DocLineInput> => {
    const it = await prisma.item.findUniqueOrThrow({ where: { id: item[code]! }, include: { uom: true, taxRate: true, prices: true } });
    return { itemId: it.id, description: it.description ? `${it.name}\n${it.description}` : it.name, hsnSac: it.hsnSac, uomCode: it.uom.code, qty, rate: rate ?? it.salePrice.toString(), discountPct, taxRatePct: it.taxRate.ratePct.toString() };
  };
  const terms = { paymentTerms: "30% advance with purchase order, 60% against proforma before dispatch, 10% within 30 days of commissioning.", deliveryTerms: "6 to 8 weeks from receipt of techno-commercially clear PO and advance. Ex-works Makarpura, Vadodara.", warrantyTerms: "12 months from commissioning or 18 months from dispatch, whichever is earlier.", otherTerms: "GST extra as applicable. Subject to Vadodara jurisdiction." };
  const quote = async (customer: string, date: string, lines: DocLineInput[], extra: Partial<SalesDocInput> = {}, leadId?: string, ctx = salesCtx) => {
    const a = await addrOf(cust[customer]!);
    return saveSalesDoc(ctx, { docType: "QTN", kind: "MACHINE", docDate: date, customerId: cust[customer]!, billingAddressId: a.billing, shippingAddressId: a.shipping, contactId: a.contact, reverseCharge: false, ...terms, lines, ...extra, leadId }, tx);
  };
  const decideAll = async (docId: string, approve = true, comment?: string) => {
    for (const r of await prisma.approvalRequest.findMany({ where: { docId, status: "PENDING" } })) await decideApproval({ ...ownerCtx, roleKey: "owner" }, r.id, approve, comment);
  };

  // 1) Full chain: lead → QTN → CPO → PI → SO (Gujarat, intra-state, PSU price list)
  const psuRate = async (code: string) => (await prisma.itemPrice.findFirst({ where: { itemId: item[code]!, priceListId: plPsu.id } }))?.rate.toString();
  const q1 = await quote("gptl", daysAgo(44), [await itemLine("OFP-6000-D-S", "1", "0", await psuRate("OFP-6000-D-S")), await itemLine("OPT-AUTO-PLC", "1"), await itemLine("OPT-MOIST", "1"), await itemLine("SRV-COMM-DAY", "3")], { subject: "Offer for 6000 LPH double stage transformer oil filtration plant with PLC" }, lead.gptl);
  await submitDoc(salesCtx, q1.id, tx);
  await docAction(salesCtx, q1.id, "markSent");
  const cpo1 = await convertDoc(salesCtx, q1.id, "CPO");
  await prisma.salesDoc.update({ where: { id: cpo1.id }, data: { customerPoNo: "DEMO/GPTL/PUR/2026/481", customerPoDate: new Date(daysAgo(30)) } });
  await submitDoc(salesCtx, cpo1.id, tx);
  const pi1 = await convertDoc(salesCtx, cpo1.id, "PI");
  await submitDoc(salesCtx, pi1.id, tx);
  await docAction(salesCtx, pi1.id, "markSent");
  const so1 = await convertDoc(salesCtx, pi1.id, "SO");
  await prisma.salesDoc.update({ where: { id: so1.id }, data: { deliveryDate: new Date(daysAgo(-30)) } });
  await submitDoc(salesCtx, so1.id, tx);

  // 2) Inter-state quote with 9.5% discount → waiting for owner approval
  const q2 = await quote("mhtr", daysAgo(3), [await itemLine("OFP-4000-D-T", "2", "9.5"), await itemLine("OPT-AUTO-SEMI", "2"), await itemLine("OPT-HOSE", "2")], { subject: "Offer for 2 × 4000 LPH double stage trolley plants" }, lead.mhtr);
  await submitDoc(salesCtx, q2.id, tx);

  // 3) Partial conversion: 3 units quoted, 2 converted to a sales order (rest stays open)
  const q3 = await quote("kaoem", daysAgo(35), [await itemLine("OFP-2000-S-T", "3"), await itemLine("SP-FLT-01", "24")], { subject: "3 × 2000 LPH single stage plants with spare filters" });
  await submitDoc(salesCtx, q3.id, tx);
  await docAction(salesCtx, q3.id, "markSent");
  const q3lines = await prisma.salesDocLine.findMany({ where: { docId: q3.id }, orderBy: { lineNo: "asc" } });
  const so3 = await convertDoc(salesCtx, q3.id, "SO", [{ lineId: q3lines[0]!.id, qty: "2" }, { lineId: q3lines[1]!.id, qty: "16" }]);
  await prisma.salesDoc.update({ where: { id: so3.id }, data: { customerPoNo: "DEMO-KE-PO-7781", customerPoDate: new Date(daysAgo(20)) } });
  await submitDoc(salesCtx, so3.id, tx);

  // 4) Sales order over the customer's credit limit → owner approval
  const q4 = await quote("epc", daysAgo(20), [await itemLine("OFP-12000-D-V", "1"), await itemLine("OPT-BDV", "1")], { subject: "12000 LPH vehicle mounted plant for solar park substations" }, lead.epc);
  await submitDoc(salesCtx, q4.id, tx);
  await docAction(salesCtx, q4.id, "markSent");
  const so4 = await convertDoc(salesCtx, q4.id, "SO");
  await prisma.salesDoc.update({ where: { id: so4.id }, data: { customerPoNo: "DEMO-REPC-2210", customerPoDate: new Date(daysAgo(4)) } });
  await submitDoc(salesCtx, so4.id, tx);

  // 5) Lost quote, 6) revised quote (rev 1 sent), 7) service quote draft, 8) rental quote approved, 9) below-floor quote rejected back to draft
  const q5 = await quote("steel", daysAgo(55), [await itemLine("OFP-3000-D-T", "1")], { subject: "3000 LPH double stage trolley plant" });
  await submitDoc(salesCtx, q5.id, tx);
  await docAction(salesCtx, q5.id, "markSent");
  await docAction(salesCtx, q5.id, "markLost", "Project deferred — budget moved to next year");

  const q6 = await quote("mpdisc", daysAgo(16), [await itemLine("OFP-8000-D-S", "1", "0", await psuRate("OFP-8000-D-S")), await itemLine("OPT-DRY", "1")], { subject: "8000 LPH skid plant with drying attachment" });
  await submitDoc(salesCtx, q6.id, tx);
  await docAction(salesCtx, q6.id, "markSent");
  const q6r = await reviseDoc(salesCtx, q6.id);
  await saveSalesDoc(salesCtx, { ...(await (async () => { const a = await addrOf(cust.mpdisc!); return { docType: "QTN" as const, kind: "MACHINE" as const, docDate: daysAgo(9), customerId: cust.mpdisc!, billingAddressId: a.billing, shippingAddressId: a.shipping, contactId: a.contact, reverseCharge: false }; })()), id: q6r.id, ...terms, subject: "Revised offer — 8000 LPH skid plant with PLC (drying attachment removed)", lines: [await itemLine("OFP-8000-D-S", "1", "0", await psuRate("OFP-8000-D-S")), await itemLine("OPT-AUTO-PLC", "1")] }, tx);
  await submitDoc(salesCtx, q6r.id, tx);
  await docAction(salesCtx, q6r.id, "markSent");

  await quote("steel", daysAgo(1), [await itemLine("SRV-FILT-KL", "22"), await itemLine("SRV-OIL-TEST", "6")], { kind: "SERVICE", subject: "Oil filtration of 3 transformers at Hazira", paymentTerms: "100% within 15 days of job completion against service report.", deliveryTerms: "Mobilisation within 5 days of confirmation.", warrantyTerms: "", otherTerms: "Power, lifting and oil storage at site by customer." });

  const q8 = await quote("gptl", daysAgo(7), [await itemLine("RNT-OFP-6000", "2")], { kind: "RENTAL", subject: "6000 LPH plant on monthly rent — 2 months", paymentTerms: "Rent billed monthly in advance.", deliveryTerms: "Dispatch within 3 days of PO. Transport both ways at actuals.", warrantyTerms: "", otherTerms: "Minimum rental period one month." });
  await submitDoc(salesCtx, q8.id, tx);

  const q9 = await quote("dealer", daysAgo(5), [await itemLine("OFP-600-S-T", "1", "0", "270000")], { subject: "600 LPH trolley plant for resale" });
  await submitDoc(salesCtx, q9.id, tx);
  await decideAll(q9.id, false, "Rate is below our floor; quote at least ₹2,90,000 or bundle filters.");

  // Approve the credit-limit SO? Keep it pending so the owner sees it on Today.
  const counts = await Promise.all([prisma.item.count(), prisma.customer.count(), prisma.vendor.count(), prisma.lead.count(), prisma.salesDoc.count()]);
  console.log(`✔ Sell: ${counts[0]} items, ${counts[1]} customers, ${counts[2]} vendors, ${counts[3]} leads, ${counts[4]} documents`);
  return { so1, q2, so4 };
}
