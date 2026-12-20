import { prisma } from "../db";
import { messagingDisabled, providerFor, type OutMessage } from "../integrations/messaging";
import { DEFAULT_TEMPLATES, channelsFor, isEmail, nextRetry, normaliseMobile, renderTemplate, type Channel, type NotifyPrefs } from "@/lib/messaging";
import { publicUrl } from "@/lib/public-url";
import { signShareToken } from "@/lib/platform";
import { BusinessError, type Tx } from "./types";

/** Create the default message templates for a company (idempotent). */
export async function ensureTemplates(tx: Tx, companyId: string) {
  const existing = await tx.messageTemplate.findMany({ where: { companyId }, select: { key: true, channel: true } });
  const have = new Set(existing.map((e) => `${e.key}:${e.channel}`));
  const data = DEFAULT_TEMPLATES.flatMap((t) => t.channels.filter((c) => !have.has(`${t.key}:${c}`)).map((c) => ({
    companyId, key: t.key, channel: c, name: t.name, subject: c === "EMAIL" ? t.subject ?? null : null,
    // WhatsApp messages are short: drop the e-mail sign-off lines
    body: c === "WHATSAPP" ? t.body.replace(/\n\nRegards,\n\{\{sender\}\}\n/, "\n\n").replace(/^Dear /, "Hello ") : t.body,
  })));
  if (data.length) await tx.messageTemplate.createMany({ data });
}

export type QueueInput = {
  companyId: string; channel: Channel; to: string | null | undefined; toName?: string | null;
  templateKey?: string; vars?: Record<string, string | number | null | undefined>;
  subject?: string | null; body?: string; linkUrl?: string | null;
  entity?: string | null; entityId?: string | null; user?: { id: string; name: string } | null;
};

/** Put a message in the outbox. A bad address is logged as SKIPPED with the reason, never silently dropped. */
export async function queueMessage(tx: Tx, m: QueueInput) {
  let subject = m.subject ?? null;
  let body = m.body ?? "";
  let providerTemplate: string | null = null;
  if (m.templateKey) {
    await ensureTemplates(tx, m.companyId);
    const t = await tx.messageTemplate.findFirst({ where: { companyId: m.companyId, key: m.templateKey, channel: m.channel, isActive: true } });
    if (!t) throw new BusinessError(`No active ${m.channel === "EMAIL" ? "e-mail" : "WhatsApp"} template "${m.templateKey}".`);
    const vars = { ...(m.vars ?? {}), link: m.linkUrl ?? m.vars?.link ?? "" };
    subject = subject ?? (t.subject ? renderTemplate(t.subject, vars) : null);
    body = m.body ?? renderTemplate(t.body, vars);
    providerTemplate = t.providerTemplate;
  }
  const raw = (m.to ?? "").trim();
  const to = m.channel === "WHATSAPP" ? normaliseMobile(raw) : isEmail(raw) ? raw.toLowerCase() : null;
  const skipped = !to ? `No valid ${m.channel === "WHATSAPP" ? "mobile number" : "e-mail address"}${raw ? ` (${raw})` : ""}.` : messagingDisabled() ? "Messaging is turned off (MESSAGING_DISABLED)." : null;
  return tx.messageLog.create({
    data: {
      companyId: m.companyId, channel: m.channel, toAddress: to ?? raw ?? "—", toName: m.toName ?? null, templateKey: m.templateKey ?? null, subject, body,
      linkUrl: m.linkUrl ?? null, status: skipped ? "SKIPPED" : "QUEUED", error: skipped, provider: providerTemplate ? `template:${providerTemplate}` : null,
      entity: m.entity ?? null, entityId: m.entityId ?? null, createdById: m.user?.id ?? null, createdByName: m.user?.name ?? "System",
    },
  });
}

/** Send one queued message now. Failed sends are re-queued with back-off; after the last retry they stay FAILED. */
export async function deliver(id: string, attachments?: OutMessage["attachments"]) {
  const m = await prisma.messageLog.findUnique({ where: { id } });
  if (!m || m.status !== "QUEUED") return m;
  const provider = providerFor(m.channel as Channel);
  const providerTemplate = m.provider?.startsWith("template:") ? m.provider.slice(9) : null;
  const r = await provider.send({ to: m.toAddress, toName: m.toName, subject: m.subject, body: m.body, providerTemplate, attachments });
  const attempts = m.attempts + 1;
  if (r.ok) return prisma.messageLog.update({ where: { id }, data: { status: "SENT", provider: provider.name, providerRef: r.ref, attempts, sentAt: new Date(), error: null } });
  const retryAt = r.retry ? nextRetry(attempts) : null;
  return prisma.messageLog.update({ where: { id }, data: { status: retryAt ? "QUEUED" : "FAILED", provider: provider.name, error: r.error, attempts, nextAttemptAt: retryAt ?? new Date() } });
}

/** Worker: send queued messages whose retry time has come. */
export async function dispatchQueued(limit = 50) {
  const due = await prisma.messageLog.findMany({ where: { status: "QUEUED", nextAttemptAt: { lte: new Date() } }, orderBy: { createdAt: "asc" }, take: limit, select: { id: true } });
  let sent = 0, failed = 0;
  for (const { id } of due) {
    const r = await deliver(id);
    if (r?.status === "SENT") sent++; else if (r?.status === "FAILED") failed++;
  }
  return { picked: due.length, sent, failed };
}

/** Route an in-app notification to e-mail / WhatsApp for users who asked for it. */
export async function fanOutNotification(tx: Tx, companyId: string, userIds: string[], n: { kind: string; title: string; body?: string | null; href?: string | null }) {
  if (!userIds.length) return;
  const users = await tx.user.findMany({ where: { id: { in: userIds }, isActive: true }, select: { id: true, name: true, email: true, phone: true, notifyPrefs: true } });
  const kind = n.kind === "attention" && /approv/i.test(n.title) ? "approval" : n.kind;
  for (const u of users) {
    for (const ch of channelsFor(u.notifyPrefs as NotifyPrefs | null, kind)) {
      await queueMessage(tx, { companyId, channel: ch, to: ch === "EMAIL" ? u.email : u.phone, toName: u.name, templateKey: "notify.digest", vars: { title: n.title, body: n.body ?? "" }, linkUrl: n.href ? publicUrl(n.href) : null, entity: "Notification" });
    }
  }
}

const shareSecret = () => process.env.BETTER_AUTH_SECRET || "dev-secret";
/** A 14-day public link to a document PDF, for WhatsApp and e-mail. */
export function shareLink(kind: "doc" | "tc" | "lab" | "site", id: string, days = 14): string {
  return publicUrl(`/api/public/share/${signShareToken(shareSecret(), kind, id, new Date(Date.now() + days * 86400000))}`);
}
export const shareSecretForVerify = shareSecret;
