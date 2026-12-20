"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hashPassword } from "better-auth/crypto";
import { prisma } from "../db";
import { getPortalUser, requirePermission } from "../session";
import { writeAudit } from "../audit";
import { saveCall } from "../services/service-calls";
import { deliver, queueMessage } from "../services/messaging";
import { BusinessError } from "../services/types";
import { tempPassword } from "@/lib/platform";
import { publicUrl } from "@/lib/public-url";
import { run, type ActionResult } from "./_util";

// ── Customer side ────────────────────────────────────────

const portalCallSchema = z.object({
  equipmentId: z.string().optional().nullable(),
  description: z.string().trim().min(10, "Tell us a little more (at least 10 characters).").max(2000),
  contactName: z.string().trim().min(2, "Who should we call?").max(120),
  contactPhone: z.string().trim().regex(/^[+\d][\d\s-]{7,15}$/, "Enter a phone number."),
  urgent: z.boolean().default(false),
});

/** A customer raises a service call from the portal (source PORTAL). */
export async function portalRaiseCall(input: z.input<typeof portalCallSchema>): Promise<ActionResult<{ docNo: string }>> {
  return run(async () => {
    const p = await getPortalUser();
    if (!p) throw new BusinessError("Your session has ended. Please sign in again.");
    const v = portalCallSchema.parse(input);
    if (v.equipmentId) {
      const eq = await prisma.customerEquipment.findFirst({ where: { id: v.equipmentId, companyId: p.companyId, customerId: p.customerId, isActive: true } });
      if (!eq) throw new BusinessError("Pick one of your own machines.", { fieldErrors: { equipmentId: "Not found." } });
    }
    const recent = await prisma.serviceCall.count({ where: { companyId: p.companyId, customerId: p.customerId, source: "PORTAL", createdAt: { gte: new Date(Date.now() - 3600000) } } });
    if (recent >= 5) throw new BusinessError("You have raised several calls in the last hour. Our team will contact you shortly.");
    const fy = await prisma.financialYear.findFirst({ where: { companyId: p.companyId, isClosed: false, startDate: { lte: new Date() }, endDate: { gte: new Date() } } });
    if (!fy) throw new BusinessError("We cannot take requests online right now; please call us.");
    const call = await prisma.$transaction((tx) => saveCall({ companyId: p.companyId, user: null, branchId: null, fyId: fy.id }, {
      customerId: p.customerId, equipmentId: v.equipmentId || null, kind: "BREAKDOWN", priority: v.urgent ? "HIGH" : "NORMAL", source: "PORTAL",
      description: v.description, reportedBy: `${v.contactName} (portal: ${p.name})`, contactPhone: v.contactPhone,
    }, tx), { timeout: 30000 });
    revalidatePath("/portal/service");
    return { docNo: call.docNo };
  });
}

// ── Staff side (Settings → Customer portal) ───────────────

const inviteSchema = z.object({
  customerId: z.string().min(1, "Pick a customer."),
  name: z.string().trim().min(2, "Enter the person's name.").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid e-mail."),
  phone: z.string().trim().max(20).optional().nullable(),
  sendWhatsapp: z.boolean().default(false),
});

/**
 * Create a portal login for a customer contact and send the invitation.
 * The temporary password is shown once to staff and redacted from the message log after sending.
 */
export async function invitePortalUser(input: z.input<typeof inviteSchema>): Promise<ActionResult<{ id: string; password: string; sent: string[] }>> {
  return run(async () => {
    const actor = await requirePermission("settings.portal", "create");
    const v = inviteSchema.parse(input);
    const customer = await prisma.customer.findFirst({ where: { id: v.customerId, companyId: actor.companyId, isActive: true } });
    if (!customer) throw new BusinessError("Customer not found.", { fieldErrors: { customerId: "Not found." } });
    if (await prisma.user.findUnique({ where: { email: v.email } })) throw new BusinessError("This e-mail already has a login.", { fieldErrors: { email: "Already in use." } });
    const company = await prisma.company.findUniqueOrThrow({ where: { id: actor.companyId }, select: { legalName: true, tradeName: true } });
    const password = tempPassword();
    const hash = await hashPassword(password);
    const vars = { name: v.name, email: v.email, password, company: company.tradeName ?? company.legalName };
    const { user, logIds } = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { name: v.name, email: v.email, phone: v.phone || null, companyId: actor.companyId, customerId: customer.id, emailVerified: true, createdById: actor.id } });
      await tx.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: hash } });
      await writeAudit({ companyId: actor.companyId, user: actor, action: "create", entity: "PortalUser", entityId: user.id, label: `${v.name} · ${customer.name}`, after: { email: v.email, customer: customer.name } }, tx);
      const logIds: string[] = [];
      const base = { companyId: actor.companyId, toName: v.name, templateKey: "portal.invite", vars, linkUrl: publicUrl("/login?next=/portal"), entity: "Customer", entityId: customer.id, user: { id: actor.id, name: actor.name } } as const;
      logIds.push((await queueMessage(tx, { ...base, channel: "EMAIL", to: v.email })).id);
      if (v.sendWhatsapp) logIds.push((await queueMessage(tx, { ...base, channel: "WHATSAPP", to: v.phone })).id);
      return { user, logIds };
    });
    const sent: string[] = [];
    for (const id of logIds) {
      const r = await deliver(id);
      if (r?.status === "SENT") sent.push(r.channel === "EMAIL" ? "e-mail" : "WhatsApp");
      // never keep the password in the outbox
      const log = await prisma.messageLog.findUnique({ where: { id } });
      if (log) await prisma.messageLog.update({ where: { id }, data: { body: log.body.replaceAll(password, "••••••••"), ...(log.status === "QUEUED" ? { status: "FAILED", error: log.error ?? "Not sent at once; the temporary password was shown to staff instead." } : {}) } });
    }
    revalidatePath("/settings/portal");
    return { id: user.id, password, sent };
  });
}

const idSchema = z.object({ id: z.string().min(1) });

/** Turn a portal login on or off. Turning off also ends its sessions. */
export async function setPortalUserActive(input: { id: string; isActive: boolean }): Promise<ActionResult<void>> {
  return run(async () => {
    const actor = await requirePermission("settings.portal", "edit");
    const { id } = idSchema.parse(input);
    const u = await prisma.user.findFirst({ where: { id, companyId: actor.companyId, customerId: { not: null } } });
    if (!u) throw new BusinessError("Portal user not found.");
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { isActive: input.isActive } });
      if (!input.isActive) await tx.session.deleteMany({ where: { userId: id } });
      await writeAudit({ companyId: actor.companyId, user: actor, action: "status", entity: "PortalUser", entityId: id, label: u.name, before: { isActive: u.isActive }, after: { isActive: input.isActive } }, tx);
    });
    revalidatePath("/settings/portal");
  });
}

/** Issue a new temporary password (shown once to staff). */
export async function resetPortalPassword(input: { id: string }): Promise<ActionResult<{ password: string }>> {
  return run(async () => {
    const actor = await requirePermission("settings.portal", "edit");
    const { id } = idSchema.parse(input);
    const u = await prisma.user.findFirst({ where: { id, companyId: actor.companyId, customerId: { not: null } } });
    if (!u) throw new BusinessError("Portal user not found.");
    const password = tempPassword();
    const hash = await hashPassword(password);
    await prisma.$transaction(async (tx) => {
      await tx.account.updateMany({ where: { userId: id, providerId: "credential" }, data: { password: hash } });
      await tx.session.deleteMany({ where: { userId: id } });
      await writeAudit({ companyId: actor.companyId, user: actor, action: "update", entity: "PortalUser", entityId: id, label: `${u.name}: password reset` }, tx);
    });
    return { password };
  });
}
