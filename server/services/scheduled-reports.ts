import { prisma } from "../db";
import { nextRunAt } from "@/lib/insights";
import { isEmail } from "@/lib/messaging";
import { paramsLabel, reportByKey, resolveParams, type ReportParams } from "../reports/catalog";
import { canRunReport, permissionsOf } from "../reports/access";
import { reportWorkbook } from "../reports/export";
import { deliver, queueMessage } from "./messaging";
import { BRIEFING_KEY, sendBriefing } from "../ai/briefing";

/** Worker: e-mail every scheduled report that is due, as an Excel attachment. */
export async function runDueReports(now = new Date()) {
  const due = await prisma.scheduledReport.findMany({ where: { isActive: true, nextRunAt: { lte: now } }, take: 50 });
  let sent = 0, failed = 0;
  for (const s of due) {
    if (s.reportKey === BRIEFING_KEY) {
      // the owner's daily briefing (Phase 5): facts by code, optional AI note, sent to the owner's chosen recipients
      try { (await sendBriefing(s.id, now)) === "OK" ? sent++ : failed++; }
      catch (e) { failed++; await prisma.scheduledReport.update({ where: { id: s.id }, data: { lastRunAt: now, lastStatus: (e as Error).message.slice(0, 300), nextRunAt: nextRunAt("DAILY", s.hour, null, now) } }); }
      continue;
    }
    const next = nextRunAt(s.frequency as "DAILY" | "WEEKLY" | "MONTHLY", s.hour, s.dayOf, now);
    let status = "OK";
    try {
      const def = reportByKey(s.reportKey);
      if (!def) throw new Error("This report no longer exists.");
      const perms = s.createdById ? await permissionsOf(s.createdById) : null;
      if (!perms || !canRunReport(perms, def)) throw new Error("The person who scheduled this report can no longer run it.");
      // rolling parameters: ranges cover the period since the previous run, as-of is today, period is last month
      const p = resolveParams(def, s.frequency === "MONTHLY" && def.params === "range" ? lastMonthRange(now) : ((s.params ?? {}) as ReportParams));
      const { buf, fileName, rows } = await reportWorkbook(s.companyId, def, p);
      const company = await prisma.company.findUnique({ where: { id: s.companyId }, select: { legalName: true, tradeName: true } });
      const to = s.recipients.split(/[,;\s]+/).map((x) => x.trim()).filter(isEmail);
      if (!to.length) throw new Error("No valid recipient e-mail.");
      for (const addr of to) {
        const log = await queueMessage(prisma, { companyId: s.companyId, channel: "EMAIL", to: addr, templateKey: "report.scheduled", vars: { report: s.name, period: paramsLabel(def, p), summary: `${rows} row${rows === 1 ? "" : "s"}.`, company: company?.tradeName ?? company?.legalName ?? "" }, entity: "ScheduledReport", entityId: s.id });
        const r = await deliver(log.id, [{ filename: fileName, content: buf, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }]);
        if (r?.status !== "SENT") status = `Not sent to ${addr}: ${r?.error ?? log.error ?? "queued"}`;
      }
    } catch (e) {
      status = (e as Error).message.slice(0, 300);
    }
    if (status === "OK") sent++; else failed++;
    await prisma.scheduledReport.update({ where: { id: s.id }, data: { lastRunAt: now, lastStatus: status, nextRunAt: next } });
  }
  return { due: due.length, sent, failed };
}

function lastMonthRange(now: Date) {
  const ist = new Date(now.getTime() + 5.5 * 3600000);
  const first = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - 1, 1));
  const last = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
}
