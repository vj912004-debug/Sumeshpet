import Decimal from "decimal.js";
import { prisma } from "../db";
import { writeAudit } from "../audit";
import { nextDocNo } from "../number-series";
import { addDays, asIso, todayIst } from "@/lib/dates";
import { isInterState, placeOfSupply } from "@/lib/tax";
import { BUSINESS_CONFIG } from "@/lib/config";
import { billingPeriods, renewalDue, renewalPeriod, scheduleVisits, type BillingFrequency } from "@/lib/amc";
import { assertTransition } from "@/lib/rent-serve";
import { amcSchema, type AmcInput } from "@/lib/schemas/serve";
import { linkDocs } from "./chain";
import { notifyRole, clearNotifications } from "./notify";
import { saveSalesDoc } from "./sales-docs";
import { saveCall } from "./service-calls";
import { BusinessError, emptyToNull, type ServiceCtx, type Tx } from "./types";

const toDate = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);
type Addr = { label: string; line1: string; line2: string | null; city: string; state: string; stateCode: string; pincode: string; gstin: string | null };
const snap = (a: Addr) => ({ label: a.label, line1: a.line1, line2: a.line2, city: a.city, state: a.state, stateCode: a.stateCode, pincode: a.pincode, gstin: a.gstin });

async function loadAmc(tx: Tx, ctx: { companyId: string }, id: string) {
  const a = await tx.amcContract.findFirst({ where: { id, companyId: ctx.companyId }, include: { equipment: { include: { equipment: true } }, visits: { orderBy: { seq: "asc" } } } });
  if (!a) throw new BusinessError("AMC not found.");
  return a;
}

export async function saveAmc(ctx: ServiceCtx, input: AmcInput, tx: Tx = prisma) {
  const d = amcSchema.parse(input);
  const customer = await tx.customer.findFirst({ where: { id: d.customerId, companyId: ctx.companyId }, include: { addresses: true } });
  if (!customer) throw new BusinessError("Customer not found.", { fieldErrors: { customerId: "Pick a customer" } });
  const billing = customer.addresses.find((a) => a.id === d.billingAddressId && a.kind !== "SITE");
  if (!billing) throw new BusinessError("Pick a billing address of this customer.", { fieldErrors: { billingAddressId: "Not a billing address" } });
  const site = customer.addresses.find((a) => a.id === d.siteAddressId);
  if (!site) throw new BusinessError("Pick the site of this customer.", { fieldErrors: { siteAddressId: "Not an address of this customer" } });
  if (d.equipmentIds.length) {
    const n = await tx.customerEquipment.count({ where: { id: { in: d.equipmentIds }, customerId: customer.id } });
    if (n !== d.equipmentIds.length) throw new BusinessError("Pick equipment of this customer.", { fieldErrors: { equipmentIds: "Not this customer's equipment" } });
  }
  const company = await tx.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { stateCode: true } });
  const pos = placeOfSupply({ kind: "SERVICE", billingStateCode: billing.stateCode, shippingStateCode: site.stateCode, servicePosRule: BUSINESS_CONFIG.servicePosRule });
  const data = {
    docDate: toDate(d.docDate)!, customerId: customer.id, billingAddressId: billing.id, siteAddressId: site.id, customerName: customer.name, billingGstin: billing.gstin,
    billingAddress: snap(billing), siteAddress: snap(site), placeOfSupply: pos, isInterState: isInterState(company.stateCode, pos), customerPoNo: emptyToNull(d.customerPoNo),
    startDate: toDate(d.startDate)!, endDate: toDate(d.endDate)!, visitsPerYear: d.visitsPerYear, scope: d.scope, value: d.value, taxRatePct: d.taxRatePct,
    billingFrequency: d.billingFrequency, responseHours: d.responseHours, sourceQuoteId: d.sourceQuoteId || null, renewedFromId: d.renewedFromId || null,
  };
  if (d.id) {
    const before = await loadAmc(tx, ctx, d.id);
    if (before.status !== "DRAFT") throw new BusinessError("Only draft AMCs can be edited.");
    await tx.amcEquipment.deleteMany({ where: { contractId: d.id } });
    const after = await tx.amcContract.update({ where: { id: d.id }, data: { ...data, updatedById: ctx.user?.id, equipment: { create: d.equipmentIds.map((equipmentId) => ({ equipmentId })) } } });
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "update", entity: "AmcContract", entityId: after.id, label: `AMC ${after.docNo}`, before: { value: before.value.toString(), start: asIso(before.startDate), end: asIso(before.endDate) }, after: { value: d.value, start: d.startDate, end: d.endDate } }, tx);
    return after;
  }
  const docNo = await nextDocNo({ companyId: ctx.companyId, docType: "AMC", fyId: ctx.fyId }, tx);
  const amc = await tx.amcContract.create({ data: { ...data, docNo, companyId: ctx.companyId, branchId: ctx.branchId, fyId: ctx.fyId, createdById: ctx.user?.id, equipment: { create: d.equipmentIds.map((equipmentId) => ({ equipmentId })) } } });
  if (d.sourceQuoteId) {
    const q = await tx.salesDoc.findUnique({ where: { id: d.sourceQuoteId } });
    if (q) await linkDocs(tx, ctx.companyId, { type: "QTN", id: q.id, no: q.docNo }, { type: "AMC", id: amc.id, no: docNo });
  }
  await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "create", entity: "AmcContract", entityId: amc.id, label: `AMC ${docNo}`, after: { customer: customer.name, value: d.value, start: d.startDate, end: d.endDate, visits: d.visitsPerYear } }, tx);
  return amc;
}

/** An approved SERVICE quotation becomes a one-year draft AMC. */
export async function amcFromQuote(ctx: ServiceCtx, quoteId: string) {
  return prisma.$transaction(async (tx) => {
    const q = await tx.salesDoc.findFirst({ where: { id: quoteId, companyId: ctx.companyId }, include: { lines: true } });
    if (!q || q.kind !== "SERVICE") throw new BusinessError("Only service quotations become AMCs.");
    if (!["APPROVED", "SENT", "PARTIALLY_CONVERTED"].includes(q.status)) throw new BusinessError("Approve the quotation first.");
    const renewing = await tx.amcContract.findFirst({ where: { renewalQuoteId: q.id, companyId: ctx.companyId } });
    const period = renewing ? renewalPeriod(asIso(renewing.startDate)!, asIso(renewing.endDate)!) : { start: todayIst(), end: addDays(todayIst(), 364) };
    const amc = await saveAmc(ctx, {
      docDate: todayIst(), customerId: q.customerId, billingAddressId: q.billingAddressId ?? "", siteAddressId: q.shippingAddressId ?? q.billingAddressId ?? "",
      customerPoNo: q.customerPoNo ?? "", startDate: period.start, endDate: period.end, visitsPerYear: renewing?.visitsPerYear ?? 4,
      scope: renewing?.scope ?? (q.lines.map((l) => l.description).join("\n").padEnd(10, ".")), value: q.taxableTotal.toString(), taxRatePct: renewing?.taxRatePct.toString() ?? "18",
      billingFrequency: (renewing?.billingFrequency as BillingFrequency) ?? "QUARTERLY", responseHours: renewing?.responseHours ?? 24,
      equipmentIds: renewing ? (await tx.amcEquipment.findMany({ where: { contractId: renewing.id } })).map((e) => e.equipmentId) : [],
      sourceQuoteId: q.id, renewedFromId: renewing?.id ?? null,
    }, tx);
    await tx.salesDoc.update({ where: { id: q.id }, data: { status: "CONVERTED" } });
    return amc;
  }, { timeout: 20000 });
}

export async function activateAmc(ctx: ServiceCtx, id: string) {
  return prisma.$transaction(async (tx) => {
    const a = await loadAmc(tx, ctx, id);
    assertTransition("amc", a.status, "ACTIVE");
    if (!a.equipment.length) throw new BusinessError("Add the covered equipment before activating.");
    const dates = scheduleVisits(asIso(a.startDate)!, asIso(a.endDate)!, a.visitsPerYear);
    await tx.amcVisit.createMany({ data: dates.map((dueDate, i) => ({ contractId: a.id, seq: i + 1, dueDate: toDate(dueDate)! })) });
    await tx.amcContract.update({ where: { id }, data: { status: "ACTIVE", activatedAt: new Date(), updatedById: ctx.user?.id } });
    if (a.renewedFromId) {
      const old = await tx.amcContract.findUnique({ where: { id: a.renewedFromId } });
      if (old && ["ACTIVE", "EXPIRED"].includes(old.status)) {
        await tx.amcContract.update({ where: { id: old.id }, data: { status: "RENEWED" } });
        await linkDocs(tx, ctx.companyId, { type: "AMC", id: old.id, no: old.docNo }, { type: "AMC", id: a.id, no: a.docNo });
        await clearNotifications(tx, old.id);
      }
    }
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "status", entity: "AmcContract", entityId: id, label: `AMC ${a.docNo}`, before: { status: a.status }, after: { status: "ACTIVE", visits: dates.join(", ") } }, tx);
  });
}

export async function cancelAmc(ctx: ServiceCtx, id: string, reason: string) {
  if (!reason?.trim()) throw new BusinessError("Give a reason for cancelling.");
  return prisma.$transaction(async (tx) => {
    const a = await loadAmc(tx, ctx, id);
    assertTransition("amc", a.status, "CANCELLED");
    await tx.amcVisit.updateMany({ where: { contractId: id, status: "SCHEDULED" }, data: { status: "CANCELLED" } });
    await tx.amcContract.update({ where: { id }, data: { status: "CANCELLED", cancelledReason: reason.trim(), updatedById: ctx.user?.id } });
    await clearNotifications(tx, id);
    await writeAudit({ companyId: ctx.companyId, user: ctx.user, action: "cancel", entity: "AmcContract", entityId: id, label: `AMC ${a.docNo}`, before: { status: a.status }, after: { status: "CANCELLED", reason } }, tx);
  });
}

/** Billing schedule with what has been invoiced (by billingRef "AMC:<id>:<seq>"). */
export async function amcBillingStatus(tx: Tx, amcId: string) {
  const a = await tx.amcContract.findUniqueOrThrow({ where: { id: amcId } });
  const periods = billingPeriods(asIso(a.startDate)!, asIso(a.endDate)!, a.billingFrequency as BillingFrequency, a.value.toString());
  const invoices = await tx.salesDoc.findMany({ where: { amcContractId: amcId, docType: "TI", status: { not: "CANCELLED" } }, select: { id: true, docNo: true, status: true, billingRef: true, grandTotal: true } });
  return periods.map((p) => ({ ...p, invoice: invoices.find((i) => i.billingRef === `AMC:${amcId}:${p.seq}`) ?? null }));
}

/** Draft the service invoice for one AMC billing period. */
export async function billAmcPeriod(ctx: ServiceCtx, amcId: string, seq: number, tx?: Tx) {
  const run = async (t: Tx) => {
    const a = await loadAmc(t, ctx, amcId);
    if (!["ACTIVE", "EXPIRED", "RENEWED"].includes(a.status)) throw new BusinessError("Activate the AMC before billing.");
    const p = (await amcBillingStatus(t, amcId)).find((x) => x.seq === seq);
    if (!p) throw new BusinessError("No such billing period.");
    if (p.invoice) throw new BusinessError(`Period ${seq} is already billed on ${p.invoice.docNo}.`);
    const item = await t.item.findFirst({ where: { companyId: ctx.companyId, code: "SRV-AMC" }, include: { uom: true } });
    const fmt = (s: string) => s.split("-").reverse().join("-");
    const inv = await saveSalesDoc(ctx, {
      docType: "TI", kind: "SERVICE", docDate: todayIst(), customerId: a.customerId, billingAddressId: a.billingAddressId, shippingAddressId: a.siteAddressId, contactId: null, reverseCharge: false,
      customerPoNo: a.customerPoNo ?? "", subject: `Annual maintenance contract ${a.docNo} — ${fmt(p.from)} to ${fmt(p.to)}`, paymentTerms: "Payable within 15 days of invoice.",
      deliveryTerms: "", warrantyTerms: "", otherTerms: "", notes: "", internalNotes: "",
      lines: [{ itemId: item?.id ?? null, description: `AMC charges for ${fmt(p.from)} to ${fmt(p.to)} (period ${seq})\n${a.equipment.map((e) => e.equipment.name).join(", ")}`.slice(0, 900), hsnSac: a.sacCode, uomCode: item?.uom.code ?? "LOT", qty: "1", rate: p.amount, discountPct: "0", taxRatePct: a.taxRatePct.toString(), periodFrom: p.from, periodTo: p.to }],
    }, t);
    await t.salesDoc.update({ where: { id: inv.id }, data: { amcContractId: a.id, periodFrom: toDate(p.from), periodTo: toDate(p.to), billingRef: `AMC:${a.id}:${seq}` } });
    await linkDocs(t, ctx.companyId, { type: "AMC", id: a.id, no: a.docNo }, { type: "TI", id: inv.id, no: inv.docNo });
    return inv;
  };
  return tx ? run(tx) : prisma.$transaction(run, { timeout: 20000 });
}

/** Draft a renewal quotation for an AMC (manual or 30 days before expiry). */
export async function draftRenewal(ctx: ServiceCtx, amcId: string) {
  return prisma.$transaction(async (tx) => {
    const a = await loadAmc(tx, ctx, amcId);
    if (a.renewalQuoteId) {
      const q = await tx.salesDoc.findUnique({ where: { id: a.renewalQuoteId } });
      if (q && q.status !== "CANCELLED") throw new BusinessError(`Renewal quote ${q.docNo} already exists.`);
    }
    if (!["ACTIVE", "EXPIRED"].includes(a.status)) throw new BusinessError("Only active or expired AMCs are renewed.");
    const next = renewalPeriod(asIso(a.startDate)!, asIso(a.endDate)!);
    const item = await tx.item.findFirst({ where: { companyId: ctx.companyId, code: "SRV-AMC" }, include: { uom: true } });
    const fmt = (s: string) => s.split("-").reverse().join("-");
    const q = await saveSalesDoc(ctx, {
      docType: "QTN", kind: "SERVICE", docDate: todayIst(), customerId: a.customerId, billingAddressId: a.billingAddressId, shippingAddressId: a.siteAddressId, contactId: null, reverseCharge: false,
      subject: `Renewal of AMC ${a.docNo} for ${fmt(next.start)} to ${fmt(next.end)}`, paymentTerms: `${a.billingFrequency.replace("_", "-").toLowerCase()} in advance.`,
      deliveryTerms: `${a.visitsPerYear} preventive visits a year; breakdown response within ${a.responseHours} hours.`, warrantyTerms: "", otherTerms: a.scope, notes: "", internalNotes: `Renewal of ${a.docNo}`,
      lines: [{ itemId: item?.id ?? null, description: `Annual maintenance contract — ${a.equipment.map((e) => e.equipment.name).join(", ")}`.slice(0, 900), hsnSac: a.sacCode, uomCode: item?.uom.code ?? "LOT", qty: "1", rate: a.value.toString(), discountPct: "0", taxRatePct: a.taxRatePct.toString() }],
    }, tx);
    await tx.amcContract.update({ where: { id: a.id }, data: { renewalQuoteId: q.id } });
    await linkDocs(tx, ctx.companyId, { type: "AMC", id: a.id, no: a.docNo }, { type: "QTN", id: q.id, no: q.docNo });
    await notifyRole(tx, ctx.companyId, ["service_manager", "sales_exec"], { title: `AMC ${a.docNo} renewal quote ready`, body: `${a.customerName} · expires ${fmt(asIso(a.endDate)!)} · draft ${q.docNo}`, href: `/sell/quotes/${q.id}`, entity: "AmcContract", entityId: a.id, kind: "attention", dueAt: a.endDate });
    return q;
  }, { timeout: 20000 });
}

/** Daily: raise calls for visits due within the lead time, draft renewals, expire, and bill due periods. */
export async function amcDailyTasks(ctx: ServiceCtx, today = todayIst()) {
  const out = { calls: 0, renewals: 0, expired: 0, invoices: 0, missed: 0 };
  const lead = addDays(today, BUSINESS_CONFIG.amcCallLeadDays);
  const due = await prisma.amcVisit.findMany({ where: { status: "SCHEDULED", dueDate: { lte: toDate(lead)! }, contract: { companyId: ctx.companyId, status: "ACTIVE" } }, include: { contract: { include: { equipment: true } } } });
  for (const v of due) {
    await prisma.$transaction(async (tx) => {
      const call = await saveCall(ctx, {
        customerId: v.contract.customerId, siteAddressId: v.contract.siteAddressId, equipmentId: v.contract.equipment.length === 1 ? v.contract.equipment[0]!.equipmentId : null,
        kind: "AMC_VISIT", priority: "NORMAL", source: "AMC", description: `Preventive visit ${v.seq} of AMC ${v.contract.docNo}, due ${asIso(v.dueDate)!.split("-").reverse().join("-")}.`,
        amcContractId: v.contractId, amcVisitId: v.id,
      }, tx);
      await tx.amcVisit.update({ where: { id: v.id }, data: { status: "CALL_RAISED", callId: call.id } });
    });
    out.calls++;
  }
  const active = await prisma.amcContract.findMany({ where: { companyId: ctx.companyId, status: { in: ["ACTIVE", "EXPIRED"] } } });
  for (const a of active) {
    const end = asIso(a.endDate)!;
    if (a.status === "ACTIVE" && !a.renewalQuoteId && renewalDue(end, today, BUSINESS_CONFIG.amcRenewalDays)) {
      try { await draftRenewal(ctx, a.id); out.renewals++; } catch { /* already drafted */ }
    }
    if (a.status === "ACTIVE" && end < today) {
      await prisma.$transaction(async (tx) => {
        await tx.amcContract.update({ where: { id: a.id }, data: { status: "EXPIRED" } });
        out.missed += (await tx.amcVisit.updateMany({ where: { contractId: a.id, status: "SCHEDULED" }, data: { status: "MISSED" } })).count;
        await notifyRole(tx, ctx.companyId, "service_manager", { title: `AMC ${a.docNo} expired`, body: a.customerName, href: `/serve/amc?id=${a.id}`, entity: "AmcContract", entityId: a.id, kind: "attention" });
      });
      out.expired++;
    }
    if (a.status === "ACTIVE") {
      for (const p of await amcBillingStatus(prisma, a.id)) {
        if (!p.invoice && p.from <= today) {
          try { await billAmcPeriod(ctx, a.id, p.seq); out.invoices++; } catch { /* reported on the AMC page */ }
        }
      }
    }
  }
  if (out.invoices) await notifyRole(prisma, ctx.companyId, ["accounts", "service_manager"], { title: `${out.invoices} AMC invoice draft${out.invoices > 1 ? "s" : ""} to post`, href: "/money/invoices?status=DRAFT", kind: "attention" });
  return out;
}
