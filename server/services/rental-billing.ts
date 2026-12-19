import Decimal from "decimal.js";
import { prisma } from "../db";
import { writeAudit } from "../audit";
import { asIso, minIso, monthLabel, todayIst } from "@/lib/dates";
import { planInvoice, type Basis, type BillableLine, type InvoicePlan } from "@/lib/rental-billing";
import { saveSalesDoc, submitDoc } from "./sales-docs";
import { linkDocs } from "./chain";
import { notifyRole } from "./notify";
import { BusinessError, type ServiceCtx, type Tx } from "./types";

const toDate = (s: string) => new Date(`${s}T00:00:00Z`);

export async function contractPlan(tx: Tx, contractId: string, periodFrom: string, periodTo: string, asOf: string) {
  const c = await tx.rentalContract.findUniqueOrThrow({ where: { id: contractId }, include: { lines: { include: { machine: true }, orderBy: { lineNo: "asc" } }, damages: { where: { status: "ASSESSED" }, include: {} } } });
  const lines: BillableLine[] = c.lines.map((l) => ({
    id: l.id, description: l.description, machineLabel: `${l.machine.code} (Sr. ${l.machine.serialNo})`, rate: l.rate.toString(), hsnSac: l.hsnSac, taxRatePct: l.taxRatePct.toString(),
    status: l.status, dispatchedAt: asIso(l.dispatchedAt), returnedAt: asIso(l.returnedAt), billedUpTo: asIso(l.billedUpTo), minChargeBilled: l.minChargeBilled,
  }));
  const machineOf = new Map(c.lines.map((l) => [l.id, l.machine.code]));
  // a damage is billed in the period that contains its return (or any later period)
  const challanDates = new Map((await tx.rentalChallan.findMany({ where: { id: { in: c.damages.map((d) => d.challanId).filter((x): x is string => !!x) } }, select: { id: true, docDate: true } })).map((ch) => [ch.id, asIso(ch.docDate)!]));
  const damages = c.damages.filter((d) => (d.challanId ? challanDates.get(d.challanId)! : asIso(d.createdAt)!) <= periodTo);
  const plan = planInvoice(
    { basis: c.billingBasis as Basis, minDays: c.minDays, transportCharges: c.transportCharges.toString(), transportBilled: c.transportBilled, operatorRequired: c.operatorRequired, operatorDayRate: c.operatorDayRate.toString() },
    lines,
    damages.map((d) => ({ id: d.id, description: d.description, chargeAmount: d.chargeAmount.toString(), machineLabel: machineOf.get(d.contractLineId) ?? "" })),
    periodFrom, periodTo, asOf,
  );
  return { contract: c, plan };
}

export type RunPreviewRow = { contractId: string; docNo: string; customerName: string; siteCity: string; status: string; plan: InvoicePlan; draftExists: boolean };

/** What a run for the period would bill, per contract (nothing is saved). */
export async function previewRun(companyId: string, periodFrom: string, periodTo: string, asOf = todayIst()): Promise<RunPreviewRow[]> {
  const contracts = await prisma.rentalContract.findMany({ where: { companyId, status: { in: ["ACTIVE", "CONFIRMED", "CLOSED"] } }, select: { id: true, status: true }, orderBy: { docNo: "asc" } });
  const out: RunPreviewRow[] = [];
  for (const k of contracts) {
    const { contract, plan } = await contractPlan(prisma, k.id, periodFrom, periodTo, asOf);
    if (!plan.lines.length) continue;
    const draftExists = (await prisma.salesDoc.count({ where: { rentalContractId: k.id, docType: "TI", status: "DRAFT" } })) > 0;
    out.push({ contractId: k.id, docNo: contract.docNo, customerName: contract.customerName, siteCity: (contract.siteAddress as { city?: string }).city ?? "", status: contract.status, plan, draftExists });
  }
  return out;
}

/**
 * Create invoice drafts for the period (business rule 3). Each contract is billed in its own
 * transaction with the contract row locked, and the plan is recomputed inside the lock, so
 * two runs can never bill the same days twice.
 */
export async function generateRun(ctx: ServiceCtx, opts: { periodFrom: string; periodTo: string; contractIds?: string[]; trigger?: "MANUAL" | "SCHEDULED"; asOf?: string }) {
  const asOf = opts.asOf ?? todayIst();
  if (opts.periodFrom > asOf) throw new BusinessError("This period has not started yet; rent is billed for days already passed.");
  const candidates = await prisma.rentalContract.findMany({ where: { companyId: ctx.companyId, status: { in: ["ACTIVE", "CONFIRMED", "CLOSED"] }, ...(opts.contractIds ? { id: { in: opts.contractIds } } : {}) }, select: { id: true } });
  const created: { id: string; docNo: string; contractNo: string; total: string }[] = [];
  const skipped: { contractNo: string; reason: string }[] = [];
  for (const k of candidates) {
    try {
      const res = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM "RentalContract" WHERE id = ${k.id} FOR UPDATE`;
        const { contract: c, plan } = await contractPlan(tx, k.id, opts.periodFrom, opts.periodTo, asOf);
        if (!plan.lines.length) return null;
        const docDate = minIso(opts.periodTo, asOf);
        const ref = `Rental ${monthLabel(opts.periodFrom)} · ${c.docNo}`;
        const doc = await saveSalesDoc(ctx, {
          docType: "TI", kind: "RENTAL", docDate, customerId: c.customerId, billingAddressId: c.billingAddressId, shippingAddressId: c.siteAddressId, contactId: c.contactId,
          reverseCharge: false, customerPoNo: c.customerPoNo ?? "", customerPoDate: asIso(c.customerPoDate) ?? "", subject: `Rental charges ${monthLabel(opts.periodFrom)} — contract ${c.docNo}`,
          paymentTerms: "Payable within 15 days of invoice.", deliveryTerms: "", warrantyTerms: "", otherTerms: c.terms ?? "", notes: "", internalNotes: ref,
          lines: plan.lines.map((l) => ({
            itemId: null, description: l.description, hsnSac: l.hsnSac, uomCode: l.uomCode, qty: l.qty, rate: l.rate, discountPct: "0", taxRatePct: l.taxRatePct,
            rentalLineId: l.rentalLineId, periodFrom: l.periodFrom ?? "", periodTo: l.periodTo ?? "", billingNote: l.billingNote, chargeKind: l.kind,
          })),
        }, tx);
        await tx.salesDoc.update({ where: { id: doc.id }, data: { rentalContractId: c.id, periodFrom: toDate(opts.periodFrom), periodTo: toDate(opts.periodTo), billingRef: ref } });
        for (const [lineId, upTo] of Object.entries(plan.billedUpTo)) await tx.rentalContractLine.update({ where: { id: lineId }, data: { billedUpTo: toDate(upTo) } });
        if (plan.minChargeLineIds.length) await tx.rentalContractLine.updateMany({ where: { id: { in: plan.minChargeLineIds } }, data: { minChargeBilled: true } });
        if (plan.billsTransport) await tx.rentalContract.update({ where: { id: c.id }, data: { transportBilled: true } });
        if (plan.damageIds.length) await tx.damageAssessment.updateMany({ where: { id: { in: plan.damageIds } }, data: { status: "BILLED", invoiceId: doc.id } });
        await linkDocs(tx, ctx.companyId, { type: "RC", id: c.id, no: c.docNo }, { type: "TI", id: doc.id, no: doc.docNo });
        return { id: doc.id, docNo: doc.docNo, contractNo: c.docNo, total: doc.grandTotal.toString() };
      }, { timeout: 30000 });
      if (res) created.push(res);
    } catch (e) {
      const c = await prisma.rentalContract.findUnique({ where: { id: k.id }, select: { docNo: true } });
      skipped.push({ contractNo: c?.docNo ?? k.id, reason: e instanceof Error ? e.message : "Failed" });
    }
  }
  const total = created.reduce((s, x) => s.add(x.total), new Decimal(0));
  const run = await prisma.rentalInvoiceRun.create({ data: { companyId: ctx.companyId, periodFrom: toDate(opts.periodFrom), periodTo: toDate(opts.periodTo), trigger: opts.trigger ?? "MANUAL", byName: ctx.user?.name ?? "Scheduler", invoices: created.length, totalValue: total.toFixed(2), skipped } });
  if (created.length) await notifyRole(prisma, ctx.companyId, ["rental_manager", "accounts"], { title: `${created.length} rental invoice draft${created.length > 1 ? "s" : ""} for ${monthLabel(opts.periodFrom)}`, body: "Review and post them on Rental invoicing.", href: "/rent/billing", kind: "info" });
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "RentalInvoiceRun", entityId: run.id, label: `Rental invoicing ${monthLabel(opts.periodFrom)}`, after: { invoices: created.length, total: total.toFixed(2), skipped: skipped.length } });
  return { runId: run.id, created, skipped, total: total.toFixed(2) };
}

/** Post (approve) rental invoice drafts in one go. */
export async function postDrafts(ctx: ServiceCtx, ids: string[]) {
  let posted = 0;
  for (const id of ids) {
    const d = await prisma.salesDoc.findFirst({ where: { id, companyId: ctx.companyId, docType: "TI", status: "DRAFT" } });
    if (!d) continue;
    await prisma.$transaction((tx) => submitDoc(ctx, id, tx), { timeout: 20000 });
    posted++;
  }
  return posted;
}
