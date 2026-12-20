"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "../db";
import { requirePermission, requireUser } from "../session";
import { writeAudit } from "../audit";
import { BusinessError } from "../services/types";
import { saveTender, setTenderStatus, markEmdRefunded, type TenderInput } from "../services/tenders";
import { paramsLabel, reportByKey, resolveParams, type ReportParams, type ReportResult } from "../reports/catalog";
import { canRunReport } from "../reports/access";
import { nextRunAt } from "@/lib/insights";
import { isEmail } from "@/lib/messaging";
import { run, serviceCtx, type ActionResult } from "./_util";

// ── Reports ──────────────────────────────────────────────

export async function runReportAction(input: { key: string; params: ReportParams }): Promise<ActionResult<ReportResult & { label: string; params: Required<ReportParams> }>> {
  return run(async () => {
    const user = await requirePermission("insights.reports", "view");
    const def = reportByKey(input.key);
    if (!def || !canRunReport(user.permissions, def)) throw new BusinessError("You cannot run this report.");
    const p = resolveParams(def, input.params ?? {});
    const r = await def.run(user.companyId, p);
    return { ...r, label: paramsLabel(def, p), params: p };
  });
}

const scheduleSchema = z.object({
  id: z.string().optional().nullable(),
  reportKey: z.string().min(1),
  name: z.string().trim().min(2, "Name the schedule.").max(120),
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY"]),
  dayOf: z.number().int().min(0).max(28).optional().nullable(),
  hour: z.number().int().min(0).max(23),
  recipients: z.string().trim().min(3, "Add at least one e-mail."),
  params: z.record(z.string(), z.string()).optional().nullable(),
});

/** Schedule a report by e-mail. It always runs with the scheduler's own permissions. */
export async function saveScheduledReport(input: z.input<typeof scheduleSchema>): Promise<ActionResult<{ id: string; nextRunAt: string }>> {
  return run(async () => {
    const user = await requirePermission("insights.reports", input.id ? "edit" : "create");
    const v = scheduleSchema.parse(input);
    const def = reportByKey(v.reportKey);
    if (!def || !canRunReport(user.permissions, def)) throw new BusinessError("You cannot run this report.");
    const emails = v.recipients.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
    const bad = emails.filter((e) => !isEmail(e));
    if (!emails.length || bad.length) throw new BusinessError("Check the e-mail addresses.", { fieldErrors: { recipients: bad.length ? `Not valid: ${bad.join(", ")}` : "Required" } });
    if (emails.length > 10) throw new BusinessError("Up to 10 recipients.", { fieldErrors: { recipients: "Too many" } });
    const dayOf = v.frequency === "DAILY" ? null : v.frequency === "WEEKLY" ? Math.min(6, v.dayOf ?? 1) : Math.max(1, v.dayOf ?? 1);
    const next = nextRunAt(v.frequency, v.hour, dayOf, new Date());
    const data = { reportKey: v.reportKey, name: v.name, frequency: v.frequency, dayOf, hour: v.hour, recipients: emails.join(", "), params: v.params ?? undefined, nextRunAt: next, isActive: true };
    const id = await prisma.$transaction(async (tx) => {
      if (v.id) {
        const s = await tx.scheduledReport.findFirst({ where: { id: v.id, companyId: user.companyId } });
        if (!s) throw new BusinessError("Schedule not found.");
        if (s.createdById !== user.id && user.roleKey !== "owner") throw new BusinessError("Only the person who set this up (or the owner) can change it.");
        await tx.scheduledReport.update({ where: { id: s.id }, data });
        await writeAudit({ companyId: user.companyId, user, action: "update", entity: "ScheduledReport", entityId: s.id, label: v.name, before: s, after: data }, tx);
        return s.id;
      }
      const s = await tx.scheduledReport.create({ data: { ...data, companyId: user.companyId, createdById: user.id, createdByName: user.name } });
      await writeAudit({ companyId: user.companyId, user, action: "create", entity: "ScheduledReport", entityId: s.id, label: v.name, after: data }, tx);
      return s.id;
    });
    revalidatePath("/insights/reports");
    return { id, nextRunAt: next.toISOString() };
  });
}

export async function deleteScheduledReport(input: { id: string }): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requirePermission("insights.reports", "edit");
    const s = await prisma.scheduledReport.findFirst({ where: { id: input.id, companyId: user.companyId } });
    if (!s) throw new BusinessError("Schedule not found.");
    if (s.createdById !== user.id && user.roleKey !== "owner") throw new BusinessError("Only the person who set this up (or the owner) can remove it.");
    await prisma.$transaction(async (tx) => {
      await tx.scheduledReport.delete({ where: { id: s.id } });
      await writeAudit({ companyId: user.companyId, user, action: "delete", entity: "ScheduledReport", entityId: s.id, label: s.name }, tx);
    });
    revalidatePath("/insights/reports");
  });
}

// ── Saved filters (any list page) ────────────────────────

const filterSchema = z.object({ path: z.string().regex(/^\/[\w/-]*$/), name: z.string().trim().min(1, "Name it.").max(60), query: z.string().max(1000), shared: z.boolean().default(false) });

export async function saveFilter(input: z.input<typeof filterSchema>): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requireUser();
    const v = filterSchema.parse(input);
    if (v.shared && user.roleKey !== "owner") throw new BusinessError("Only the owner can share a filter with everyone.");
    const count = await prisma.savedFilter.count({ where: { userId: user.id, path: v.path } });
    if (count >= 20) throw new BusinessError("You have 20 saved filters here already; remove one first.");
    const f = await prisma.savedFilter.create({ data: { companyId: user.companyId, userId: user.id, path: v.path, name: v.name, query: v.query.replace(/^\?/, ""), shared: v.shared } });
    revalidatePath(v.path);
    return { id: f.id };
  });
}

export async function deleteFilter(input: { id: string }): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requireUser();
    const f = await prisma.savedFilter.findFirst({ where: { id: input.id, companyId: user.companyId } });
    if (!f || (f.userId !== user.id && user.roleKey !== "owner")) throw new BusinessError("Filter not found.");
    await prisma.savedFilter.delete({ where: { id: f.id } });
    revalidatePath(f.path);
  });
}

export async function listFilters(path: string) {
  const user = await requireUser();
  return prisma.savedFilter.findMany({ where: { companyId: user.companyId, path, OR: [{ userId: user.id }, { shared: true }] }, orderBy: { name: "asc" }, select: { id: true, name: true, query: true, shared: true, userId: true } });
}

// ── Tenders ──────────────────────────────────────────────

export async function saveTenderAction(input: TenderInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const user = await requirePermission("sell.tender", input.id ? "edit" : "create");
    const ctx = await serviceCtx(user);
    const t = await prisma.$transaction((tx) => saveTender(ctx, input, tx));
    revalidatePath("/sell/tenders");
    return { id: t.id };
  });
}

export async function setTenderStatusAction(input: { id: string; status: string; note?: string }): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requirePermission("sell.tender", "edit");
    const ctx = await serviceCtx(user);
    await prisma.$transaction((tx) => setTenderStatus(ctx, input.id, input.status, input.note, tx));
    revalidatePath("/sell/tenders");
  });
}

export async function markEmdRefundedAction(input: { id: string; on: string }): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requirePermission("sell.tender", "edit");
    const ctx = await serviceCtx(user);
    await prisma.$transaction((tx) => markEmdRefunded(ctx, input.id, input.on, tx));
    revalidatePath("/sell/tenders");
  });
}
