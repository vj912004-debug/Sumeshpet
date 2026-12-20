import Decimal from "decimal.js";
import { z } from "zod";
import { prisma } from "../db";
import { receivables } from "../queries/money";
import { cockpit, machineHistory } from "../queries/insights";
import { machineBlocks } from "../services/fleet";
import { findClashes } from "@/lib/availability";
import { can, type Action, type PermissionSet } from "@/lib/permissions";
import { asIso, addDays, todayIst } from "@/lib/dates";
import { DOC_LABEL, DOC_ROUTE } from "@/lib/config";
import { statusLabel } from "@/lib/doc-status";
import { matchCustomer, type Lang } from "@/lib/ai";
import { formatINR } from "@/lib/format";
import { draftQuotation } from "./drafts";
import type { ServiceCtx } from "../services/types";

/**
 * The assistant's tools. Every tool except draft_quotation is read-only; it
 * reads through Prisma (the model never writes SQL) and is gated by the same
 * module permissions as the screens. Cost and margin are never returned.
 */

export type AiCtx = { svc: ServiceCtx; perms: PermissionSet; today: string };
export type AiLink = { label: string; href: string };
export type AiDraft = { entity: string; id: string; docNo: string; href: string; label: string };
export type ToolOutput = { result: unknown; links?: AiLink[]; drafts?: AiDraft[] };

type Gate = { module: string; action?: Action }[];
export type ToolDef<S extends z.ZodType = z.ZodType> = {
  name: string;
  description: string;
  schema: S;
  /** JSON schema sent to the model (kept by hand so descriptions read well) */
  inputSchema: Record<string, unknown>;
  /** any one of these grants access */
  gate: Gate;
  /** true for the only tool that writes (a DRAFT document) */
  drafts?: boolean;
  run: (ctx: AiCtx, input: z.infer<S>) => Promise<ToolOutput>;
  /** plain-language answer for the offline sandbox */
  describe: (out: ToolOutput, lang: Lang) => string;
};

const def = <S extends z.ZodType>(d: ToolDef<S>) => d as unknown as ToolDef;
const D = (v: Decimal.Value | null | undefined) => new Decimal(v ?? 0);
const inr = (v: Decimal.Value) => formatINR(new Decimal(v).toFixed(2));

const T = {
  none: { en: "Nothing found.", hi: "कुछ नहीं मिला।", gu: "કંઈ મળ્યું નહીં." },
};
const tr = (l: Lang, en: string, hi: string, gu: string) => (l === "hi" ? hi : l === "gu" ? gu : en);

async function customersFor(companyId: string) {
  return prisma.customer.findMany({ where: { companyId, isActive: true }, select: { id: true, name: true, code: true, addresses: { select: { city: true }, take: 1 } } }).then((r) => r.map((c) => ({ id: c.id, name: c.name, code: c.code, city: c.addresses[0]?.city ?? null })));
}

async function resolveCustomer(companyId: string, text: string | null | undefined) {
  if (!text?.trim()) return null;
  const all = await customersFor(companyId);
  const exact = all.find((c) => c.name.toLowerCase() === text.trim().toLowerCase() || c.code.toLowerCase() === text.trim().toLowerCase());
  return exact ?? matchCustomer(text, all);
}

// ── find_customers ───────────────────────────────────────────

const findCustomers = def({
  name: "find_customers",
  description: "Look up customers by part of their name, code or city. Use it to get the exact customer before other tools.",
  schema: z.object({ query: z.string().min(1) }),
  inputSchema: { type: "object", properties: { query: { type: "string", description: "Part of the customer name, code or city" } }, required: ["query"], additionalProperties: false },
  gate: [{ module: "master.customer" }, { module: "sell.quotation" }, { module: "money.receipt" }, { module: "serve.call" }, { module: "rent.contract" }],
  async run(ctx, { query }) {
    const q = query.trim();
    const rows = await prisma.customer.findMany({ where: { companyId: ctx.svc.companyId, isActive: true, OR: [{ name: { contains: q, mode: "insensitive" } }, { code: { contains: q, mode: "insensitive" } }, { addresses: { some: { city: { contains: q, mode: "insensitive" } } } }] }, select: { id: true, code: true, name: true, addresses: { select: { city: true }, take: 1 } }, take: 8, orderBy: { name: "asc" } }).then((r) => r.map((c) => ({ id: c.id, code: c.code, name: c.name, city: c.addresses[0]?.city ?? null })));
    let list = rows;
    if (!list.length) { const m = await resolveCustomer(ctx.svc.companyId, q); list = m ? [{ id: m.id, code: m.code, name: m.name, city: m.city }] : []; }
    return { result: { customers: list }, links: list.slice(0, 3).map((c) => ({ label: c.name, href: `/master/customers?id=${c.id}` })) };
  },
  describe(out, l) {
    const r = out.result as { customers: { name: string; city: string | null }[] };
    return r.customers.length ? r.customers.map((c) => `• ${c.name}${c.city ? ` (${c.city})` : ""}`).join("\n") : T.none[l];
  },
});

// ── get_outstanding ──────────────────────────────────────────

const getOutstanding = def({
  name: "get_outstanding",
  description: "Money customers owe (receivables) with ageing. Give a customer to get that customer's open invoices; leave it empty for the company-wide total and top debtors.",
  schema: z.object({ customer: z.string().nullable().optional() }),
  inputSchema: { type: "object", properties: { customer: { type: ["string", "null"], description: "Customer name or code; null for everyone" } }, required: [], additionalProperties: false },
  gate: [{ module: "money.receipt" }, { module: "money.invoice" }, { module: "money.ledger" }],
  async run(ctx, { customer }) {
    const rec = await receivables(ctx.svc.companyId, ctx.today);
    const c = await resolveCustomer(ctx.svc.companyId, customer ?? null);
    if (customer && c) {
      const row = rec.byCustomer.find((b) => b.customerId === c.id);
      const inv = rec.invoices.filter((i) => i.customerId === c.id).sort((a, b) => b.daysOverdue - a.daysOverdue);
      return {
        result: { customer: c.name, total: row?.total ?? "0.00", overdue: inv.filter((i) => i.daysOverdue > 0).reduce((s, i) => s.add(i.balance), D(0)).toFixed(2), creditLimit: row?.creditLimit ?? null, oldestDaysOverdue: row?.maxDays ?? 0, openInvoices: inv.slice(0, 10).map((i) => ({ docNo: i.docNo, dueDate: i.dueDate, balance: i.balance, daysOverdue: i.daysOverdue })), moreInvoices: Math.max(0, inv.length - 10) },
        links: [{ label: `${c.name}: Customer 360`, href: `/insights/customers/${c.id}` }, { label: "Receivables & ageing", href: "/money/ageing" }],
      };
    }
    return {
      result: { customerNotFound: customer ? true : undefined, asOf: rec.asOf, total: rec.summary.total, buckets: rec.summary.buckets, topDebtors: rec.byCustomer.slice(0, 8).map((b) => ({ customer: b.customerName, total: b.total, oldestDaysOverdue: b.maxDays })) },
      links: [{ label: "Receivables & ageing", href: "/money/ageing" }],
    };
  },
  describe(out, l) {
    const r = out.result as { customer?: string; total: string; overdue?: string; oldestDaysOverdue?: number; openInvoices?: { docNo: string; dueDate: string; balance: string; daysOverdue: number }[]; topDebtors?: { customer: string; total: string; oldestDaysOverdue: number }[]; customerNotFound?: boolean };
    if (r.customer) {
      const head = tr(l, `${r.customer} owes ${inr(r.total)}, of which ${inr(r.overdue!)} is overdue.`, `${r.customer} का बकाया ${inr(r.total)} है, जिसमें ${inr(r.overdue!)} ओवरड्यू है।`, `${r.customer} નું બાકી ${inr(r.total)} છે, જેમાંથી ${inr(r.overdue!)} ઓવરડ્યુ છે.`);
      const rows = (r.openInvoices ?? []).map((i) => `• ${i.docNo}: ${inr(i.balance)} · ${tr(l, "due", "देय", "ચુકવણી")} ${i.dueDate}${i.daysOverdue ? ` · ${i.daysOverdue} ${tr(l, "days overdue", "दिन ओवरड्यू", "દિવસ ઓવરડ્યુ")}` : ""}`);
      return [head, ...rows].join("\n");
    }
    const pre = r.customerNotFound ? tr(l, "I could not tell which customer you meant, so here is the total.\n", "ग्राहक पहचान नहीं पाया, इसलिए कुल बकाया:\n", "ગ્રાહક ઓળખી શકાયો નહીં, તેથી કુલ બાકી:\n") : "";
    return pre + [tr(l, `Total receivables: ${inr(r.total)}.`, `कुल बकाया: ${inr(r.total)}।`, `કુલ બાકી: ${inr(r.total)}.`), ...(r.topDebtors ?? []).slice(0, 5).map((d) => `• ${d.customer}: ${inr(d.total)}`)].join("\n");
  },
});

// ── find_available_machines ──────────────────────────────────

const findAvailable = def({
  name: "find_available_machines",
  description: "Rental fleet machines that are free for the whole date range (no rental, hold or maintenance overlapping), optionally above a minimum capacity.",
  schema: z.object({ dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), minCapacityLph: z.number().int().nullable().optional(), stages: z.number().int().nullable().optional() }),
  inputSchema: { type: "object", properties: { dateFrom: { type: "string", description: "yyyy-mm-dd" }, dateTo: { type: "string", description: "yyyy-mm-dd" }, minCapacityLph: { type: ["integer", "null"] }, stages: { type: ["integer", "null"], description: "1 or 2" } }, required: ["dateFrom", "dateTo"], additionalProperties: false },
  gate: [{ module: "rent.fleet" }, { module: "rent.booking" }, { module: "rent.contract" }],
  async run(ctx, { dateFrom, dateTo, minCapacityLph, stages }) {
    const from = dateFrom <= dateTo ? dateFrom : dateTo, to = dateFrom <= dateTo ? dateTo : dateFrom;
    const machines = await prisma.rentalMachine.findMany({ where: { companyId: ctx.svc.companyId, isActive: true, status: { not: "RETIRED" }, ...(minCapacityLph ? { capacityLph: { gte: minCapacityLph } } : {}), ...(stages ? { stages } : {}) }, orderBy: [{ capacityLph: "asc" }, { code: "asc" }] });
    const blocks = await machineBlocks(prisma, machines.map((m) => m.id));
    // a machine still out on an overdue contract is not back yet, whatever its booking dates say
    const stillOut = new Set((await prisma.rentalContractLine.findMany({ where: { machineId: { in: machines.map((m) => m.id) }, status: "DISPATCHED" }, select: { machineId: true } })).map((l) => l.machineId));
    const free = machines.filter((m) => findClashes(blocks, m.id, from, to).length === 0 && !stillOut.has(m.id));
    return {
      result: { dateFrom: from, dateTo: to, minCapacityLph: minCapacityLph ?? null, checked: machines.length, notBackYet: machines.filter((m) => stillOut.has(m.id) && findClashes(blocks, m.id, from, to).length === 0).map((m) => m.code), free: free.map((m) => ({ code: m.code, name: m.name, capacityLph: m.capacityLph, stages: m.stages, mounting: m.mounting, location: m.location, statusToday: m.status })) },
      links: [{ label: "Fleet timeline", href: `/rent/timeline?from=${from}` }, ...free.slice(0, 3).map((m) => ({ label: m.code, href: `/rent/fleet?id=${m.id}` }))],
    };
  },
  describe(out, l) {
    const r = out.result as { dateFrom: string; dateTo: string; checked: number; notBackYet?: string[]; free: { code: string; name: string; capacityLph: number | null; location: string }[] };
    const head = tr(l, `${r.free.length} of ${r.checked} machines are free from ${r.dateFrom} to ${r.dateTo}.`, `${r.dateFrom} से ${r.dateTo} तक ${r.checked} में से ${r.free.length} मशीनें खाली हैं।`, `${r.dateFrom} થી ${r.dateTo} સુધી ${r.checked} માંથી ${r.free.length} મશીન ફ્રી છે.`);
    const late = r.notBackYet?.length ? [tr(l, `Not counted: ${r.notBackYet.join(", ")} (return overdue, not back yet).`, `गिना नहीं: ${r.notBackYet.join(", ")} (वापसी बाकी)।`, `ગણ્યા નથી: ${r.notBackYet.join(", ")} (પરત બાકી).`)] : [];
    return [head, ...r.free.slice(0, 10).map((m) => `• ${m.code} · ${m.name}${m.capacityLph ? ` · ${m.capacityLph} LPH` : ""} · ${m.location}`), ...late].join("\n");
  },
});

// ── get_order_status ─────────────────────────────────────────

const ORDER_MODULE: Record<string, string> = { QTN: "sell.quotation", CPO: "sell.customer-po", PI: "sell.proforma", SO: "sell.sales-order", TI: "money.invoice" };

const getOrderStatus = def({
  name: "get_order_status",
  description: "Status of a sales document by its number (quotation, customer PO, proforma, sales order or invoice), with linked documents, payment milestones, production and dispatch.",
  schema: z.object({ docNo: z.string().min(3) }),
  inputSchema: { type: "object", properties: { docNo: { type: "string", description: "Document number such as SO/26-27/0012" } }, required: ["docNo"], additionalProperties: false },
  gate: Object.values(ORDER_MODULE).map((module) => ({ module })),
  async run(ctx, { docNo }) {
    const doc = await prisma.salesDoc.findFirst({ where: { companyId: ctx.svc.companyId, docNo: { equals: docNo.trim(), mode: "insensitive" } }, orderBy: { revision: "desc" }, include: { milestones: { orderBy: { seq: "asc" } } } });
    if (!doc) return { result: { found: false, docNo } };
    const module = ORDER_MODULE[doc.docType];
    if (!module || !can(ctx.perms, module, "view")) return { result: { found: true, denied: true, docNo: doc.docNo, docType: DOC_LABEL[doc.docType] ?? doc.docType } };
    const links = await prisma.documentLink.findMany({ where: { companyId: ctx.svc.companyId, OR: [{ parentId: doc.id }, { childId: doc.id }] } });
    const wos = doc.docType === "SO" && can(ctx.perms, "make.work-order", "view") ? await prisma.workOrder.findMany({ where: { companyId: ctx.svc.companyId, soId: doc.id }, select: { docNo: true, status: true, dueDate: true } }).catch(() => []) : [];
    return {
      result: {
        found: true, docType: DOC_LABEL[doc.docType], docNo: doc.docNo, revision: doc.revision, status: statusLabel(doc.docType, doc.status), customer: doc.customerName, date: asIso(doc.docDate),
        grandTotal: doc.grandTotal.toString(), deliveryDate: asIso(doc.deliveryDate), dispatchedAt: asIso(doc.dispatchedAt), commissionedOn: asIso(doc.commissionedOn),
        paid: doc.docType === "TI" ? doc.paidAmount.toString() : undefined,
        milestones: doc.milestones.map((m) => ({ label: m.label, amount: m.amount.toString(), status: m.status })),
        linked: links.map((k) => (k.parentId === doc.id ? { relation: "next", type: DOC_LABEL[k.childType] ?? k.childType, docNo: k.childNo } : { relation: "from", type: DOC_LABEL[k.parentType] ?? k.parentType, docNo: k.parentNo })),
        workOrders: wos.map((w) => ({ docNo: w.docNo, status: w.status, dueDate: asIso(w.dueDate) })),
      },
      links: [{ label: `${DOC_LABEL[doc.docType]} ${doc.docNo}`, href: `${DOC_ROUTE[doc.docType]}/${doc.id}` }],
    };
  },
  describe(out, l) {
    const r = out.result as { found: boolean; denied?: boolean; docNo: string; docType?: string; status?: string; customer?: string; grandTotal?: string; deliveryDate?: string | null; milestones?: { label: string; amount: string; status: string }[]; linked?: { relation: string; type: string; docNo: string }[]; workOrders?: { docNo: string; status: string }[] };
    if (!r.found) return tr(l, `No document ${r.docNo} found.`, `${r.docNo} नंबर का कोई दस्तावेज़ नहीं मिला।`, `${r.docNo} નંબરનો કોઈ દસ્તાવેજ મળ્યો નહીં.`);
    if (r.denied) return tr(l, `${r.docType} ${r.docNo} exists, but you do not have access to it.`, `${r.docType} ${r.docNo} मौजूद है, पर आपको इसकी अनुमति नहीं है।`, `${r.docType} ${r.docNo} છે, પણ તમને તેની પરવાનગી નથી.`);
    const out2 = [`${r.docType} ${r.docNo} · ${r.customer} · ${r.status} · ${inr(r.grandTotal!)}`];
    if (r.deliveryDate) out2.push(tr(l, `Delivery date: ${r.deliveryDate}`, `डिलीवरी तारीख: ${r.deliveryDate}`, `ડિલિવરી તારીખ: ${r.deliveryDate}`));
    for (const m of r.milestones ?? []) out2.push(`• ${m.label}: ${inr(m.amount)} · ${m.status}`);
    for (const w of r.workOrders ?? []) out2.push(`• ${tr(l, "Work order", "वर्क ऑर्डर", "વર્ક ઓર્ડર")} ${w.docNo}: ${w.status}`);
    for (const k of r.linked ?? []) out2.push(`• ${k.relation === "next" ? "→" : "←"} ${k.type} ${k.docNo}`);
    return out2.join("\n");
  },
});

// ── list_overdue_rentals ─────────────────────────────────────

const listOverdueRentals = def({
  name: "list_overdue_rentals",
  description: "Rental machines still with customers after the contract end date (returns overdue), and returns due in the next 3 days.",
  schema: z.object({}).passthrough(),
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  gate: [{ module: "rent.contract" }, { module: "rent.fleet" }],
  async run(ctx) {
    const soon = addDays(ctx.today, 3);
    const lines = await prisma.rentalContractLine.findMany({ where: { status: "DISPATCHED", contract: { companyId: ctx.svc.companyId, status: "ACTIVE", currentEndDate: { lte: new Date(`${soon}T00:00:00Z`) } } }, include: { contract: true, machine: { select: { code: true, name: true } } }, orderBy: { contract: { currentEndDate: "asc" } } });
    const rows = lines.map((x) => { const end = asIso(x.contract.currentEndDate)!; return { contractNo: x.contract.docNo, contractId: x.contract.id, customer: x.contract.customerName, machine: `${x.machine.code} ${x.machine.name}`, endDate: end, daysOverdue: Math.max(0, Math.round((Date.parse(ctx.today) - Date.parse(end)) / 86400000)) }; });
    return {
      result: { overdue: rows.filter((r) => r.endDate < ctx.today).map(({ contractId: _, ...r }) => r), dueSoon: rows.filter((r) => r.endDate >= ctx.today).map(({ contractId: _, ...r }) => r) },
      links: [...new Map(rows.map((r) => [r.contractId, { label: r.contractNo, href: `/rent/contracts/${r.contractId}` }])).values()].slice(0, 4),
    };
  },
  describe(out, l) {
    const r = out.result as { overdue: { contractNo: string; customer: string; machine: string; endDate: string; daysOverdue: number }[]; dueSoon: { contractNo: string; customer: string; machine: string; endDate: string }[] };
    const parts = [tr(l, `${r.overdue.length} rental returns are overdue.`, `${r.overdue.length} किराए की मशीनें वापसी में देर से हैं।`, `${r.overdue.length} ભાડાના મશીન પરત કરવામાં મોડું છે.`)];
    for (const o of r.overdue) parts.push(`• ${o.machine} · ${o.customer} · ${o.contractNo} · ${o.daysOverdue} ${tr(l, "days late", "दिन देर", "દિવસ મોડું")}`);
    if (r.dueSoon.length) parts.push(tr(l, `${r.dueSoon.length} more are due back in the next 3 days.`, `अगले 3 दिनों में ${r.dueSoon.length} और वापस आनी हैं।`, `આગામી 3 દિવસમાં વધુ ${r.dueSoon.length} પરત આવવાના છે.`));
    return parts.join("\n");
  },
});

// ── get_service_history ──────────────────────────────────────

const getServiceHistory = def({
  name: "get_service_history",
  description: "Full history of one machine or transformer by serial number: sale, production, tests, installation, AMC, service calls, oil tests, rentals and workshop jobs.",
  schema: z.object({ serial: z.string().min(2) }),
  inputSchema: { type: "object", properties: { serial: { type: "string", description: "Serial number, or part of it" } }, required: ["serial"], additionalProperties: false },
  gate: [{ module: "serve.equipment" }, { module: "serve.call" }, { module: "insights.reports" }],
  async run(ctx, { serial }) {
    const h = await machineHistory(ctx.svc.companyId, serial);
    if (!h || !h.summary) return { result: { serial, found: false, matches: h?.matches ?? [] } };
    return { result: { found: true, summary: h.summary, events: h.events.slice(0, 15).map(({ href: _, ...e }) => e), totalEvents: h.events.length }, links: [{ label: `History of ${h.summary.serialNo}`, href: `/insights/machines?serial=${encodeURIComponent(h.summary.serialNo)}` }] };
  },
  describe(out, l) {
    const r = out.result as { found: boolean; serial?: string; matches?: string[]; summary?: { serialNo: string; model: string; owner: { name: string } | null; warrantyUntil: string | null; calls: number }; events?: { date: string; kind: string; title: string; detail?: string }[] };
    if (!r.found) return r.matches?.length ? tr(l, `Several serials match: ${r.matches.join(", ")}. Which one?`, `कई सीरियल मिले: ${r.matches.join(", ")}। कौन सा?`, `ઘણા સીરિયલ મળ્યા: ${r.matches.join(", ")}. કયો?`) : tr(l, `No machine with serial ${r.serial}.`, `सीरियल ${r.serial} की कोई मशीन नहीं मिली।`, `સીરિયલ ${r.serial} નું કોઈ મશીન મળ્યું નહીં.`);
    const s = r.summary!;
    return [`${s.serialNo} · ${s.model}${s.owner ? ` · ${s.owner.name}` : ""}${s.warrantyUntil ? ` · ${tr(l, "warranty to", "वारंटी", "વોરંટી")} ${s.warrantyUntil}` : ""}`, ...(r.events ?? []).slice(0, 8).map((e) => `• ${e.date} · ${e.kind}: ${e.title}${e.detail ? ` (${e.detail})` : ""}`)].join("\n");
  },
});

// ── list_service_calls ───────────────────────────────────────

const listServiceCalls = def({
  name: "list_service_calls",
  description: "Open service calls (with SLA due times; overdueOnly for SLA breaches) and AMC visits due within 7 days or missed.",
  schema: z.object({ overdueOnly: z.boolean().optional(), amcOnly: z.boolean().optional() }),
  inputSchema: { type: "object", properties: { overdueOnly: { type: "boolean" }, amcOnly: { type: "boolean" } }, required: [], additionalProperties: false },
  gate: [{ module: "serve.call" }, { module: "serve.amc" }, { module: "serve.schedule" }],
  async run(ctx, { overdueOnly, amcOnly }) {
    const now = new Date();
    const calls = amcOnly ? [] : await prisma.serviceCall.findMany({ where: { companyId: ctx.svc.companyId, status: { notIn: ["CLOSED", "CANCELLED", "RESOLVED"] }, ...(overdueOnly ? { resolutionDueAt: { lt: now } } : {}) }, orderBy: { resolutionDueAt: "asc" }, take: 25, select: { id: true, docNo: true, customerName: true, description: true, priority: true, status: true, resolutionDueAt: true } });
    const visits = can(ctx.perms, "serve.amc", "view") || can(ctx.perms, "serve.schedule", "view")
      ? await prisma.amcVisit.findMany({ where: { status: "SCHEDULED", dueDate: { lte: new Date(`${addDays(ctx.today, 7)}T00:00:00Z`) }, contract: { companyId: ctx.svc.companyId, status: "ACTIVE" } }, include: { contract: { select: { id: true, docNo: true, customerName: true } } }, orderBy: { dueDate: "asc" }, take: 25 })
      : [];
    return {
      result: {
        calls: calls.map((c) => ({ docNo: c.docNo, customer: c.customerName, problem: c.description.slice(0, 120), priority: c.priority, status: c.status, resolutionDue: c.resolutionDueAt.toISOString(), slaBreached: c.resolutionDueAt < now })),
        amcVisits: visits.map((v) => ({ contractNo: v.contract.docNo, customer: v.contract.customerName, visit: v.seq, dueDate: asIso(v.dueDate), overdue: asIso(v.dueDate)! < ctx.today })),
      },
      links: [{ label: "Service calls", href: "/serve/calls" }, ...(visits.length ? [{ label: "AMC contracts", href: "/serve/amc" }] : []), ...calls.slice(0, 2).map((c) => ({ label: c.docNo, href: `/serve/calls?id=${c.id}` }))],
    };
  },
  describe(out, l) {
    const r = out.result as { calls: { docNo: string; customer: string; problem: string; slaBreached: boolean }[]; amcVisits: { contractNo: string; customer: string; visit: number; dueDate: string; overdue: boolean }[] };
    const parts: string[] = [];
    if (r.calls.length) {
      parts.push(tr(l, `${r.calls.length} open service calls (${r.calls.filter((c) => c.slaBreached).length} past SLA):`, `${r.calls.length} खुली सर्विस कॉल (${r.calls.filter((c) => c.slaBreached).length} SLA से बाहर):`, `${r.calls.length} ખુલ્લા સર્વિસ કૉલ (${r.calls.filter((c) => c.slaBreached).length} SLA બહાર):`));
      for (const c of r.calls.slice(0, 8)) parts.push(`• ${c.docNo} · ${c.customer} · ${c.problem}${c.slaBreached ? " ⚠" : ""}`);
    }
    parts.push(tr(l, `${r.amcVisits.length} AMC visits due within 7 days:`, `7 दिनों में ${r.amcVisits.length} AMC विज़िट बाकी:`, `7 દિવસમાં ${r.amcVisits.length} AMC વિઝિટ બાકી:`));
    for (const v of r.amcVisits.slice(0, 8)) parts.push(`• ${v.customer} · ${v.contractNo} #${v.visit} · ${v.dueDate}${v.overdue ? " ⚠" : ""}`);
    return parts.join("\n");
  },
});

// ── business_snapshot ────────────────────────────────────────

const businessSnapshot = def({
  name: "business_snapshot",
  description: "Owner's snapshot: sales this month, orders won in the last 7 days, order book, receivables and overdue, cash, fleet on rent vs idle, open service calls.",
  schema: z.object({}).passthrough(),
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  gate: [{ module: "insights.cockpit" }],
  async run(ctx) {
    const c = await cockpit(ctx.svc.companyId, ctx.today);
    const won = await prisma.salesDoc.findMany({ where: { companyId: ctx.svc.companyId, docType: "SO", status: { notIn: ["DRAFT", "CANCELLED", "PENDING_APPROVAL"] }, docDate: { gte: new Date(`${addDays(ctx.today, -7)}T00:00:00Z`) } }, select: { docNo: true, customerName: true, grandTotal: true } });
    return {
      result: { asOf: c.asOf, salesMonthToDate: c.kpis.salesMtd, salesChangeVsLastMonthPct: c.kpis.salesChangePct, ordersWonLast7Days: won.map((w) => ({ docNo: w.docNo, customer: w.customerName, value: w.grandTotal.toString() })), orderBook: c.kpis.orderBook, lateOrders: c.kpis.lateOrders, receivables: c.kpis.receivables, overdue: c.kpis.overdue, cash: c.kpis.cash, fleet: c.fleet, openServiceCalls: c.kpis.openCalls },
      links: [{ label: "Owner cockpit", href: "/insights/cockpit" }],
    };
  },
  describe(out, l) {
    const r = out.result as { salesMonthToDate: number; ordersWonLast7Days: { value: string }[]; orderBook: number; receivables: number; overdue: number; cash: number; fleet: { onRent: number; available: number; total: number }; openServiceCalls: number };
    const won = r.ordersWonLast7Days.reduce((s, o) => s.add(o.value), D(0));
    return [
      tr(l, `Sales this month: ${inr(r.salesMonthToDate)}`, `इस महीने की बिक्री: ${inr(r.salesMonthToDate)}`, `આ મહિનાનું વેચાણ: ${inr(r.salesMonthToDate)}`),
      tr(l, `Orders won (7 days): ${r.ordersWonLast7Days.length} · ${inr(won)}`, `पिछले 7 दिनों के ऑर्डर: ${r.ordersWonLast7Days.length} · ${inr(won)}`, `છેલ્લા 7 દિવસના ઓર્ડર: ${r.ordersWonLast7Days.length} · ${inr(won)}`),
      tr(l, `Order book: ${inr(r.orderBook)}`, `ऑर्डर बुक: ${inr(r.orderBook)}`, `ઓર્ડર બુક: ${inr(r.orderBook)}`),
      tr(l, `Receivables: ${inr(r.receivables)} (overdue ${inr(r.overdue)})`, `बकाया: ${inr(r.receivables)} (ओवरड्यू ${inr(r.overdue)})`, `બાકી: ${inr(r.receivables)} (ઓવરડ્યુ ${inr(r.overdue)})`),
      tr(l, `Cash and bank: ${inr(r.cash)}`, `नकद और बैंक: ${inr(r.cash)}`, `રોકડ અને બેંક: ${inr(r.cash)}`),
      tr(l, `Fleet: ${r.fleet.onRent} on rent, ${r.fleet.available} idle of ${r.fleet.total}`, `फ्लीट: ${r.fleet.onRent} किराए पर, ${r.fleet.available} खाली (कुल ${r.fleet.total})`, `ફ્લીટ: ${r.fleet.onRent} ભાડે, ${r.fleet.available} ખાલી (કુલ ${r.fleet.total})`),
      tr(l, `Open service calls: ${r.openServiceCalls}`, `खुली सर्विस कॉल: ${r.openServiceCalls}`, `ખુલ્લા સર્વિસ કૉલ: ${r.openServiceCalls}`),
    ].join("\n");
  },
});

// ── list_plant_models ────────────────────────────────────────

const listPlantModels = def({
  name: "list_plant_models",
  description: "Standard filtration plant models (capacity, stages, mounting) and the automation levels and add-ons that can be quoted, with list prices.",
  schema: z.object({}).passthrough(),
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  gate: [{ module: "sell.quotation" }, { module: "master.item" }],
  async run(ctx) {
    const items = await prisma.item.findMany({ where: { companyId: ctx.svc.companyId, isActive: true, OR: [{ isConfigurable: true }, { type: "OPTION" }] }, select: { code: true, name: true, capacityLph: true, stages: true, mounting: true, optionGroup: true, isConfigurable: true, salePrice: true }, orderBy: [{ capacityLph: "asc" }, { code: "asc" }] });
    return { result: { models: items.filter((i) => i.isConfigurable).map((i) => ({ code: i.code, name: i.name, capacityLph: i.capacityLph, stages: i.stages, mounting: i.mounting, listPrice: i.salePrice.toString() })), options: items.filter((i) => !i.isConfigurable).map((i) => ({ code: i.code, name: i.name, group: i.optionGroup, listPrice: i.salePrice.toString() })) } };
  },
  describe(out) {
    const r = out.result as { models: { name: string; listPrice: string }[] };
    return r.models.map((m) => `• ${m.name}: ${inr(m.listPrice)}`).join("\n");
  },
});

// ── draft_quotation (writes a DRAFT only) ────────────────────

const draftQuote = def({
  name: "draft_quotation",
  description: "Create a DRAFT quotation for a filtration plant from the standard models, priced from the customer's price list, for the user to review. It is never submitted or sent. Ask for the customer and capacity if they are not clear.",
  schema: z.object({ customer: z.string().min(2), capacityLph: z.number().int().nullable(), stages: z.number().int().nullable().optional(), mounting: z.enum(["TROLLEY", "SKID", "VEHICLE"]).nullable().optional(), automation: z.enum(["PLC", "Semi"]).nullable().optional(), addOns: z.array(z.string()).optional(), qty: z.number().int().min(1).max(50).optional(), subject: z.string().nullable().optional(), coverNote: z.string().nullable().optional() }),
  inputSchema: {
    type: "object",
    properties: {
      customer: { type: "string", description: "Customer name or code" },
      capacityLph: { type: ["integer", "null"] },
      stages: { type: ["integer", "null"], description: "1 single, 2 double" },
      mounting: { type: ["string", "null"], enum: ["TROLLEY", "SKID", "VEHICLE", null] },
      automation: { type: ["string", "null"], enum: ["PLC", "Semi", null] },
      addOns: { type: "array", items: { type: "string" }, description: "Add-on keywords: moisture, BDV, particle, Flameproof, hose, drying" },
      qty: { type: "integer" },
      subject: { type: ["string", "null"] },
      coverNote: { type: ["string", "null"], description: "Optional covering letter text" },
    },
    required: ["customer", "capacityLph"],
    additionalProperties: false,
  },
  gate: [{ module: "sell.quotation", action: "create" }],
  drafts: true,
  async run(ctx, input) {
    const c = await resolveCustomer(ctx.svc.companyId, input.customer);
    if (!c) return { result: { created: false, reason: `No customer matches "${input.customer.slice(0, 60)}". Ask which customer.` } };
    const d = await draftQuotation(ctx.svc, { customerId: c.id, capacityLph: input.capacityLph, stages: input.stages ?? null, mounting: input.mounting ?? null, automation: input.automation ?? null, addOns: input.addOns ?? [], qty: input.qty, subject: input.subject, coverNote: input.coverNote, source: "assistant chat" });
    return { result: { created: true, status: "DRAFT", docNo: d.docNo, customer: d.customerName, grandTotal: d.grandTotal, lines: d.lines, notes: d.notes }, drafts: [{ entity: "SalesDoc", id: d.id, docNo: d.docNo, href: d.href, label: `Quotation ${d.docNo}` }], links: [{ label: `Review draft ${d.docNo}`, href: d.href }] };
  },
  describe(out, l) {
    const r = out.result as { created: boolean; reason?: string; docNo?: string; customer?: string; grandTotal?: string; lines?: string[]; notes?: string[] };
    if (!r.created) return tr(l, r.reason ?? "Could not draft.", "किस ग्राहक के लिए? ग्राहक का नाम लिखें।", "કયા ગ્રાહક માટે? ગ્રાહકનું નામ લખો.");
    return [tr(l, `Draft quotation ${r.docNo} created for ${r.customer}: ${inr(r.grandTotal!)} incl. GST. Review it before submitting.`, `${r.customer} के लिए ड्राफ्ट कोटेशन ${r.docNo} बनाया: ${inr(r.grandTotal!)} (GST सहित)। सबमिट करने से पहले जाँच लें।`, `${r.customer} માટે ડ્રાફ્ટ ક્વોટેશન ${r.docNo} બનાવ્યું: ${inr(r.grandTotal!)} (GST સાથે). સબમિટ કરતાં પહેલાં તપાસો.`), ...(r.lines ?? []).map((x) => `• ${x}`), ...(r.notes ?? [])].join("\n");
  },
});

export const TOOLS: ToolDef[] = [findCustomers, getOutstanding, findAvailable, getOrderStatus, listOverdueRentals, getServiceHistory, listServiceCalls, businessSnapshot, listPlantModels, draftQuote];
export const toolByName = (n: string) => TOOLS.find((t) => t.name === n);
export const toolAllowed = (perms: PermissionSet, t: ToolDef) => t.gate.some((g) => can(perms, g.module, g.action ?? "view"));

export type ToolRun = { name: string; input: unknown; status: "OK" | "DENIED" | "ERROR"; output?: ToolOutput; error?: string; durationMs: number };

/** Run one tool: validate input, check permission, execute, and log the call for audit. */
export async function runTool(ctx: AiCtx, name: string, rawInput: unknown, log: { conversationId?: string | null; job?: string | null }): Promise<ToolRun> {
  const t0 = Date.now();
  const tool = toolByName(name);
  let status: ToolRun["status"] = "OK", output: ToolOutput | undefined, error: string | undefined;
  if (!tool) { status = "ERROR"; error = `Unknown tool ${name}.`; }
  else if (!toolAllowed(ctx.perms, tool)) { status = "DENIED"; error = `The user's role does not have access to ${tool.gate.map((g) => g.module).join(" / ")}. Tell them they need that permission; do not guess the answer.`; }
  else {
    const parsed = tool.schema.safeParse(rawInput ?? {});
    if (!parsed.success) { status = "ERROR"; error = `Invalid input: ${parsed.error.issues.map((i) => `${i.path.join(".") || "input"} ${i.message}`).join("; ")}`; }
    else {
      try { output = await tool.run(ctx, parsed.data); }
      catch (e) { status = "ERROR"; error = (e as Error).message?.slice(0, 500) || "Tool failed."; if (!(e as { name?: string }).name?.includes("Business")) console.error("[ai tool]", name, e); }
    }
  }
  const durationMs = Date.now() - t0;
  await prisma.aiToolCall.create({ data: { companyId: ctx.svc.companyId, userId: ctx.svc.user?.id ?? null, conversationId: log.conversationId ?? null, job: log.job ?? null, tool: name, input: (rawInput ?? {}) as object, output: output ? (JSON.parse(JSON.stringify(output.result)) as object) : undefined, status, error, durationMs } });
  return { name, input: rawInput, status, output, error, durationMs };
}

export const todayForAi = () => todayIst();
