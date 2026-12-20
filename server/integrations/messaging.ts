/**
 * E-mail and WhatsApp providers (adapter seam, like the GSP adapter).
 *
 * - sandbox (default): nothing leaves the server; the message is marked sent in
 *   the message log with a sandbox reference so flows can be tested end to end.
 * - WhatsApp Business Cloud API: WHATSAPP_PROVIDER=meta, WHATSAPP_TOKEN,
 *   WHATSAPP_PHONE_NUMBER_ID. Free-form text works inside the 24-hour customer
 *   window; outside it, set an approved providerTemplate on the message template.
 * - SMTP: EMAIL_PROVIDER=smtp, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM.
 * Set MESSAGING_DISABLED=true to turn every channel off (messages are logged as skipped).
 */
import { createHash } from "node:crypto";

export type OutMessage = { to: string; toName?: string | null; subject?: string | null; body: string; providerTemplate?: string | null; attachments?: { filename: string; content: Buffer; contentType: string }[] };
export type SendResult = { ok: true; ref: string } | { ok: false; error: string; retry: boolean };

export interface ChannelProvider { name: string; send(m: OutMessage): Promise<SendResult> }

const ref = (prefix: string, m: OutMessage) => `${prefix}-${createHash("sha1").update(`${m.to}|${m.subject ?? ""}|${m.body}|${Date.now()}`).digest("hex").slice(0, 12)}`;

export const sandboxWhatsapp: ChannelProvider = { name: "sandbox", send: async (m) => ({ ok: true, ref: ref("wa-sbx", m) }) };
export const sandboxEmail: ChannelProvider = { name: "sandbox", send: async (m) => ({ ok: true, ref: ref("mail-sbx", m) }) };

function metaWhatsapp(token: string, phoneId: string): ChannelProvider {
  return {
    name: "meta",
    async send(m) {
      const payload = m.providerTemplate
        ? { messaging_product: "whatsapp", to: m.to, type: "template", template: { name: m.providerTemplate, language: { code: "en" }, components: [{ type: "body", parameters: [{ type: "text", text: m.body.slice(0, 1000) }] }] } }
        : { messaging_product: "whatsapp", to: m.to, type: "text", text: { preview_url: true, body: m.body.slice(0, 4096) } };
      try {
        const r = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
        const j = (await r.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string } };
        if (!r.ok) return { ok: false, error: j.error?.message ?? `WhatsApp API ${r.status}`, retry: r.status >= 500 || r.status === 429 };
        return { ok: true, ref: j.messages?.[0]?.id ?? "sent" };
      } catch (e) {
        return { ok: false, error: (e as Error).message, retry: true };
      }
    },
  };
}

function smtpEmail(): ChannelProvider {
  return {
    name: "smtp",
    async send(m) {
      try {
        const nodemailer = await import("nodemailer");
        const t = nodemailer.createTransport({
          host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT ?? 587), secure: Number(process.env.SMTP_PORT) === 465,
          auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
        });
        const info = await t.sendMail({ from: process.env.SMTP_FROM, to: m.toName ? `"${m.toName.replace(/"/g, "")}" <${m.to}>` : m.to, subject: m.subject ?? "", text: m.body, attachments: m.attachments });
        return { ok: true, ref: info.messageId };
      } catch (e) {
        const msg = (e as Error).message;
        return { ok: false, error: msg, retry: !/Invalid|rejected|5\d\d /i.test(msg) };
      }
    },
  };
}

export const messagingDisabled = () => ["1", "true", "yes"].includes((process.env.MESSAGING_DISABLED ?? "").toLowerCase());

export function providerFor(channel: "EMAIL" | "WHATSAPP"): ChannelProvider {
  if (channel === "WHATSAPP") {
    if (process.env.WHATSAPP_PROVIDER === "meta" && process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) return metaWhatsapp(process.env.WHATSAPP_TOKEN, process.env.WHATSAPP_PHONE_NUMBER_ID);
    return sandboxWhatsapp;
  }
  if (process.env.EMAIL_PROVIDER === "smtp" && process.env.SMTP_HOST && process.env.SMTP_FROM) return smtpEmail();
  return sandboxEmail;
}

/** For the settings screen: which provider each channel is using. */
export function providerStatus() {
  return {
    disabled: messagingDisabled(),
    whatsapp: providerFor("WHATSAPP").name,
    email: providerFor("EMAIL").name,
  };
}
