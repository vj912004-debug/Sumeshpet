/**
 * Message templates and addressing (pure). Templates use {{placeholders}};
 * unknown placeholders are left visible so a missing value is noticed in review.
 */

export const CHANNELS = { EMAIL: "E-mail", WHATSAPP: "WhatsApp" } as const;
export type Channel = keyof typeof CHANNELS;

export type TemplateDef = { key: string; name: string; channels: Channel[]; subject?: string; body: string; vars: string[] };

/** Default templates, seeded per company and editable in Settings → Messaging. */
export const DEFAULT_TEMPLATES: TemplateDef[] = [
  {
    key: "doc.send", name: "Send a document", channels: ["EMAIL", "WHATSAPP"],
    subject: "{{docLabel}} {{docNo}} from {{company}}",
    body: "Dear {{customer}},\n\nPlease find {{docLabel}} {{docNo}} dated {{docDate}} for ₹{{amount}}.\n{{link}}\n\nRegards,\n{{sender}}\n{{company}}",
    vars: ["customer", "docLabel", "docNo", "docDate", "amount", "link", "sender", "company"],
  },
  {
    key: "dispatch.notice", name: "Dispatch details", channels: ["EMAIL", "WHATSAPP"],
    subject: "Dispatched: {{docNo}}",
    body: "Dear {{customer}},\n\nYour material against {{docNo}} has been dispatched.\nVehicle: {{vehicle}} · LR: {{lr}} · E-way bill: {{ewb}}\nInvoice: {{link}}\n\n{{company}}",
    vars: ["customer", "docNo", "vehicle", "lr", "ewb", "link", "company"],
  },
  {
    key: "payment.reminder", name: "Payment reminder", channels: ["EMAIL", "WHATSAPP"],
    subject: "Payment reminder: ₹{{amount}} outstanding",
    body: "Dear {{customer}},\n\nOur records show ₹{{amount}} outstanding, of which ₹{{overdue}} is overdue ({{invoices}}).\nPlease arrange the payment or share the remittance details.\n\nRegards,\nAccounts, {{company}}",
    vars: ["customer", "amount", "overdue", "invoices", "company"],
  },
  {
    key: "rental.return-due", name: "Rental return due", channels: ["WHATSAPP", "EMAIL"],
    subject: "Rental {{docNo}}: return due {{dueDate}}",
    body: "Dear {{customer}},\n\nThe hire of {{machine}} under {{docNo}} ends on {{dueDate}}. Reply to extend, or we will plan the pickup.\n\n{{company}}",
    vars: ["customer", "docNo", "machine", "dueDate", "company"],
  },
  {
    key: "service.update", name: "Service call update", channels: ["WHATSAPP", "EMAIL"],
    subject: "Service call {{docNo}}: {{status}}",
    body: "Dear {{customer}},\n\nService call {{docNo}} is now {{status}}. {{detail}}\n\n{{company}}",
    vars: ["customer", "docNo", "status", "detail", "company"],
  },
  {
    key: "portal.invite", name: "Customer portal invitation", channels: ["EMAIL", "WHATSAPP"],
    subject: "Your {{company}} customer portal login",
    body: "Dear {{name}},\n\nYou can now see your quotes, invoices, rentals and service reports, and raise service calls, at {{link}}\nLogin: {{email}}\nTemporary password: {{password}} (please change it after signing in)\n\n{{company}}",
    vars: ["name", "link", "email", "password", "company"],
  },
  {
    key: "notify.digest", name: "Notification (staff)", channels: ["EMAIL", "WHATSAPP"],
    subject: "{{title}}",
    body: "{{title}}\n{{body}}\n{{link}}",
    vars: ["title", "body", "link"],
  },
  {
    key: "report.scheduled", name: "Scheduled report", channels: ["EMAIL"],
    subject: "{{report}}: {{period}}",
    body: "Attached: {{report}} for {{period}}.\n{{summary}}\n\nSent automatically by Sumesh ERP.",
    vars: ["report", "period", "summary"],
  },
  {
    key: "ai.briefing", name: "Owner briefing (daily)", channels: ["EMAIL", "WHATSAPP"],
    subject: "{{company}}: briefing for {{date}}",
    body: "{{briefing}}",
    vars: ["company", "date", "briefing"],
  },
];

export function renderTemplate(tpl: string, vars: Record<string, string | number | null | undefined>): string {
  return tpl.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (m, k: string) => {
    const v = vars[k];
    return v === undefined || v === null ? m : String(v);
  }).replace(/\n{3,}/g, "\n\n");
}

/** Placeholders a template uses that the caller did not supply. */
export function missingVars(tpl: string, vars: Record<string, unknown>): string[] {
  return [...new Set([...tpl.matchAll(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g)].map((m) => m[1]!))].filter((k) => vars[k] === undefined || vars[k] === null || vars[k] === "");
}

/** Indian mobile → E.164 digits (91XXXXXXXXXX) for WhatsApp; null when it is not a mobile number. */
export function normaliseMobile(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = raw.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  if (!/^91[6-9]\d{9}$/.test(d)) return null;
  return d;
}

export const isEmail = (s: string | null | undefined) => !!s && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());

/** Notification kinds a user can route to e-mail or WhatsApp. In-app is always on. */
export const NOTIFY_KINDS: Record<string, string> = {
  approval: "Approvals waiting for me",
  attention: "Things that need my action",
  overdue: "Overdue items",
  info: "Updates and confirmations",
};
export type NotifyPrefs = Record<string, { email?: boolean; whatsapp?: boolean }>;
export const DEFAULT_PREFS: NotifyPrefs = { approval: { email: true, whatsapp: false }, attention: { email: false, whatsapp: false }, overdue: { email: true, whatsapp: false }, info: { email: false, whatsapp: false } };

export function channelsFor(prefs: NotifyPrefs | null | undefined, kind: string): Channel[] {
  const p = { ...DEFAULT_PREFS, ...(prefs ?? {}) }[kind] ?? {};
  return [...(p.email ? ["EMAIL" as const] : []), ...(p.whatsapp ? ["WHATSAPP" as const] : [])];
}

/** Retry schedule for failed sends: 2, 10, 30 minutes, then give up. */
export const RETRY_MINUTES = [2, 10, 30];
export const nextRetry = (attempts: number, from = new Date()): Date | null => {
  const m = RETRY_MINUTES[attempts - 1];
  return m === undefined ? null : new Date(from.getTime() + m * 60000);
};
