/**
 * Demo seed — Phase 3 (make, buy, dispatch, money). Built through the real services:
 * opening stock is a stock adjustment, work orders explode real BOMs, purchase goes
 * indent → RFQ → PO → GRN → bill with a 3-way match, the machine is dispatched on a
 * tax invoice with IRN and e-way bill from the sandbox provider, and receipts, payments
 * and the bank statement post real vouchers. All names are clearly fake ("Demo …").
 */
import type { PrismaClient } from "@prisma/client";
import { saveItem } from "../server/services/masters";
import { saveStockDoc, postStockDoc } from "../server/services/stock";
import { saveBom, saveWorkOrder, workOrdersFromSo, woTransition, issueMaterials, updateJobCard, saveQcInspection, saveTestCertificate, issueTestCertificate, completeWorkOrder, runMrp, indentFromMrp } from "../server/services/make";
import { savePurchaseDoc, submitPurchaseDoc, purchaseAction, convertPurchaseDoc, saveRfqQuotes, awardRfq } from "../server/services/purchases";
import { ensureCoa, postCustomerOpenings, createReceipt, createVendorPayment, createJournal } from "../server/services/accounts";
import { importStatement, confirmMatch } from "../server/services/bank";
import { updateDispatch, generateEwb, recordCommissioning, createCreditNote } from "../server/services/dispatch";
import { convertDoc, submitDoc, decideApproval } from "../server/services/sales-docs";
import { addDays, todayIst } from "../lib/dates";
import type { ServiceCtx } from "../server/services/types";

type Ctx = { company: { id: string }; fyId: string; fyStart: string; branchId: string; users: Record<string, { id: string; name: string }> };

const TODAY = todayIst();
const ago = (n: number) => addDays(TODAY, -n);
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export async function seedMakeBuyMoney(prisma: PrismaClient, c: Ctx) {
  const companyId = c.company.id;
  const as = (u: string): ServiceCtx => ({ companyId, user: c.users[u]!, branchId: c.branchId, fyId: c.fyId });
  const owner = as("owner"), prod = as("production"), stores = as("stores"), purchase = as("purchase"), qc = as("qc"), accounts = as("accounts"), sales = as("sales");
  const mk = <T,>(data: T) => ({ ...data, companyId, createdById: c.users.owner!.id });
  const decideAll = async (docId: string, purchaseDoc = false) => {
    for (const r of await prisma.approvalRequest.findMany({ where: { docId, status: "PENDING" } })) {
      if (purchaseDoc) {
        const { decidePurchaseApproval } = await import("../server/services/purchases");
        await decidePurchaseApproval({ ...owner, roleKey: "owner" }, r.id, true, "Approved (demo)", prisma);
      } else await decideApproval({ ...owner, roleKey: "owner" }, r.id, true, "Approved (demo)");
    }
  };

  // ── Rules, chart of accounts, opening balances ───────────────
  await prisma.approvalRule.createMany({ data: [
    mk({ name: "Dispatch over credit limit", docType: "TI", metric: "CREDIT_LIMIT", threshold: "0", approverRoleKey: "owner" }),
    mk({ name: "Dispatch with invoices overdue > 60 days", docType: "TI", metric: "OVERDUE_DAYS", threshold: "60", approverRoleKey: "owner" }),
    mk({ name: "Sales order with invoices overdue > 60 days", docType: "SO", metric: "OVERDUE_DAYS", threshold: "60", approverRoleKey: "owner" }),
    mk({ name: "Purchase order above ₹5 lakh", docType: "PO", metric: "GRAND_TOTAL", threshold: "500000", approverRoleKey: "owner" }),
  ] });
  await ensureCoa(prisma, companyId);
  await postCustomerOpenings(prisma, owner, c.fyStart);

  // ── Components and sub-assembly items ────────────────────────
  const uom = Object.fromEntries((await prisma.uom.findMany({ where: { companyId } })).map((u) => [u.code, u.id]));
  const tax = Object.fromEntries((await prisma.taxRate.findMany({ where: { companyId } })).map((t) => [t.ratePct.toString(), t.id]));
  const item: Record<string, string> = Object.fromEntries((await prisma.item.findMany({ where: { companyId } })).map((i) => [i.code, i.id]));
  const comps: [string, string, string, string, string, number, number | null][] = [
    // code, name, type, hsn, unit, cost, reorder
    ["RM-MS-SHEET-5", "MS sheet 5 mm (IS 2062)", "RAW", "72085110", "KG", 72, 800],
    ["RM-MS-CHANNEL", "MS channel 100 × 50", "RAW", "72163100", "KG", 68, 400],
    ["RM-SS-PIPE-1", "SS 304 pipe 1\" sch 10", "RAW", "73064000", "MTR", 640, 60],
    ["RM-PAINT-EPOXY", "Epoxy paint, 20 L", "RAW", "32089090", "NOS", 7800, 4],
    ["BO-PUMP-RV-40", "Rotary vane vacuum pump, 40 m³/h", "BOUGHT_OUT", "84141090", "NOS", 98000, 2],
    ["BO-GEAR-PUMP", "Oil gear pump with 3 HP motor", "BOUGHT_OUT", "84136090", "NOS", 26500, 3],
    ["BO-PANEL-STD", "Electrical control panel (standard)", "BOUGHT_OUT", "85371000", "NOS", 68000, 1],
    ["BO-VALVE-SET", "Ball valve set with flanges", "BOUGHT_OUT", "84818090", "SET", 14200, 4],
    ["BO-COND-COIL", "Condenser coil assembly", "BOUGHT_OUT", "84195090", "NOS", 21500, 2],
  ];
  for (const [code, name, type, hsn, unit, cost, reorder] of comps) {
    item[code] = (await saveItem(owner, { code, name, type: type as "RAW", hsnSac: hsn, taxRateId: tax["18"]!, uomId: uom[unit]!, standardCost: String(cost), salePrice: "0", floorPrice: "0", reorderLevel: reorder ? String(reorder) : "" })).id;
  }
  await prisma.item.update({ where: { id: item["SP-HTR-12"]! }, data: { reorderLevel: 6 } });
  await prisma.item.update({ where: { id: item["SP-FLT-01"]! }, data: { reorderLevel: 40 } });
  item["SA-VAC-SKID"] = (await saveItem(owner, { code: "SA-VAC-SKID", name: "Vacuum skid sub-assembly (degassing chamber + pumps)", type: "FINISHED", hsnSac: "84212900", taxRateId: tax["18"]!, uomId: uom.NOS!, standardCost: "0", salePrice: "0", floorPrice: "0" })).id;

  // ── Opening stock (count adjustment at the main store) ───────
  const loc = Object.fromEntries((await prisma.location.findMany({ where: { companyId } })).map((l) => [l.code, l.id]));
  const opening: [string, string][] = [
    ["RM-MS-SHEET-5", "2400"], ["RM-MS-CHANNEL", "900"], ["RM-SS-PIPE-1", "140"], ["RM-PAINT-EPOXY", "9"], ["BO-PUMP-RV-40", "3"], ["BO-PUMP-ROOTS", "1"],
    ["BO-GEAR-PUMP", "4"], ["BO-PANEL-STD", "2"], ["BO-VALVE-SET", "7"], ["BO-COND-COIL", "2"], ["SP-HTR-12", "10"], ["SP-FLT-01", "64"], ["SP-FLT-05", "30"],
    ["SP-GAUGE-VAC", "3"], ["SP-SEAL-KIT", "5"], ["SP-VAC-OIL", "6"], ["CON-FULLER", "40"],
  ];
  const op = await saveStockDoc(stores, { docType: "ADJUST", docDate: c.fyStart, fromLocationId: loc.STORE!, reason: "Opening stock migrated from STERP", lines: opening.map(([code, qty]) => ({ itemId: item[code]!, qty: "0", countedQty: qty })) }, prisma);
  await postStockDoc(owner, op.id, prisma);
  const kit = await saveStockDoc(stores, { docType: "TRANSFER", docDate: ago(12), fromLocationId: loc.STORE!, toLocationId: loc["KIT-01"]!, purpose: "Service van 1 kit top-up", lines: [{ itemId: item["SP-FLT-01"]!, qty: "8" }, { itemId: item["SP-SEAL-KIT"]!, qty: "1" }, { itemId: item["SP-VAC-OIL"]!, qty: "2" }] }, prisma);
  await postStockDoc(stores, kit.id, prisma);

  // ── BOMs (two-level: plant → vacuum skid sub-assembly) ───────
  await saveBom(prod, { itemId: item["SA-VAC-SKID"]!, labourHours: "0", lines: [
    { itemId: item["BO-PUMP-RV-40"]!, qty: "1", stage: "PIPING" }, { itemId: item["BO-COND-COIL"]!, qty: "1", stage: "PIPING" }, { itemId: item["SP-GAUGE-VAC"]!, qty: "1", stage: "ELECTRICAL" }, { itemId: item["RM-MS-SHEET-5"]!, qty: "180", stage: "FABRICATION" },
  ] }, prisma);
  const plantBom = (heaters: string, filters: string, sheet: string, roots: boolean) => [
    { itemId: item["SA-VAC-SKID"]!, qty: "1", stage: "PIPING" },
    ...(roots ? [{ itemId: item["BO-PUMP-ROOTS"]!, qty: "1", stage: "PIPING" }] : []),
    { itemId: item["BO-GEAR-PUMP"]!, qty: "2", stage: "PIPING" }, { itemId: item["BO-PANEL-STD"]!, qty: "1", stage: "ELECTRICAL" }, { itemId: item["BO-VALVE-SET"]!, qty: "2", stage: "PIPING" },
    { itemId: item["SP-HTR-12"]!, qty: heaters, stage: "ELECTRICAL" }, { itemId: item["SP-FLT-01"]!, qty: filters, stage: "PIPING" }, { itemId: item["RM-MS-SHEET-5"]!, qty: sheet, stage: "FABRICATION" },
    { itemId: item["RM-MS-CHANNEL"]!, qty: "220", stage: "FABRICATION" }, { itemId: item["RM-SS-PIPE-1"]!, qty: "24", stage: "PIPING" }, { itemId: item["RM-PAINT-EPOXY"]!, qty: "2", stage: "PAINTING" },
  ];
  await saveBom(prod, { itemId: item["OFP-6000-D-S"]!, labourHours: "160", lines: plantBom("6", "12", "650", true) }, prisma);
  await saveBom(prod, { itemId: item["OFP-2000-S-T"]!, labourHours: "90", lines: plantBom("3", "6", "380", false) }, prisma);
  await saveBom(prod, { itemId: item["OFP-4000-D-T"]!, labourHours: "120", lines: plantBom("4", "8", "520", true) }, prisma);
  // engineering change: a bigger filter housing on the 2000 LPH model
  await saveBom(prod, { itemId: item["OFP-2000-S-T"]!, labourHours: "95", reason: "Customer feedback: filter change interval too short; add one cartridge and more fabrication time.", lines: plantBom("3", "8", "400", false) }, prisma);

  // ── Work order 1: GPTL 6000 LPH (from SO) — built, tested, dispatched ──
  const soGptl = await prisma.salesDoc.findFirstOrThrow({ where: { companyId, docType: "SO", customer: { name: { startsWith: "Demo Gujarat Power" } } } });
  const [wo1] = await workOrdersFromSo(prod, soGptl.id, prisma);
  await woTransition(prod, wo1!.id, "RELEASED", undefined, prisma);
  await issueMaterials(stores, wo1!.id, null, "ISSUE", prisma);
  const vendors = Object.fromEntries((await prisma.vendor.findMany({ where: { companyId } })).map((v) => [v.name, v.id]));
  const cards1 = await prisma.productionJobCard.findMany({ where: { workOrderId: wo1!.id }, orderBy: { seq: "asc" } });
  for (const card of cards1) {
    if (card.outsourced) {
      await updateJobCard(prod, card.id, { vendorId: vendors["Demo Fabricators"]!, challanNo: `JW-${card.seq}41`, sentOn: ago(20 - card.seq), jobWorkCost: card.stage === "PAINTING" ? "18500" : "24000" }, prisma);
      await updateJobCard(prod, card.id, { status: "DONE", receivedOn: ago(16 - card.seq) }, prisma);
    } else {
      await updateJobCard(prod, card.id, { status: "IN_PROGRESS", operatorName: ["Demo Fitter A", "Demo Welder B", "Demo Electrician C", "Demo Tester D"][card.seq % 4] }, prisma);
      await updateJobCard(prod, card.id, { status: "DONE", actualHours: String(Number(card.plannedHours) * (card.stage === "ELECTRICAL" ? 1.25 : 0.95)) }, prisma);
    }
  }
  const ipq = await saveQcInspection(qc, { kind: "IN_PROCESS", workOrderId: wo1!.id, itemName: "Degassing chamber welds" }, prisma);
  await saveQcInspection(qc, { id: ipq.id, kind: "IN_PROCESS", complete: true, checks: [{ param: "Weld quality", spec: "No porosity, full penetration", observed: "DP test clear", ok: true }, { param: "Hydro / leak test", spec: "No leak at 1.5× working pressure", observed: "Held 30 min", ok: true }] }, prisma);
  const fq = await saveQcInspection(qc, { kind: "FINAL", workOrderId: wo1!.id }, prisma);
  await saveQcInspection(qc, { id: fq.id, kind: "FINAL", complete: true, checks: [{ param: "Vacuum hold test", spec: "≤ 1 mbar rise in 30 min", observed: "0.4 mbar rise", ok: true }, { param: "Heater insulation resistance", spec: "> 2 MΩ", observed: "50 MΩ", ok: true }, { param: "Panel interlocks & safety trips", spec: "All functional", observed: "OK", ok: true }, { param: "Paint & finish", spec: "Uniform, DFT ≥ 80 µm", observed: "DFT 95 µm", ok: true }] }, prisma);
  const wo1Full = await prisma.workOrder.findUniqueOrThrow({ where: { id: wo1!.id } });
  const tc1 = await saveTestCertificate(qc, { workOrderId: wo1!.id, serialNo: wo1Full.serialNos[0]!, testDate: ago(3), flowRateLph: "6050", vacuumMbar: "0.6", heaterKw: "72", oilTempC: "60", bdvBeforeKv: "28", bdvAfterKv: "74", moistureBeforePpm: "42", moistureAfterPpm: "6", witnessedBy: "Demo GPTL inspector", tests: [{ name: "Noise level at 1 m", spec: "≤ 85 dB(A)", observed: "78 dB(A)", ok: true }] }, prisma);
  await issueTestCertificate(qc, tc1.id, prisma);
  await completeWorkOrder(prod, wo1!.id, prisma);

  // Dispatch: SO → tax invoice (stock out of FG, voucher, IRN), e-way bill, commissioning
  const ti = await convertDoc(sales, soGptl.id, "TI");
  await updateDispatch(sales, ti.id, { transportMode: "ROAD", transporterName: "Demo Roadways", transporterGstin: "24AAACD0000A1Z5", vehicleNo: "GJ06AB1234", lrNo: "LR-55120", lrDate: TODAY, distanceKm: 18, packages: [
    { no: 1, description: "Filtration plant on skid (main unit)", dimensions: "3200 × 1600 × 2100 mm", grossKg: "3150", netKg: "3000" },
    { no: 2, description: "Control panel and accessories box", dimensions: "1200 × 800 × 900 mm", grossKg: "240", netKg: "210" },
    { no: 3, description: "Hose set and spares (wooden box)", dimensions: "1500 × 600 × 600 mm", grossKg: "120", netKg: "95" },
  ] }, prisma);
  await submitDoc(sales, ti.id, prisma);
  await decideAll(ti.id);
  await generateEwb(sales, ti.id, prisma);
  await recordCommissioning(sales, ti.id, { date: TODAY, by: "Demo Service Engineer", notes: "Plant commissioned at Jambuva substation; trial run 4 h, BDV 72 kV achieved." }, prisma);

  // ── Work order 2: Karnataka 2 × 2000 LPH — in production ─────
  const soKa = await prisma.salesDoc.findFirstOrThrow({ where: { companyId, docType: "SO", customer: { name: { startsWith: "Demo Karnataka" } } } });
  const [wo2] = await workOrdersFromSo(prod, soKa.id, prisma);
  await woTransition(prod, wo2!.id, "RELEASED", undefined, prisma);
  const bom2 = await prisma.orderBomLine.findMany({ where: { workOrderId: wo2!.id } });
  const fab = bom2.filter((l) => ["RM-MS-SHEET-5", "RM-MS-CHANNEL", "RM-SS-PIPE-1"].some((code) => item[code] === l.itemId));
  await issueMaterials(stores, wo2!.id, fab.map((l) => ({ lineId: l.id, qty: l.requiredQty.toString() })), "ISSUE", prisma);
  const cards2 = await prisma.productionJobCard.findMany({ where: { workOrderId: wo2!.id }, orderBy: { seq: "asc" } });
  await updateJobCard(prod, cards2[0]!.id, { status: "IN_PROGRESS", operatorName: "Demo Welder B" }, prisma);
  await updateJobCard(prod, cards2[0]!.id, { status: "DONE", actualHours: "41" }, prisma);
  await updateJobCard(prod, cards2[1]!.id, { vendorId: vendors["Demo Fabricators"]!, challanNo: "JW-2207", sentOn: ago(2) }, prisma);
  await updateJobCard(prod, cards2[2]!.id, { status: "IN_PROGRESS", operatorName: "Demo Fitter A", actualHours: "12" }, prisma);
  await prisma.workOrder.update({ where: { id: wo2!.id }, data: { dueDate: new Date(`${ago(-24)}T00:00:00Z`) } });

  // ── Work order 3: stock build 4000 LPH (draft) + a late one ──
  await saveWorkOrder(prod, { docDate: TODAY, itemId: item["OFP-4000-D-T"]!, qty: "1", dueDate: ago(-45), priority: "LOW", notes: "Stock build for expected repeat orders" }, prisma);

  // ── MRP → indent → RFQ → award → PO → GRN → bill → payment ──
  const shortages = await runMrp(companyId);
  const picks = shortages.filter((s) => Number(s.suggest) > 0).map((s) => ({ itemId: s.itemId, qty: s.suggest }));
  const ind = await indentFromMrp(prod, picks, prisma);
  await submitPurchaseDoc(prod, ind.id, prisma);
  const indLines = await prisma.purchaseDocLine.findMany({ where: { docId: ind.id }, orderBy: { lineNo: "asc" } });
  const elec = indLines.filter((l) => [item["SP-HTR-12"], item["BO-PANEL-STD"], item["BO-COND-COIL"]].includes(l.itemId ?? ""));
  const rest = indLines.filter((l) => !elec.includes(l));
  // electrical items: RFQ to two vendors, compare, award
  if (elec.length) {
    const rfq = await convertPurchaseDoc(purchase, ind.id, "RFQ", { selection: elec.map((l) => ({ lineId: l.id, qty: l.qty.toString() })), rfqVendorIds: [vendors["Demo Heaters & Controls"]!, vendors["Demo Instruments Ltd"]!] }, prisma);
    await submitPurchaseDoc(purchase, rfq.id, prisma);
    const rfqLines = await prisma.purchaseDocLine.findMany({ where: { docId: rfq.id }, include: { item: true } });
    const quotes = rfqLines.flatMap((l) => {
      const base = Number(l.item?.standardCost ?? 1000);
      return [{ vendorId: vendors["Demo Heaters & Controls"]!, lineId: l.id, rate: (base * 0.97).toFixed(2), leadDays: 10 }, { vendorId: vendors["Demo Instruments Ltd"]!, lineId: l.id, rate: (base * 1.04).toFixed(2), leadDays: 6 }];
    });
    await saveRfqQuotes(purchase, rfq.id, quotes, prisma);
    const [po1] = await awardRfq(purchase, rfq.id, rfqLines.map((l) => ({ lineId: l.id, vendorId: vendors["Demo Heaters & Controls"]! })), prisma);
    await submitPurchaseDoc(purchase, po1!.id, prisma);
    await decideAll(po1!.id, true);
    await purchaseAction(purchase, po1!.id, "markSent", undefined, prisma);
    // goods received in full; bill booked at the PO rate (match OK) and paid with TDS nil
    const grn1 = await convertPurchaseDoc(stores, po1!.id, "GRN", {}, prisma);
    await prisma.purchaseDoc.update({ where: { id: grn1.id }, data: { challanNo: "DHC/DC/1182", vehicleNo: "GJ06XY4411", docDate: new Date(`${ago(6)}T00:00:00Z`) } });
    await submitPurchaseDoc(stores, grn1.id, prisma);
    for (const q of await prisma.qcInspection.findMany({ where: { purchaseDocId: grn1.id } })) await saveQcInspection(qc, { id: q.id, kind: "INCOMING", complete: true }, prisma);
    const bill1 = await convertPurchaseDoc(accounts, grn1.id, "BILL", {}, prisma);
    await prisma.purchaseDoc.update({ where: { id: bill1.id }, data: { vendorInvoiceNo: "DHC/26/0931", vendorInvoiceDate: new Date(`${ago(5)}T00:00:00Z`), dueDate: new Date(`${ago(-40)}T00:00:00Z`) } });
    await submitPurchaseDoc(accounts, bill1.id, prisma);
  }
  // other items straight to a PO with the usual vendor; partial receipt with a rejection
  if (rest.length) {
    const po2 = await convertPurchaseDoc(purchase, ind.id, "PO", { selection: rest.map((l) => ({ lineId: l.id, qty: l.qty.toString() })), vendorId: vendors["Demo Vacuum Pumps Pvt Ltd"]! }, prisma);
    await submitPurchaseDoc(purchase, po2.id, prisma);
    await decideAll(po2.id, true);
    await purchaseAction(purchase, po2.id, "markSent", undefined, prisma);
    const po2Lines = await prisma.purchaseDocLine.findMany({ where: { docId: po2.id }, orderBy: { lineNo: "asc" } });
    const first = po2Lines.find((l) => l.uomCode === "NOS" && Number(l.qty) >= 2) ?? po2Lines[0]!;
    const grn2 = await convertPurchaseDoc(stores, po2.id, "GRN", { selection: [{ lineId: first.id, qty: first.qty.toString() }] }, prisma);
    await prisma.purchaseDoc.update({ where: { id: grn2.id }, data: { challanNo: "DVP/DC/3310" } });
    await submitPurchaseDoc(stores, grn2.id, prisma);
    const q2 = await prisma.qcInspection.findFirst({ where: { purchaseDocId: grn2.id } });
    if (q2 && Number(q2.qtyInspected) >= 2) await saveQcInspection(qc, { id: q2.id, kind: "INCOMING", complete: true, qtyRejected: "1", result: "CONDITIONAL", remarks: "One unit with damaged flange — returned to vendor for replacement.", checks: [{ param: "Visual / damage", spec: "No dents, rust or damage", observed: "1 flange dented", ok: false }, { param: "Make & model", spec: "As per PO", observed: "OK", ok: true }] }, prisma);
    // bill with a higher rate than the PO → 3-way match mismatch, waiting for accounts
    const bill2 = await convertPurchaseDoc(accounts, grn2.id, "BILL", { rates: Object.fromEntries((await prisma.purchaseDocLine.findMany({ where: { docId: grn2.id } })).map((l) => [l.id, (Number(first.rate) * 1.06).toFixed(2)])) }, prisma);
    await prisma.purchaseDoc.update({ where: { id: bill2.id }, data: { vendorInvoiceNo: "DVP/2026/4417", vendorInvoiceDate: new Date(`${ago(1)}T00:00:00Z`) } });
    await submitPurchaseDoc(accounts, bill2.id, prisma);
  }

  // Job work bill (194C TDS) for the outsourced machining and painting, paid
  const jw = await savePurchaseDoc(accounts, { docType: "BILL", docDate: ago(10), vendorId: vendors["Demo Fabricators"]!, vendorInvoiceNo: "DF/JW/0207", vendorInvoiceDate: ago(10), costCentre: "MFG", rfqVendorIds: [], source: "MANUAL", lines: [
    { description: "Job work: machining of degassing chamber flanges (WO GPTL plant)", hsnSac: "998898", uomCode: "LOT", qty: "1", rate: "24000", taxRatePct: "18" },
    { description: "Job work: blasting and epoxy painting of skid", hsnSac: "998898", uomCode: "LOT", qty: "1", rate: "18500", taxRatePct: "18" },
  ] }, prisma);
  await submitPurchaseDoc(accounts, jw.id, prisma);
  const bank = await prisma.ledgerAccount.findFirstOrThrow({ where: { companyId, kind: "BANK" }, orderBy: { code: "asc" } });
  const cash = await prisma.ledgerAccount.findFirstOrThrow({ where: { companyId, kind: "CASH" } });
  const jwBill = await prisma.purchaseDoc.findUniqueOrThrow({ where: { id: jw.id } });
  const pay1 = await createVendorPayment(accounts, { vendorId: vendors["Demo Fabricators"]!, date: ago(2), amount: jwBill.netPayable.toString(), mode: "NEFT", bankAccountId: bank.id, reference: "NEFT-DF-88231", allocations: [{ billId: jw.id, amount: jwBill.netPayable.toString() }] }, prisma);

  // A non-returnable gate pass and an overdue returnable one (pump sent for repair)
  const gp = await saveStockDoc(stores, { docType: "GATEPASS", docDate: ago(18), vendorId: vendors["Demo Vacuum Pumps Pvt Ltd"]!, partyName: "Demo Vacuum Pumps Pvt Ltd", returnable: true, expectedReturn: ago(4), purpose: "Rotary vane pump sent for overhaul", vehicleNo: "GJ06TT0909", lines: [{ itemId: item["BO-PUMP-RV-40"]!, qty: "1", serialNo: "RV40-7781", note: "Old pump from rental fleet" }] }, prisma);
  await prisma.stockDoc.update({ where: { id: gp.id }, data: { status: "POSTED", postedAt: new Date(), postedByName: c.users.stores!.name } });

  // ── Receipts, credit note, journals, bank statement ──────────
  const cust = Object.fromEntries((await prisma.customer.findMany({ where: { companyId } })).map((x) => [x.name, x.id]));
  const tiDoc = await prisma.salesDoc.findUniqueOrThrow({ where: { id: ti.id } });
  const advance = (Number(tiDoc.grandTotal) * 0.3).toFixed(2);
  const r1 = await createReceipt(accounts, { customerId: cust["Demo Gujarat Power Transmission Ltd"]!, date: ago(1), amount: advance, mode: "RTGS", bankAccountId: bank.id, reference: "UTR GPTL0098812", allocations: [{ invoiceId: ti.id, amount: advance }] }, prisma);
  // oldest open invoices of a rental customer, FIFO, with TDS deducted by the customer
  const rentalInv = await prisma.salesDoc.findFirst({ where: { companyId, docType: "TI", kind: "RENTAL", status: { in: ["APPROVED", "SENT"] } }, orderBy: { docDate: "asc" } });
  let r2: { docNo: string; amount: unknown } | null = null;
  if (rentalInv) {
    // the customer deducts 2% TDS (194I) on the rent and pays the rest
    const tds = Math.round(Number(rentalInv.taxableTotal) * 0.02).toFixed(2);
    r2 = await createReceipt(accounts, { customerId: rentalInv.customerId, date: ago(4), amount: (Number(rentalInv.grandTotal) - Number(tds)).toFixed(2), tdsAmount: tds, mode: "NEFT", bankAccountId: bank.id, reference: "NEFT RENT 55102" }, prisma);
  }
  // credit note: rate difference agreed on a service invoice
  const svcInv = await prisma.salesDoc.findFirst({ where: { companyId, docType: "TI", kind: "SERVICE", status: { in: ["APPROVED", "SENT"] } }, include: { lines: true }, orderBy: { docDate: "asc" } });
  if (svcInv) {
    const l = svcInv.lines[0]!;
    await createCreditNote(accounts, { invoiceId: svcInv.id, docDate: TODAY, reason: "Rate difference: agreed rate per kL revised after site measurement.", lines: [{ lineId: l.id, qty: l.qty.toString(), rate: (Number(l.rate) * 0.08).toFixed(2) }] }, prisma);
  }
  await createJournal(accounts, { voucherType: "CONTRA", date: ago(9), narration: "Cash withdrawn for site imprest", lines: [{ accountId: cash.id, debit: "25000.00", credit: "0.00" }, { accountId: bank.id, debit: "0.00", credit: "25000.00" }] }, prisma);
  const charges = await prisma.ledgerAccount.findFirstOrThrow({ where: { companyId, kind: "BANK_CHARGES" } });
  const jv = await createJournal(accounts, { voucherType: "JOURNAL", date: ago(3), narration: "Bank charges for RTGS and statement, November", lines: [{ accountId: charges.id, debit: "354.00", credit: "0.00", costCentre: "ADMIN" }, { accountId: bank.id, debit: "0.00", credit: "354.00" }] }, prisma);

  const csv: unknown[][] = [
    ["Demo Bank of India — account statement (demo)"],
    ["Txn Date", "Narration", "Chq/Ref No", "Withdrawal (Dr)", "Deposit (Cr)", "Balance"],
    [dmy(ago(9)), "ATM/CASH WDL MAKARPURA", "CW0099", "25,000.00", "", "18,40,120.00"],
    [dmy(ago(4)), `NEFT CR-${rentalInv ? "RENTAL CUSTOMER" : "CUSTOMER"}-NEFT RENT 55102`, "NEFT RENT 55102", "", r2 ? Number(r2.amount).toFixed(2) : "1000.00", "19,90,000.00"],
    [dmy(ago(3)), "CHARGES RTGS/STMT", "", "354.00", "", "19,89,646.00"],
    [dmy(ago(2)), "NEFT DR-DEMO FABRICATORS-NEFT-DF-88231", "NEFT-DF-88231", Number(jwBill.netPayable).toFixed(2), "", "19,40,000.00"],
    [dmy(ago(1)), "RTGS CR-DEMO GUJARAT POWER TRANSMISSION-UTR GPTL0098812", "GPTL0098812", "", advance, "27,60,000.00"],
    [dmy(ago(1)), "UPI/CR/DEMO STEEL WORKS/ADVANCE", "UPI-77102", "", "50,000.00", "28,10,000.00"],
  ];
  const st = await importStatement(accounts, { accountId: bank.id, fileName: `demo-statement-${TODAY.slice(0, 7)}.csv`, rows: csv }, prisma);
  // confirm the suggestions except the last one (left for the user to review)
  const sugg = await prisma.bankStatementLine.findMany({ where: { statementId: st.id, status: "SUGGESTED" }, orderBy: { lineNo: "asc" } });
  for (const s of sugg.slice(0, -1)) await confirmMatch(accounts, s.id, s.journalLineId, prisma);
  void jv; void pay1; void r1;

  const counts = await Promise.all([prisma.workOrder.count(), prisma.purchaseDoc.count(), prisma.stockLedger.count(), prisma.journalEntry.count(), prisma.bankStatementLine.count()]);
  console.log(`✔ Make/Buy/Money: ${counts[0]} work orders, ${counts[1]} purchase docs, ${counts[2]} stock movements, ${counts[3]} vouchers, ${counts[4]} bank lines`);
}
