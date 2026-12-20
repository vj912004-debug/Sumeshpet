import Decimal from "decimal.js";
import { prisma } from "../db";
import { receivables, payables } from "../queries/money";
import { addDays, asIso, todayIst } from "@/lib/dates";
import { formatINR } from "@/lib/format";
import { isEmail, normaliseMobile } from "@/lib/messaging";
import { nextRunAt } from "@/lib/insights";
import { deliver, queueMessage } from "../services/messaging";
import { aiConfig } from "./config";
import { claude, FALLBACK_BETA } from "./claude";

/**
 * Daily owner briefing. The facts are computed in code (never by the model);
 * when Claude is configured it only adds a short "needs attention" paragraph.
 * It is sent only because the owner scheduled it (ScheduledReport with
 * reportKey "owner-briefing") — the AI never decides to send anything.
 */
export const BRIEFING_KEY = "owner-briefing";

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const inr = (v: Decimal.Value) => formatINR(new Decimal(v).toFixed(0), 0);

export async function briefingFacts(companyId: string, asOf = todayIst()) {
  const yday = addDays(asOf, -1);
  const [won, quotes, rec, pay, fleet, overdueReturns, calls, amcDue] = await Promise.all([
    prisma.salesDoc.findMany({ where: { companyId, docType: "SO", status: { notIn: ["DRAFT", "CANCELLED", "PENDING_APPROVAL"] }, docDate: { gte: day(yday), lte: day(asOf) } }, select: { docNo: true, customerName: true, grandTotal: true } }),
    prisma.salesDoc.count({ where: { companyId, docType: "QTN", sentAt: { gte: day(yday) } } }),
    receivables(companyId, asOf),
    payables(companyId, asOf),
    prisma.rentalMachine.groupBy({ by: ["status"], where: { companyId, isActive: true, status: { not: "RETIRED" } }, _count: true }),
    prisma.rentalContractLine.findMany({ where: { status: "DISPATCHED", contract: { companyId, status: "ACTIVE", currentEndDate: { lt: day(asOf) } } }, select: { machine: { select: { code: true } }, contract: { select: { docNo: true, customerName: true, currentEndDate: true } } } }),
    prisma.serviceCall.findMany({ where: { companyId, status: { notIn: ["CLOSED", "CANCELLED", "RESOLVED"] } }, select: { docNo: true, customerName: true, resolutionDueAt: true } }),
    prisma.amcVisit.count({ where: { status: "SCHEDULED", dueDate: { lte: day(asOf) }, contract: { companyId, status: "ACTIVE" } } }),
  ]);
  const count = (s: string) => fleet.find((f) => f.status === s)?._count ?? 0;
  const now = new Date();
  const overdueAmt = rec.invoices.filter((i) => i.daysOverdue > 0).reduce((s, i) => s.add(i.balance), new Decimal(0));
  const payDue7 = pay.bills.filter((b) => b.dueDate <= addDays(asOf, 7)).reduce((s, b) => s.add(b.balance), new Decimal(0));
  return {
    asOf,
    ordersWon: won.map((w) => ({ docNo: w.docNo, customer: w.customerName, value: w.grandTotal.toString() })),
    quotesSent: quotes,
    receivables: rec.summary.total, overdue: overdueAmt.toFixed(2),
    topOverdue: rec.byCustomer.filter((c) => c.maxDays > 0).slice(0, 3).map((c) => ({ customer: c.customerName, total: c.total, days: c.maxDays })),
    payablesDue7: payDue7.toFixed(2),
    fleet: { onRent: count("ON_RENT") + count("IN_TRANSIT"), idle: count("AVAILABLE"), reserved: count("RESERVED"), maintenance: count("MAINTENANCE") },
    overdueReturns: overdueReturns.map((r) => ({ machine: r.machine.code, contract: r.contract.docNo, customer: r.contract.customerName, since: asIso(r.contract.currentEndDate) })),
    openCalls: calls.length,
    slaBreached: calls.filter((c) => c.resolutionDueAt < now).map((c) => ({ docNo: c.docNo, customer: c.customerName })),
    amcVisitsDue: amcDue,
  };
}
export type BriefingFacts = Awaited<ReturnType<typeof briefingFacts>>;

export function briefingText(f: BriefingFacts, company: string): string {
  const wonTotal = f.ordersWon.reduce((s, o) => s.add(o.value), new Decimal(0));
  const lines = [
    `${company} — owner briefing for ${f.asOf.split("-").reverse().join("-")}`,
    "",
    `Orders won (yesterday and today): ${f.ordersWon.length}${f.ordersWon.length ? ` · ${inr(wonTotal)}` : ""}`,
    ...f.ordersWon.slice(0, 5).map((o) => `  • ${o.docNo} · ${o.customer} · ${inr(o.value)}`),
    `Quotations sent since yesterday: ${f.quotesSent}`,
    `Receivables: ${inr(f.receivables)} · overdue ${inr(f.overdue)}`,
    ...f.topOverdue.map((c) => `  • ${c.customer}: ${inr(c.total)} (oldest ${c.days} days)`),
    `Vendor payments due in 7 days: ${inr(f.payablesDue7)}`,
    `Fleet: ${f.fleet.onRent} on rent · ${f.fleet.idle} idle · ${f.fleet.reserved} reserved · ${f.fleet.maintenance} in maintenance`,
    `Overdue rental returns: ${f.overdueReturns.length}`,
    ...f.overdueReturns.slice(0, 5).map((r) => `  • ${r.machine} at ${r.customer} (${r.contract}) since ${r.since?.split("-").reverse().join("-")}`),
    `Service: ${f.openCalls} open calls · ${f.slaBreached.length} past SLA · ${f.amcVisitsDue} AMC visits due`,
    ...f.slaBreached.slice(0, 5).map((c) => `  • ${c.docNo} · ${c.customer}`),
  ];
  return lines.join("\n");
}

/** Optional one-paragraph summary by Claude (facts in, plain text out). Null when not configured or on any error. */
async function attentionNote(companyId: string, facts: BriefingFacts): Promise<string | null> {
  const cfg = aiConfig();
  if (cfg.mode !== "claude") return null;
  const t0 = Date.now();
  try {
    const res = await claude().beta.messages.create({
      model: cfg.model!, max_tokens: 2000, betas: [FALLBACK_BETA], fallbacks: "default", output_config: { effort: "low" },
      system: "You write a 2-3 sentence 'needs attention today' note for the owner of an Indian manufacturing and rental business, from the JSON facts given. Plain English, no greeting, no markdown, amounts in ₹ with Indian grouping. Only use the facts given.",
      messages: [{ role: "user", content: JSON.stringify(facts) }],
    });
    if (res.stop_reason === "refusal") return null;
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
    await prisma.aiToolCall.create({ data: { companyId, job: "briefing", tool: "briefing", input: { asOf: facts.asOf }, output: { text }, status: "OK", durationMs: Date.now() - t0 } });
    return text || null;
  } catch (e) {
    await prisma.aiToolCall.create({ data: { companyId, job: "briefing", tool: "briefing", input: { asOf: facts.asOf }, status: "ERROR", error: (e as Error).message?.slice(0, 300), durationMs: Date.now() - t0 } });
    return null;
  }
}

export async function buildBriefing(companyId: string, asOf = todayIst(), withAi = true) {
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { legalName: true, tradeName: true } });
  const name = company.tradeName ?? company.legalName;
  const facts = await briefingFacts(companyId, asOf);
  const note = withAi ? await attentionNote(companyId, facts) : null;
  const body = briefingText(facts, name);
  return { facts, note, text: note ? `${body.split("\n")[0]}\n\nNeeds attention: ${note}\n${body.split("\n").slice(1).join("\n")}` : body, company: name };
}

/** Send the briefing to the recipients the owner configured (e-mails and/or WhatsApp numbers). */
export async function sendBriefing(scheduleId: string, now = new Date()) {
  const s = await prisma.scheduledReport.findUniqueOrThrow({ where: { id: scheduleId } });
  const b = await buildBriefing(s.companyId, todayIst(now));
  const to = s.recipients.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
  const problems: string[] = [];
  for (const addr of to) {
    const channel = isEmail(addr) ? "EMAIL" : normaliseMobile(addr) ? "WHATSAPP" : null;
    if (!channel) { problems.push(`${addr} is not an e-mail or mobile number`); continue; }
    const log = await queueMessage(prisma, { companyId: s.companyId, channel, to: addr, templateKey: "ai.briefing", vars: { company: b.company, date: b.facts.asOf.split("-").reverse().join("-"), briefing: b.text }, entity: "ScheduledReport", entityId: s.id });
    const r = await deliver(log.id);
    if (r?.status !== "SENT") problems.push(`${addr}: ${r?.error ?? log.error ?? "queued"}`);
  }
  if (!to.length) problems.push("No recipients.");
  const status = problems.length ? problems.join("; ").slice(0, 300) : "OK";
  await prisma.scheduledReport.update({ where: { id: s.id }, data: { lastRunAt: now, lastStatus: status, nextRunAt: nextRunAt("DAILY", s.hour, null, now) } });
  return status;
}
