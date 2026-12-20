"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "../db";
import { requirePermission, requireUser } from "../session";
import { writeAudit } from "../audit";
import { BusinessError } from "../services/types";
import { scanVendorBill, quoteFromEnquiry, type BillProposal } from "../ai/jobs";
import { draftPurchaseBill } from "../ai/drafts";
import { BRIEFING_KEY, buildBriefing, sendBriefing } from "../ai/briefing";
import { nextRunAt } from "@/lib/insights";
import { isEmail, normaliseMobile } from "@/lib/messaging";
import { run, serviceCtx, type ActionResult } from "./_util";

// ── Assistant history (own conversations only) ──────────────

export type ConversationRow = { id: string; title: string; updatedAt: string; provider: string };
export type StoredMessage = { id: string; role: "user" | "assistant"; content: string; links: { label: string; href: string }[]; drafts: { id: string; docNo: string; href: string; label: string }[]; at: string };

export async function listConversations(): Promise<ActionResult<ConversationRow[]>> {
  return run(async () => {
    const user = await requireUser();
    const rows = await prisma.aiConversation.findMany({ where: { companyId: user.companyId, userId: user.id, archived: false }, orderBy: { updatedAt: "desc" }, take: 30, select: { id: true, title: true, updatedAt: true, provider: true } });
    return rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() }));
  });
}

export async function loadConversation(id: string): Promise<ActionResult<StoredMessage[]>> {
  return run(async () => {
    const user = await requireUser();
    const c = await prisma.aiConversation.findFirst({ where: { id, companyId: user.companyId, userId: user.id }, include: { messages: { orderBy: { createdAt: "asc" }, take: 200 } } });
    if (!c) throw new BusinessError("Conversation not found.");
    return c.messages.map((m) => ({ id: m.id, role: m.role === "assistant" ? "assistant" : "user", content: m.content, links: (m.links as StoredMessage["links"] | null) ?? [], drafts: (m.drafts as StoredMessage["drafts"] | null) ?? [], at: m.createdAt.toISOString() }));
  });
}

export async function archiveConversation(id: string): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requireUser();
    const r = await prisma.aiConversation.updateMany({ where: { id, companyId: user.companyId, userId: user.id }, data: { archived: true } });
    if (!r.count) throw new BusinessError("Conversation not found.");
  });
}

// ── Vendor bill scan → draft bill ───────────────────────────

export async function scanBillAction(form: FormData): Promise<ActionResult<BillProposal>> {
  return run(async () => {
    const user = await requirePermission("buy.bill", "create");
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) throw new BusinessError("Choose the bill file.");
    return scanVendorBill(await serviceCtx(user), { name: file.name, type: file.type, bytes: Buffer.from(await file.arrayBuffer()) });
  });
}

const billLine = z.object({ itemId: z.string().nullable(), description: z.string().trim().min(1, "Description is required"), hsnSac: z.string().trim().regex(/^\d{4,8}$/, "HSN/SAC is 4–8 digits"), uomCode: z.string().min(1), qty: z.string(), rate: z.string(), taxRatePct: z.string() });
const billDraft = z.object({
  vendorId: z.string().min(1, "Pick the vendor"),
  invoiceNo: z.string().trim().min(1, "Enter the vendor's invoice number"),
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().or(z.literal("")),
  lines: z.array(billLine).min(1, "Add at least one line"),
  scanKey: z.string().regex(/^[\w-]+\/ai-scans\/[\w.\-]+$/).nullable(),
  fileName: z.string().nullable(), contentType: z.string().nullable(), sizeBytes: z.number().nullable(),
  warnings: z.array(z.string()).max(30),
});

export async function createBillFromScan(input: z.input<typeof billDraft>): Promise<ActionResult<{ id: string; docNo: string; href: string }>> {
  return run(async () => {
    const user = await requirePermission("buy.bill", "create");
    const v = billDraft.parse(input);
    if (v.scanKey && !v.scanKey.startsWith(`${user.companyId}/`)) throw new BusinessError("That scan belongs to another company.");
    const r = await draftPurchaseBill(await serviceCtx(user), { ...v, invoiceDate: v.invoiceDate || null });
    revalidatePath("/buy/bills");
    return r;
  });
}

// ── Enquiry e-mail → draft quotation ────────────────────────

export async function quoteFromEnquiryAction(input: { enquiry: string; customerId?: string | null }): Promise<ActionResult<{ id: string; docNo: string; href: string; customerName: string; provider: string; note: string | null; openQuestions: string[] }>> {
  return run(async () => {
    const user = await requirePermission("sell.quotation", "create");
    const r = await quoteFromEnquiry(await serviceCtx(user), { enquiry: String(input.enquiry ?? ""), customerId: input.customerId || null });
    revalidatePath("/sell/quotations");
    return { id: r.id, docNo: r.docNo, href: r.href, customerName: r.customerName, provider: r.provider, note: r.note, openQuestions: r.openQuestions };
  });
}

// ── Owner briefing ──────────────────────────────────────────

const briefingSchema = z.object({ isActive: z.boolean(), hour: z.coerce.number().int().min(5).max(22), recipients: z.string().trim().max(1000) });

export async function saveBriefingSchedule(input: z.input<typeof briefingSchema>): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requirePermission("insights.cockpit", "edit");
    const v = briefingSchema.parse(input);
    const list = v.recipients.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
    const bad = list.filter((x) => !isEmail(x) && !normaliseMobile(x));
    if (bad.length) throw new BusinessError(`Not an e-mail or mobile number: ${bad.join(", ")}`, { fieldErrors: { recipients: "E-mails or 10-digit mobile numbers, separated by commas" } });
    if (v.isActive && !list.length) throw new BusinessError("Add at least one recipient.", { fieldErrors: { recipients: "Required" } });
    const existing = await prisma.scheduledReport.findFirst({ where: { companyId: user.companyId, reportKey: BRIEFING_KEY } });
    const data = { isActive: v.isActive, hour: v.hour, recipients: list.join(", "), frequency: "DAILY", nextRunAt: v.isActive ? nextRunAt("DAILY", v.hour, null, new Date()) : null };
    const s = existing
      ? await prisma.scheduledReport.update({ where: { id: existing.id }, data })
      : await prisma.scheduledReport.create({ data: { ...data, companyId: user.companyId, reportKey: BRIEFING_KEY, name: "Owner briefing", createdById: user.id, createdByName: user.name } });
    await writeAudit({ companyId: user.companyId, user, action: existing ? "update" : "create", entity: "ScheduledReport", entityId: s.id, label: "Owner briefing schedule", before: existing ? { isActive: existing.isActive, hour: existing.hour, recipients: existing.recipients } : undefined, after: { isActive: s.isActive, hour: s.hour, recipients: s.recipients } });
    revalidatePath("/insights/briefing");
  });
}

/** Send now: a person clicked the button, to the recipients the owner saved. */
export async function sendBriefingNow(): Promise<ActionResult<{ status: string }>> {
  return run(async () => {
    const user = await requirePermission("insights.cockpit", "edit");
    const s = await prisma.scheduledReport.findFirst({ where: { companyId: user.companyId, reportKey: BRIEFING_KEY } });
    if (!s || !s.recipients.trim()) throw new BusinessError("Save the recipients first.");
    const status = await sendBriefing(s.id);
    await writeAudit({ companyId: user.companyId, user, action: "send", entity: "ScheduledReport", entityId: s.id, label: `Owner briefing sent now (${status === "OK" ? "OK" : "with problems"})` });
    revalidatePath("/insights/briefing");
    return { status };
  });
}

export async function refreshBriefingNote(): Promise<ActionResult<{ text: string; note: string | null }>> {
  return run(async () => {
    const user = await requirePermission("insights.cockpit", "view");
    const b = await buildBriefing(user.companyId, undefined, true);
    return { text: b.text, note: b.note };
  });
}
