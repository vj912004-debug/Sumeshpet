import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { can } from "@/lib/permissions";
import { ensureTemplates } from "@/server/services/messaging";
import { providerStatus } from "@/server/integrations/messaging";
import { DEFAULT_TEMPLATES } from "@/lib/messaging";
import { MessagingView } from "./messaging-view";

export const metadata: Metadata = { title: "Messaging" };

export default async function MessagingPage() {
  const me = await requirePagePermission("settings.messaging", "view");
  await ensureTemplates(prisma, me.companyId);
  const [templates, logs] = await Promise.all([
    prisma.messageTemplate.findMany({ where: { companyId: me.companyId }, orderBy: [{ key: "asc" }, { channel: "asc" }] }),
    prisma.messageLog.findMany({ where: { companyId: me.companyId }, orderBy: { createdAt: "desc" }, take: 400 }),
  ]);
  const vars = Object.fromEntries(DEFAULT_TEMPLATES.map((t) => [t.key, t.vars]));
  return (
    <MessagingView
      canEdit={can(me.permissions, "settings.messaging", "edit")}
      status={providerStatus()}
      templates={templates.map((t) => ({ id: t.id, key: t.key, channel: t.channel, name: t.name, subject: t.subject, body: t.body, providerTemplate: t.providerTemplate, isActive: t.isActive, updatedAt: t.updatedAt.toISOString(), vars: vars[t.key] ?? [] }))}
      logs={logs.map((l) => ({ id: l.id, at: l.createdAt.toISOString(), channel: l.channel, to: l.toAddress, toName: l.toName, templateKey: l.templateKey, subject: l.subject, body: l.body, status: l.status, provider: l.provider, error: l.error, attempts: l.attempts, sentAt: l.sentAt?.toISOString() ?? null, by: l.createdByName, entity: l.entity, linkUrl: l.linkUrl }))}
    />
  );
}
