/**
 * Demo seed — Phase 2 (rent + serve). Built through the real services, so the
 * data obeys the same rules as the screens: bookings never clash, invoices come
 * from the billing engine, SLA dates from the SLA rules, oil verdicts from the
 * configured limits. All names are clearly fake ("Demo …").
 */
import type { PrismaClient } from "@prisma/client";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { saveItem } from "../server/services/masters";
import { saveMachine, saveRateCard, openMaintenance, closeMaintenance } from "../server/services/fleet";
import { saveContract, confirmContract, dispatchMachines, returnMachines, recordDeposit, closeContract, extendContract } from "../server/services/rentals";
import { generateRun, postDrafts } from "../server/services/rental-billing";
import { saveEquipment, saveTechnician } from "../server/services/serve-masters";
import { addReading, saveLabReport, issueLabReport } from "../server/services/oil";
import { saveCall, scheduleVisit, startVisit, submitSiteReport, verifySiteReport, closeCall, raiseCallFromQr, type StoreFn } from "../server/services/service-calls";
import { saveAmc, activateAmc, amcDailyTasks } from "../server/services/amc";
import { submitExpense, decideExpense } from "../server/services/expenses";
import { submitDoc } from "../server/services/sales-docs";
import { PRE_DISPATCH_CHECKS, RETURN_CHECKS } from "../lib/schemas/rent";
import { SITE_CHECKS } from "../lib/schemas/serve";
import { addDays, addMonths, monthEnd, monthStart, todayIst } from "../lib/dates";
import type { ServiceCtx } from "../server/services/types";

type Ctx = { company: { id: string }; fyId: string; branchId: string; users: Record<string, { id: string; name: string }> };

const TODAY = todayIst();
const ago = (n: number) => addDays(TODAY, -n);
const at = (iso: string, hour: number, min = 0) => new Date(`${iso}T${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}:00+05:30`);
const SIGNATURE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

/** Local-disk store for the seed (same layout as server/storage.ts without S3). */
const localStore = (companyId: string): StoreFn => async (name, mime, data) => {
  const key = `${companyId}/SiteReport/seed/${randomUUID()}-${name}`;
  const root = path.resolve(process.env.LOCAL_STORAGE_DIR ?? "./storage");
  await mkdir(path.dirname(path.join(root, key)), { recursive: true });
  await writeFile(path.join(root, key), data);
  return { key, size: data.length, mime, name };
};

export async function seedRentServe(prisma: PrismaClient, c: Ctx) {
  const companyId = c.company.id;
  const as = (u: string): ServiceCtx => ({ companyId, user: c.users[u]!, branchId: c.branchId, fyId: c.fyId });
  const owner = as("owner"), rental = as("rental"), service = as("service"), tech = as("technician");
  const mk = <T,>(data: T) => ({ ...data, companyId, createdById: c.users.owner!.id });

  // ── Masters ──────────────────────────────────────────────────
  await prisma.oilTestParameter.createMany({ data: [
    mk({ code: "BDV", name: "Breakdown voltage", unit: "kV", direction: "MIN", warnLimit: "60", failLimit: "50", sortOrder: 1 }),
    mk({ code: "PPM", name: "Moisture content", unit: "ppm", direction: "MAX", warnLimit: "15", failLimit: "20", sortOrder: 2 }),
    mk({ code: "TAND", name: "Tan delta at 90 °C", unit: "", direction: "MAX", warnLimit: "0.1", failLimit: "0.2", sortOrder: 3 }),
    mk({ code: "ACID", name: "Acidity", unit: "mg KOH/g", direction: "MAX", warnLimit: "0.1", failLimit: "0.2", sortOrder: 4 }),
    mk({ code: "IFT", name: "Interfacial tension", unit: "mN/m", direction: "MIN", warnLimit: "28", failLimit: "22", sortOrder: 5 }),
    mk({ code: "FLASH", name: "Flash point", unit: "°C", direction: "MIN", warnLimit: null, failLimit: "135", sortOrder: 6 }),
  ] });

  const uom = Object.fromEntries((await prisma.uom.findMany({ where: { companyId } })).map((u) => [u.code, u.id]));
  const tax18 = (await prisma.taxRate.findFirstOrThrow({ where: { companyId, ratePct: 18 } })).id;
  const itemId = async (code: string) => (await prisma.item.findFirstOrThrow({ where: { companyId, code } })).id;
  for (const [code, name, price] of [
    ["RNT-OFP-2000", "Filtration plant 2,000 LPH on rent (per month)", 115000], ["RNT-OFP-3000", "Filtration plant 3,000 LPH on rent (per month)", 145000],
    ["RNT-OFP-8000", "Filtration plant 8,000 LPH on rent (per month)", 320000], ["RNT-VAC-SET", "Vacuum pump set for transformer drying on rent (per month)", 95000],
  ] as const) await saveItem(owner, { code, name, type: "RENTAL", hsnSac: "997319", uomId: uom.MONTH!, taxRateId: tax18, salePrice: String(price), floorPrice: String(Math.round(price * 0.87)), standardCost: "0", prices: {} });
  await saveItem(owner, { code: "SRV-AMC", name: "Annual maintenance contract — transformer oil and filtration plant", type: "SERVICE", hsnSac: "998719", uomId: uom.LOT!, taxRateId: tax18, salePrice: "0", floorPrice: "0", standardCost: "0", prices: {} });

  const cards: [string, number, number, number, number, number][] = [
    // item, day, week, month, deposit, operator/day
    ["RNT-OFP-2000", 5500, 32000, 115000, 100000, 1800], ["RNT-OFP-3000", 7000, 41000, 145000, 125000, 1800], ["RNT-OFP-4000", 8500, 50000, 185000, 150000, 2000],
    ["RNT-OFP-6000", 11000, 66000, 245000, 200000, 2000], ["RNT-OFP-8000", 14500, 87000, 320000, 250000, 2200], ["RNT-VAC-SET", 4500, 26000, 95000, 75000, 1500],
  ];
  for (const [code, d, w, m, dep, op] of cards) await saveRateCard(owner, { itemId: await itemId(code), dayRate: String(d), weekRate: String(w), monthRate: String(m), floorMonthRate: String(Math.round(m * 0.87)), minDays: 30, depositAmount: String(dep), operatorDayRate: String(op), defaultBasis: "MONTH" });

  const machine: Record<string, { id: string; code: string; name: string }> = {};
  const fleet: [string, string, number, number, string, number, number][] = [
    ["SP-RF-2101", "RNT-OFP-4000", 4000, 2, "TROLLEY", 2019, 1490000], ["SP-RF-2102", "RNT-OFP-4000", 4000, 2, "TROLLEY", 2020, 1520000], ["SP-RF-2103", "RNT-OFP-4000", 4000, 2, "TROLLEY", 2022, 1610000],
    ["SP-RF-2104", "RNT-OFP-6000", 6000, 2, "SKID", 2018, 1980000], ["SP-RF-2105", "RNT-OFP-6000", 6000, 2, "SKID", 2021, 2140000], ["SP-RF-2106", "RNT-OFP-6000", 6000, 2, "VEHICLE", 2023, 2860000],
    ["SP-RF-2107", "RNT-OFP-2000", 2000, 1, "TROLLEY", 2017, 640000], ["SP-RF-2108", "RNT-OFP-3000", 3000, 2, "TROLLEY", 2020, 1120000], ["SP-RF-2109", "RNT-OFP-8000", 8000, 2, "SKID", 2022, 3150000],
    ["SP-RF-2110", "RNT-VAC-SET", 0, 0, "SKID", 2021, 560000],
  ];
  for (const [code, item, cap, st, mount, year, cost] of fleet) {
    const name = cap ? `${cap.toLocaleString("en-IN")} LPH ${st === 2 ? "double" : "single"} stage ${mount.toLowerCase()} plant` : "Vacuum pump set, 1,000 m³/h";
    const m = await saveMachine(owner, { code, serialNo: `SPR-${year}-${code.slice(-3)}`, name, itemId: await itemId(item), capacityLph: cap || null, stages: st || null, mounting: mount, yearOfMfg: year, purchaseDate: `${year}-06-15`, purchaseCost: String(cost), hourMeter: String(1200 + (year % 7) * 640), location: "Rental yard" }, { canSeeCost: true });
    machine[code] = { id: m.id, code, name };
  }

  // ── Customers / addresses ────────────────────────────────────
  const cust = async (namePart: string) => {
    const c = await prisma.customer.findFirstOrThrow({ where: { companyId, name: { contains: namePart } }, include: { addresses: true, contacts: true } });
    const billing = c.addresses.find((a) => a.isDefaultBilling) ?? c.addresses[0]!;
    const site = c.addresses.find((a) => a.kind === "SITE") ?? c.addresses.find((a) => a.isDefaultShipping) ?? billing;
    return { id: c.id, billing: billing.id, site: site.id, addresses: c.addresses, contact: c.contacts.find((x) => x.isPrimary)?.id ?? null };
  };
  const steel = await cust("Steel Works"), mhtr = await cust("Maharashtra Transformers"), gptl = await cust("Gujarat Power"), epc = await cust("Rajasthan EPC");
  const others = await prisma.customer.findMany({ where: { companyId, id: { notIn: [steel.id, mhtr.id, gptl.id, epc.id] } }, include: { addresses: true }, orderBy: { name: "asc" } });
  const halol = mhtr.addresses.find((a) => a.city === "Halol")!.id;
  const k1 = others[0]!, k2 = others[1] ?? others[0]!;
  const k1Addr = k1.addresses[0]!.id, k2Addr = k2.addresses[0]!.id;

  // ── Rental contracts ─────────────────────────────────────────
  const rate = async (code: string) => (await prisma.rentalRateCard.findFirstOrThrow({ where: { item: { code, companyId } } })).monthRate.toString();
  const check = (labels: string[]) => labels.map((label) => ({ label, ok: true }));
  const contract = async (o: { c: typeof steel; site?: string; start: string; end: string; machines: string[]; deposit?: string; transport?: string; operator?: boolean; notes?: string; po?: string }) =>
    saveContract(rental, {
      docDate: addDays(o.start, -3), customerId: o.c.id, billingAddressId: o.c.billing, siteAddressId: o.site ?? o.c.site, contactId: o.c.contact, customerPoNo: o.po ?? "", startDate: o.start, endDate: o.end,
      billingBasis: "MONTH", minDays: 30, depositAmount: o.deposit ?? "150000", transportCharges: o.transport ?? "18000", transportCost: "12500", operatorRequired: !!o.operator, operatorDayRate: o.operator ? "2000" : "0",
      terms: "Rent billed monthly in arrears from dispatch to return; part months pro-rata by days. Minimum period 30 days. Transportation both ways at actuals. Damage beyond normal wear charged at repair cost.",
      notes: o.notes ?? "", lines: await Promise.all(o.machines.map(async (code) => ({ machineId: machine[code]!.id, rate: await rate((await prisma.rentalMachine.findUniqueOrThrow({ where: { id: machine[code]!.id }, include: { item: true } })).item!.code) }))),
    });
  const lineIds = async (id: string) => (await prisma.rentalContractLine.findMany({ where: { contractId: id } })).map((l) => l.id);
  const dispatch = async (id: string, date: string, vehicle: string) => dispatchMachines(rental, id, { date, lineIds: await lineIds(id), vehicleNo: vehicle, transporter: "Demo Roadways", lrNo: `LR-${vehicle.slice(-4)}`, driverName: "Demo Driver", driverPhone: "9800000999", checklist: check(PRE_DISPATCH_CHECKS) });

  // A: steel plant, 6000 LPH with operator, running since ~75 days, PO amended once
  const rcA = await contract({ c: steel, start: ago(75), end: addDays(TODAY, 20), machines: ["SP-RF-2104"], deposit: "200000", operator: true, po: "DSW/ELEC/PO/4471", notes: "Filtration of 3 furnace transformers, round the clock." });
  await confirmContract(rental, rcA.id);
  await dispatch(rcA.id, ago(75), "GJ06AX4471");
  await recordDeposit(rental, rcA.id, { action: "RECEIVE", amount: "200000", date: ago(76), ref: "NEFT DSW 88123" });
  await extendContract(rental, rcA.id, { newEndDate: addDays(TODAY, 40), reason: "Customer PO amendment 1 — one more transformer added" });

  // B: Halol works, 4000 LPH, end date passed 2 days ago, not yet returned (overdue)
  const rcB = await contract({ c: mhtr, site: halol, start: ago(40), end: ago(2), machines: ["SP-RF-2101"], po: "MTPL/HAL/0921" });
  await confirmContract(rental, rcB.id);
  await dispatch(rcB.id, ago(40), "GJ17BT2101");
  await recordDeposit(rental, rcB.id, { action: "RECEIVE", amount: "150000", date: ago(41), ref: "RTGS MTPL 5531" });

  // C: substation, two machines confirmed, dispatch due in 3 days
  const rcC = await contract({ c: gptl, start: addDays(TODAY, 3), end: addDays(TODAY, 62), machines: ["SP-RF-2102", "SP-RF-2107"], deposit: "250000", po: "GPTL/220KV/RT/77" });
  await confirmContract(rental, rcC.id);

  // D: draft quote-stage contract for an EPC site
  await contract({ c: epc, start: addDays(TODAY, 15), end: addDays(TODAY, 104), machines: ["SP-RF-2109"], deposit: "250000", transport: "65000", notes: "Awaiting customer PO." });

  // E: short job, returned early (minimum period charged), deposit refunded, closed
  const rcE = await contract({ c: { id: k1.id, billing: k1Addr, site: k1Addr, addresses: k1.addresses, contact: null }, start: ago(70), end: ago(40), machines: ["SP-RF-2108"], deposit: "125000" });
  await confirmContract(rental, rcE.id);
  await dispatch(rcE.id, ago(70), "GJ06BZ2108");
  await recordDeposit(rental, rcE.id, { action: "RECEIVE", amount: "125000", date: ago(71), ref: "Cheque 004512" });
  await returnMachines(rental, rcE.id, { date: ago(48), vehicleNo: "GJ06BZ2108", checklist: check(RETURN_CHECKS), lines: (await lineIds(rcE.id)).map((lineId) => ({ lineId, hourMeter: "3420", condition: "OK" as const })) });

  // F: returned damaged 20 days ago; repair job done, damage to be billed
  const rcF = await contract({ c: { id: k2.id, billing: k2Addr, site: k2Addr, addresses: k2.addresses, contact: null }, start: ago(52), end: ago(20), machines: ["SP-RF-2103"] });
  await confirmContract(rental, rcF.id);
  await dispatch(rcF.id, ago(52), "MH04CK2103");
  await recordDeposit(rental, rcF.id, { action: "RECEIVE", amount: "150000", date: ago(53), ref: "NEFT 77120" });
  await returnMachines(rental, rcF.id, { date: ago(20), vehicleNo: "MH04CK2103", checklist: check(RETURN_CHECKS), lines: (await lineIds(rcF.id)).map((lineId) => ({ lineId, hourMeter: "4870", condition: "DAMAGED" as const, remarks: "Vacuum gauge broken, one hose coupling missing", repairEstimate: "24500", chargeAmount: "24500" })) });
  const repair = await prisma.maintenanceJob.findFirstOrThrow({ where: { contractId: rcF.id } });
  await closeMaintenance(rental, repair.id, { closedOn: ago(15), workDone: "Replaced Pirani vacuum gauge and hose coupling; run test OK.", labourCost: "3500", otherCost: "0", spares: [{ description: "Vacuum gauge, Pirani type", qty: "1", unitCost: "11400" }, { description: "Hose coupling 2\"", qty: "1", unitCost: "2600" }] });

  // Maintenance now: vacuum set in workshop; 6000 vehicle plant preventive next week
  await openMaintenance(rental, { machineId: machine["SP-RF-2110"]!.id, kind: "PREVENTIVE", fromDate: ago(1), toDate: addDays(TODAY, 3), description: "Annual overhaul: vacuum pump oil change, roots blower bearings" });
  await openMaintenance(rental, { machineId: machine["SP-RF-2106"]!.id, kind: "PREVENTIVE", fromDate: addDays(TODAY, 6), toDate: addDays(TODAY, 8), description: "Heater bank inspection before winter season" });

  // Monthly billing: month before last posted; last month left as drafts to review
  const m2 = addMonths(monthStart(TODAY), -2), m1 = addMonths(monthStart(TODAY), -1);
  const runOld = await generateRun(rental, { periodFrom: m2, periodTo: monthEnd(m2), trigger: "SCHEDULED" });
  await postDrafts(owner, runOld.created.map((x) => x.id));
  await generateRun(rental, { periodFrom: m1, periodTo: monthEnd(m1), trigger: "SCHEDULED" });
  const eDrafts = await prisma.salesDoc.findMany({ where: { rentalContractId: rcE.id, status: "DRAFT" } });
  await postDrafts(owner, eDrafts.map((d) => d.id));
  await recordDeposit(rental, rcE.id, { action: "REFUND", amount: "125000", date: ago(30), ref: "NEFT refund 11902" });
  try { await closeContract(rental, rcE.id); } catch (e) { console.warn("  (contract E left open:", (e as Error).message, ")"); }

  // ── Serve masters ────────────────────────────────────────────
  const techUser = await prisma.user.findFirstOrThrow({ where: { email: "technician@demo.sumesh.local" } });
  const techs: Record<string, string> = {};
  for (const [key, name, city, skills, userId, day] of [
    ["t1", "Demo Technician", "Vadodara", ["FILTRATION", "DRY_OUT", "OIL_TEST"], techUser.id, "2400"],
    ["t2", "Demo Field Engineer Surat", "Surat", ["FILTRATION", "REPAIR", "ELECTRICAL"], null, "2600"],
    ["t3", "Demo Commissioning Engineer", "Vadodara", ["COMMISSIONING", "REPAIR", "ELECTRICAL"], null, "3200"],
    ["t4", "Demo Lab Technician", "Ahmedabad", ["OIL_TEST"], null, "1900"],
  ] as const) techs[key] = (await saveTechnician(service, { name, baseCity: city, skills: [...skills], userId, phone: "98000009" + key.slice(1).padStart(2, "0"), dayRate: day }, { canSeeCost: true })).id;

  const eq: Record<string, string> = {};
  const addEq = async (key: string, input: Parameters<typeof saveEquipment>[1]) => { eq[key] = (await saveEquipment(service, input)).id; };
  await addEq("gT1", { customerId: gptl.id, siteAddressId: gptl.site, kind: "TRANSFORMER", name: "ICT-1 · 100 MVA 220/66 kV", serialNo: "DEMO-TR-22011", make: "Demo Transformers", ratingKva: 100000, voltageClass: "220 kV", oilQtyLtr: 42000, yearOfMfg: 2008 });
  await addEq("gT2", { customerId: gptl.id, siteAddressId: gptl.site, kind: "TRANSFORMER", name: "ICT-2 · 100 MVA 220/66 kV", serialNo: "DEMO-TR-22012", make: "Demo Transformers", ratingKva: 100000, voltageClass: "220 kV", oilQtyLtr: 42000, yearOfMfg: 2011 });
  await addEq("sT1", { customerId: steel.id, siteAddressId: steel.site, kind: "TRANSFORMER", name: "Furnace TR-1 · 25 MVA 66/1.1 kV", serialNo: "DEMO-FT-6601", make: "Demo Electricals", ratingKva: 25000, voltageClass: "66 kV", oilQtyLtr: 14500, yearOfMfg: 2015 });
  await addEq("sT2", { customerId: steel.id, siteAddressId: steel.site, kind: "TRANSFORMER", name: "Furnace TR-2 · 25 MVA 66/1.1 kV", serialNo: "DEMO-FT-6602", make: "Demo Electricals", ratingKva: 25000, voltageClass: "66 kV", oilQtyLtr: 14500, yearOfMfg: 2016 });
  await addEq("sM1", { customerId: steel.id, siteAddressId: steel.site, kind: "SUMESH_MACHINE", name: "Sumesh OFP 4000 LPH double stage (own plant)", serialNo: "SP-24-0412", itemId: await itemId("OFP-4000-D-T"), commissionedOn: ago(210), warrantyUntil: addDays(TODAY, 155), yearOfMfg: 2025 });
  await addEq("mM1", { customerId: mhtr.id, siteAddressId: halol, kind: "SUMESH_MACHINE", name: "Sumesh OFP 6000 LPH skid (works test bay)", serialNo: "SP-21-0177", itemId: await itemId("OFP-6000-D-S"), commissionedOn: "2021-08-20", warrantyUntil: "2022-08-19", yearOfMfg: 2021 });

  // Oil histories: ICT-1 deteriorating to an alert, furnace TR-1 healthy
  const hist: [string, number, Record<string, string>][] = [
    ["gT1", 540, { BDV: "72", PPM: "9", TAND: "0.04", ACID: "0.04", IFT: "34" }], ["gT1", 360, { BDV: "64", PPM: "13", TAND: "0.07", ACID: "0.07", IFT: "30" }],
    ["gT1", 180, { BDV: "56", PPM: "17", TAND: "0.11", ACID: "0.09", IFT: "27" }], ["gT1", 25, { BDV: "44", PPM: "24", TAND: "0.16", ACID: "0.11", IFT: "25" }],
    ["gT2", 300, { BDV: "70", PPM: "10", TAND: "0.05", ACID: "0.05", IFT: "33" }], ["gT2", 60, { BDV: "63", PPM: "14", TAND: "0.07", ACID: "0.06", IFT: "31" }],
    ["sT1", 400, { BDV: "66", PPM: "12", TAND: "0.06" }], ["sT1", 200, { BDV: "61", PPM: "14", TAND: "0.08" }], ["sT2", 200, { BDV: "58", PPM: "16", TAND: "0.09" }],
  ];
  await prisma.$transaction(async (tx) => { for (const [k, d, values] of hist) await addReading(service, tx, { equipmentId: eq[k]!, takenAt: at(ago(d), 11), stage: "ROUTINE", values, takenByName: "Demo Lab Technician" }); });

  // ── AMCs ─────────────────────────────────────────────────────
  // Steel works: active, 4 visits a year, quarterly billing
  const amc1 = await saveAmc(service, { docDate: ago(95), customerId: steel.id, billingAddressId: steel.billing, siteAddressId: steel.site, customerPoNo: "DSW/AMC/2026/12", startDate: ago(90), endDate: addDays(ago(90), 364), visitsPerYear: 4, scope: "Quarterly oil testing and condition check of two furnace transformers; one filtration a year; preventive maintenance of the customer's Sumesh plant; breakdown response within 12 hours.", value: "360000", taxRatePct: "18", billingFrequency: "QUARTERLY", responseHours: 12, equipmentIds: [eq.sT1!, eq.sT2!, eq.sM1!] });
  await activateAmc(service, amc1.id);
  // Second customer: expiring in 20 days → renewal draft by the daily job
  const k1Eq = await saveEquipment(service, { customerId: k1.id, siteAddressId: k1Addr, kind: "TRANSFORMER", name: "Main TR · 10 MVA 33/11 kV", serialNo: "DEMO-MT-3311", make: "Demo Transformers", ratingKva: 10000, voltageClass: "33 kV", oilQtyLtr: 7200, yearOfMfg: 2012 });
  const amc2 = await saveAmc(service, { docDate: ago(350), customerId: k1.id, billingAddressId: k1Addr, siteAddressId: k1Addr, startDate: ago(345), endDate: addDays(TODAY, 19), visitsPerYear: 2, scope: "Half-yearly oil testing and annual filtration of the 10 MVA main transformer.", value: "140000", taxRatePct: "18", billingFrequency: "UPFRONT", responseHours: 24, equipmentIds: [k1Eq.id] });
  await activateAmc(service, amc2.id);
  await prisma.$transaction(async (tx) => {
    for (const [d, values] of [[330, { BDV: "62", PPM: "13", TAND: "0.07", ACID: "0.06" }], [150, { BDV: "55", PPM: "17", TAND: "0.1", ACID: "0.09" }], [10, { BDV: "46", PPM: "22", TAND: "0.14", ACID: "0.12" }]] as const)
      await addReading(service, tx, { equipmentId: k1Eq.id, takenAt: at(ago(d), 12), stage: "ROUTINE", values: { ...values }, takenByName: "Demo Lab Technician" });
  });
  await prisma.amcVisit.updateMany({ where: { contractId: amc2.id }, data: { status: "DONE" } });
  await amcDailyTasks(service);

  // ── Service calls ────────────────────────────────────────────
  const store = localStore(companyId);
  let rid = 0;
  const report = async (visitId: string, o: { day: string; hours: string; work: string; readings?: { k: string; before: Record<string, string>; after: Record<string, string> }[]; oil?: number; expenses?: { kind: "TRAVEL" | "STAY" | "DA" | "LOCAL" | "OTHER"; description: string; amount: string }[] }) => {
    const r = await submitSiteReport(tech, {
      clientId: `seed-${++rid}-${visitId.slice(-6)}`, visitId, arrivedAt: at(o.day, 9, 40).toISOString(), completedAt: at(o.day, 18, 15).toISOString(), hoursWorked: o.hours, workDone: o.work, oilProcessedLtr: o.oil ?? null,
      checklist: SITE_CHECKS.map((label) => ({ label, done: true })), customerRemarks: "Work done to our satisfaction.", signedByName: "Demo Site Engineer", signature: SIGNATURE,
      readings: (o.readings ?? []).flatMap((x) => [{ equipmentId: eq[x.k]!, stage: "BEFORE" as const, takenAt: at(o.day, 10).toISOString(), values: x.before }, { equipmentId: eq[x.k]!, stage: "AFTER" as const, takenAt: at(o.day, 17, 30).toISOString(), values: x.after }]),
      photos: [], expenses: o.expenses ?? [],
    }, store);
    return r.report;
  };

  // 1. ICT-1 oil alert → filtration done last week, report verified, ready to invoice
  const call1 = await saveCall(service, { customerId: gptl.id, equipmentId: eq.gT1, kind: "FILTRATION", priority: "HIGH", source: "EMAIL", description: "Oil test shows BDV 44 kV and moisture 24 ppm on ICT-1. Online filtration requested during shutdown.", reportedBy: "Demo Site Engineer", reportedAt: at(ago(12), 10) });
  const v1 = await scheduleVisit(service, call1.id, { plannedDate: ago(8), plannedDays: 2, leadTechnicianId: techs.t1!, technicianIds: [techs.t2!], kit: [{ description: "Rental plant SP-RF-2105 (6000 LPH)", qty: "1" }, { description: "Filter cartridge, 1 micron, 10\"", qty: "12" }], instructions: "Shutdown window 08:00–20:00. Report to the substation in-charge." });
  await startVisit(tech, v1.id, at(ago(8), 9, 40));
  const sr1 = await report(v1.id, { day: ago(7), hours: "17", oil: 42000, work: "Online filtration of 42 kL oil in 3 passes at 60 °C, vacuum 0.8 torr. Filters changed twice. Oil sample sent for lab test.", readings: [{ k: "gT1", before: { BDV: "43", PPM: "25", TAND: "0.16" }, after: { BDV: "71", PPM: "8", TAND: "0.09" } }], expenses: [{ kind: "TRAVEL", description: "Vadodara–Jambuva, 2 days", amount: "960" }, { kind: "DA", description: "Daily allowance 2 days", amount: "900" }] });
  await verifySiteReport(service, sr1.id);

  // 2. First AMC visit at the steel works: done and closed
  const amcCall = await prisma.serviceCall.findFirst({ where: { amcContractId: amc1.id }, orderBy: { reportedAt: "asc" } });
  if (amcCall) {
    const v = await scheduleVisit(service, amcCall.id, { plannedDate: ago(3), plannedDays: 1, leadTechnicianId: techs.t2!, technicianIds: [], kit: [{ description: "Portable BDV kit", qty: "1" }] });
    const sr = await report(v.id, { day: ago(3), hours: "7", work: "Quarterly AMC visit: oil samples from both furnace transformers, BDV at site, plant PM (filters, vacuum pump oil).", readings: [{ k: "sT2", before: { BDV: "57", PPM: "16" }, after: { BDV: "57", PPM: "16" } }] });
    await verifySiteReport(service, sr.id);
    await closeCall(service, amcCall.id, "AMC visit completed; TR-2 to be filtered in the next shutdown.");
  }

  // 3. Breakdown on a Sumesh machine, critical, nobody responded yet → SLA breached
  await saveCall(service, { customerId: mhtr.id, siteAddressId: halol, equipmentId: eq.mM1, kind: "BREAKDOWN", priority: "CRITICAL", source: "PHONE", description: "Plant trips on heater overload within 10 minutes of start. Transformer testing for an export order is held up.", reportedBy: "Demo Plant Manager", reportedAt: at(ago(1), 9, 15) });

  // 4. Raised from the QR sticker on the customer's own plant (under warranty)
  const qr = await prisma.customerEquipment.findUniqueOrThrow({ where: { id: eq.sM1! } });
  await raiseCallFromQr(qr.qrToken, { name: "Demo Shift Electrician", phone: "9800000444", description: "Vacuum not going below 5 torr since yesterday." });

  // 5. Today's job for the technician app: oil test and filtration of ICT-2
  const call5 = await saveCall(service, { customerId: gptl.id, equipmentId: eq.gT2, kind: "OIL_TEST", priority: "NORMAL", source: "PHONE", description: "Annual oil test of ICT-2 and filtration if BDV is below 60 kV.", reportedBy: "Demo Site Engineer", reportedAt: at(ago(4), 15) });
  await scheduleVisit(service, call5.id, { plannedDate: TODAY, plannedDays: 1, leadTechnicianId: techs.t1!, technicianIds: [], kit: [{ description: "Portable BDV kit", qty: "1" }, { description: "Sample bottles", qty: "4" }], instructions: "Carry the PPM kit as well. Gate pass is with the security office." });

  // 6. Breakdown on a rental machine at the steel plant (covered by the rental)
  await saveCall(rental, { customerId: steel.id, rentalMachineId: machine["SP-RF-2104"]!.id, kind: "REPAIR", priority: "HIGH", source: "RENTAL", description: "Rental plant SP-RF-2104: oil pump seal leaking.", reportedBy: "Demo Electrical Head", reportedAt: at(TODAY, 8, 30) });

  // 7. An open filtration enquiry, not scheduled yet
  await saveCall(service, { customerId: steel.id, equipmentId: eq.sT2, kind: "FILTRATION", priority: "NORMAL", source: "WHATSAPP", description: "Filtration of TR-2 in the January shutdown, as recommended in the AMC visit.", reportedAt: at(ago(2), 12) });

  // ── Lab reports ──────────────────────────────────────────────
  const lab1 = await saveLabReport(service, { docDate: ago(5), customerId: gptl.id, equipmentId: eq.gT1, callId: call1.id, sampleNo: "S-2201", sampledAt: ago(7), receivedAt: ago(6), sampledBy: "Demo Technician", samplePoint: "Bottom valve", values: { BDV: "72", PPM: "7", TAND: "0.08", ACID: "0.06", IFT: "31", FLASH: "146" }, remarks: "Oil fit for service after filtration.", testedByName: "Demo Lab Technician" });
  await issueLabReport(service, lab1.id);
  await saveLabReport(service, { docDate: TODAY, customerId: steel.id, equipmentId: eq.sT2, sampleNo: "S-2207", sampledAt: ago(3), receivedAt: ago(1), sampledBy: "Demo Field Engineer Surat", samplePoint: "Bottom valve", values: { BDV: "55", PPM: "17", TAND: "0.12" }, remarks: "", testedByName: "Demo Lab Technician" });

  // ── Expenses ─────────────────────────────────────────────────
  const claim = await submitExpense(service, { technicianId: techs.t2!, claimDate: ago(3), note: "AMC visit, steel works", lines: [{ kind: "TRAVEL", description: "Surat–Hazira return", amount: "420" }, { kind: "LOCAL", description: "Auto at site", amount: "150" }] });
  await decideExpense(owner, claim.id, "APPROVED", "OK");
  const first = await prisma.expenseClaim.findFirst({ where: { companyId, technicianId: techs.t1!, status: "SUBMITTED" } });
  if (first) { await decideExpense(service, first.id, "APPROVED"); await decideExpense(owner, first.id, "PAID", "Paid with salary advance"); }

  // AMC invoice drafts from the daily job: post the first one
  const amcInv = await prisma.salesDoc.findFirst({ where: { amcContractId: amc1.id, status: "DRAFT" }, orderBy: { periodFrom: "asc" } });
  if (amcInv) await submitDoc(owner, amcInv.id);

  const n = await Promise.all([prisma.rentalMachine.count({ where: { companyId } }), prisma.rentalContract.count({ where: { companyId } }), prisma.salesDoc.count({ where: { companyId, docType: "TI" } }), prisma.serviceCall.count({ where: { companyId } }), prisma.amcContract.count({ where: { companyId } })]);
  console.log(`✔ Rent & serve: ${n[0]} fleet machines, ${n[1]} rental contracts, ${n[2]} tax invoices, ${n[3]} service calls, ${n[4]} AMCs`);
}
