"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "../db";
import { requirePermission, requireUser, type CurrentUser } from "../session";
import { writeAudit } from "../audit";
import { deliver, ensureTemplates, queueMessage, shareLink } from "../services/messaging";
import { renderAnyPdf, pdfEntity, type PdfKind } from "../pdf/any-pdf";
import { BusinessError } from "../services/types";
import { canAccessDoc } from "@/lib/doc-access";
import { can } from "@/lib/permissions";
import { DOC_TYPES } from "@/lib/number-series";
import { missingVars, NOTIFY_KINDS, type NotifyPrefs } from "@/lib/messaging";
import { formatDate, formatIndianNumber } from "@/lib/format";
import { run, type ActionResult } from "./_util";

// ── Send a document to the customer ──────────────────────

const sendSchema = z.object({
  kind: z.enum(["doc", "tc", "lab", "site"]),
  id: z.string().min(1),
  channel: z.enum(["EMAIL", "WHATSAPP"]),
  to: z.string().trim().min(3, "Enter where to send it."),
  toName: z.string().trim().max(120).optional().nullable(),
  body: z.string().trim().max(4000).optional().nullable(),
  subject: z.string().trim().max(200).optional().nullable(),
});

const KIND_MODULE: Record<Exclude<PdfKind, "doc">, string> = { tc: "make.qc", lab: "serve.lab", site: "serve.site-report" };

/** Who the document is for and the template variables, after a permission check. */
async function docContext(user: CurrentUser, kind: PdfKind, id: string) {
  const company = await prisma.company.findUniqueOrThrow({ where: { id: user.companyId }, select: { legalName: true, tradeName: true } });
  const base = { sender: user.name, company: company.tradeName ?? company.legalName };
  if (kind === "doc") {
    const d = await prisma.salesDoc.findFirst({ where: { id, companyId: user.companyId }, include: { customer: { select: { email: true, phone: true } } } });
    if (!d || !canAccessDoc(user.permissions, d.docType, d.kind)) throw new BusinessError("Document not found.");
    const contact = d.contactId ? await prisma.customerContact.findUnique({ where: { id: d.contactId }, select: { email: true, phone: true } }) : null;
    if (["DRAFT", "PENDING_APPROVAL", "CANCELLED", "REJECTED"].includes(d.status)) throw new BusinessError("Only approved documents can be sent to the customer.");
    const label = (DOC_TYPES as Record<string, { label: string }>)[d.docType]?.label ?? d.docType;
    return {
      entity: "SalesDoc", label: `${label} ${d.docNo}`, customerId: d.customerId,
      email: contact?.email || d.customer.email, phone: contact?.phone || d.customer.phone, name: d.contactName ?? d.customerName,
      vars: { ...base, customer: d.customerName, docLabel: label, docNo: d.docNo, docDate: formatDate(d.docDate), amount: formatIndianNumber(d.grandTotal.toString()) },
      after: async () => { if (d.status === "APPROVED" && d.docType !== "TI") await prisma.salesDoc.update({ where: { id }, data: { status: "SENT", sentAt: new Date() } }); else if (!d.sentAt) await prisma.salesDoc.update({ where: { id }, data: { sentAt: new Date() } }); },
    };
  }
  if (!can(user.permissions, KIND_MODULE[kind], "view")) throw new BusinessError("Document not found.");
  const r = await renderAnyPdf(user.companyId, kind, id);
  if (!r) throw new BusinessError("Document not found.");
  const label = kind === "tc" ? "Test certificate" : kind === "lab" ? "Oil test report" : "Service report";
  let customerId: string | null = null;
  let customerName = "";
  if (kind === "lab") { const l = await prisma.labReport.findUniqueOrThrow({ where: { id } }); if (l.status !== "ISSUED") throw new BusinessError("Issue the lab report before sending it."); customerId = l.customerId; customerName = l.customerName; }
  if (kind === "site") { const s = await prisma.siteReport.findUniqueOrThrow({ where: { id }, include: { visit: { include: { call: true } } } }); customerId = s.visit.call.customerId; customerName = s.visit.call.customerName; }
  if (kind === "tc") { const t = await prisma.testCertificate.findUniqueOrThrow({ where: { id } }); if (t.status !== "ISSUED") throw new BusinessError("Issue the test certificate before sending it."); customerName = t.customerName ?? ""; }
  const cust = customerId ? await prisma.customer.findUnique({ where: { id: customerId }, select: { email: true, phone: true } }) : null;
  return {
    entity: pdfEntity(kind), label: `${label} ${r.docNo}`, customerId, email: cust?.email ?? null, phone: cust?.phone ?? null, name: customerName,
    vars: { ...base, customer: customerName || "Sir/Madam", docLabel: label, docNo: r.docNo, docDate: formatDate(new Date()), amount: "—" },
    after: async () => {},
  };
}

/** Defaults for the Send dialog: recipient, rendered message and any template gaps. */
export async function sendDefaults(input: { kind: PdfKind; id: string }): Promise<ActionResult<{ email: string; phone: string; name: string; subject: string; emailBody: string; whatsappBody: string; label: string; missing: string[] }>> {
  return run(async () => {
    const user = await requireUser();
    const c = await docContext(user, input.kind, input.id);
    await ensureTemplates(prisma, user.companyId);
    const tpls = await prisma.messageTemplate.findMany({ where: { companyId: user.companyId, key: "doc.send" } });
    const link = shareLink(input.kind, input.id);
    const vars = { ...c.vars, link };
    const fill = (s: string | null | undefined) => (s ?? "").replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => String((vars as Record<string, unknown>)[k] ?? ""));
    const e = tpls.find((t) => t.channel === "EMAIL");
    const w = tpls.find((t) => t.channel === "WHATSAPP");
    return {
      email: c.email ?? "", phone: c.phone ?? "", name: c.name, label: c.label,
      subject: fill(e?.subject), emailBody: fill(e?.body), whatsappBody: fill(w?.body),
      missing: [...new Set([...missingVars(e?.body ?? "", vars), ...missingVars(w?.body ?? "", vars)])],
    };
  });
}

/** Send a document PDF by e-mail (attached) or WhatsApp (with a 14-day link). */
export async function sendDocument(input: z.input<typeof sendSchema>): Promise<ActionResult<{ status: string; error: string | null }>> {
  return run(async () => {
    const user = await requireUser();
    const v = sendSchema.parse(input);
    const c = await docContext(user, v.kind, v.id);
    const link = shareLink(v.kind, v.id);
    const log = await prisma.$transaction(async (tx) => {
      const m = await queueMessage(tx, {
        companyId: user.companyId, channel: v.channel, to: v.to, toName: v.toName ?? c.name, templateKey: "doc.send", vars: c.vars, linkUrl: link,
        subject: v.subject || undefined, body: v.body || undefined, entity: c.entity, entityId: v.id, user: { id: user.id, name: user.name },
      });
      await writeAudit({ companyId: user.companyId, user, action: "send", entity: c.entity, entityId: v.id, label: `${c.label} → ${v.channel === "EMAIL" ? "e-mail" : "WhatsApp"} ${m.toAddress}` }, tx);
      return m;
    });
    if (log.status === "SKIPPED") throw new BusinessError(log.error ?? "Not sent.", { fieldErrors: { to: log.error ?? "Check the address." } });
    const pdf = v.channel === "EMAIL" ? await renderAnyPdf(user.companyId, v.kind, v.id) : null;
    const r = await deliver(log.id, pdf ? [{ filename: pdf.fileName, content: pdf.buf, contentType: "application/pdf" }] : undefined);
    if (r?.status === "SENT") await c.after();
    revalidatePath("/settings/messaging");
    return { status: r?.status ?? log.status, error: r?.error ?? null };
  });
}

// ── Templates & outbox (Settings → Messaging) ─────────────

const tplSchema = z.object({
  id: z.string().min(1),
  subject: z.string().trim().max(200).optional().nullable(),
  body: z.string().trim().min(5, "The message cannot be empty.").max(4000),
  providerTemplate: z.string().trim().max(120).optional().nullable(),
  isActive: z.boolean(),
});

export async function saveMessageTemplate(input: z.input<typeof tplSchema>): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requirePermission("settings.messaging", "edit");
    const v = tplSchema.parse(input);
    const t = await prisma.messageTemplate.findFirst({ where: { id: v.id, companyId: user.companyId } });
    if (!t) throw new BusinessError("Template not found.");
    if (t.channel === "EMAIL" && !v.subject) throw new BusinessError("E-mails need a subject.", { fieldErrors: { subject: "Required for e-mail." } });
    await prisma.$transaction(async (tx) => {
      await tx.messageTemplate.update({ where: { id: t.id }, data: { subject: t.channel === "EMAIL" ? v.subject : null, body: v.body, providerTemplate: v.providerTemplate || null, isActive: v.isActive, updatedById: user.id } });
      await writeAudit({ companyId: user.companyId, user, action: "update", entity: "MessageTemplate", entityId: t.id, label: `${t.name} (${t.channel})`, before: { subject: t.subject, body: t.body, isActive: t.isActive }, after: { subject: v.subject, body: v.body, isActive: v.isActive } }, tx);
    });
    revalidatePath("/settings/messaging");
  });
}

/** Re-queue a failed message for another attempt now. */
export async function retryMessage(input: { id: string }): Promise<ActionResult<{ status: string }>> {
  return run(async () => {
    const user = await requirePermission("settings.messaging", "edit");
    const m = await prisma.messageLog.findFirst({ where: { id: input.id, companyId: user.companyId } });
    if (!m) throw new BusinessError("Message not found.");
    if (m.status !== "FAILED") throw new BusinessError("Only failed messages can be retried.");
    if (m.templateKey === "portal.invite") throw new BusinessError("Invitations are not re-sent from the log; reset the portal password instead.");
    await prisma.messageLog.update({ where: { id: m.id }, data: { status: "QUEUED", nextAttemptAt: new Date(), attempts: 0 } });
    const r = await deliver(m.id);
    revalidatePath("/settings/messaging");
    return { status: r?.status ?? "QUEUED" };
  });
}

/** Test the configured provider with a short message to an address the user types. */
export async function sendTestMessage(input: { channel: "EMAIL" | "WHATSAPP"; to: string }): Promise<ActionResult<{ status: string; error: string | null }>> {
  return run(async () => {
    const user = await requirePermission("settings.messaging", "edit");
    const log = await prisma.messageLog.create({ data: { companyId: user.companyId, channel: input.channel, toAddress: input.to.trim(), subject: "Test message from Sumesh ERP", body: "This is a test message. If you received it, messaging works.", status: "QUEUED", createdById: user.id, createdByName: user.name, entity: "Test" } });
    const r = await deliver(log.id);
    revalidatePath("/settings/messaging");
    return { status: r?.status ?? "QUEUED", error: r?.error ?? null };
  });
}

// ── Notification centre ──────────────────────────────────

const prefsSchema = z.record(z.string(), z.object({ email: z.boolean().optional(), whatsapp: z.boolean().optional() }));

export async function saveNotifyPrefs(input: NotifyPrefs): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requireUser();
    const v = prefsSchema.parse(input);
    const clean = Object.fromEntries(Object.entries(v).filter(([k]) => k in NOTIFY_KINDS));
    await prisma.user.update({ where: { id: user.id }, data: { notifyPrefs: clean } });
    revalidatePath("/notifications");
  });
}

export async function dismissNotification(input: { id: string }): Promise<ActionResult<void>> {
  return run(async () => {
    const user = await requireUser();
    await prisma.notification.deleteMany({ where: { id: input.id, userId: user.id } });
    revalidatePath("/notifications");
    revalidatePath("/", "layout");
  });
}
