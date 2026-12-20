"use client";
import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Loader2, Mail, MessageCircle, RotateCw, Save, Send, Inbox } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Switch, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { DL, SectionTitle } from "@/components/records/record-extras";
import { FilterChips } from "@/components/serve/common";
import { useAction } from "@/components/ui/use-action";
import { CHANNELS } from "@/lib/messaging";
import { formatDateTime } from "@/lib/format";
import { retryMessage, saveMessageTemplate, sendTestMessage } from "@/server/actions/messaging";

type Tpl = { id: string; key: string; channel: string; name: string; subject: string | null; body: string; providerTemplate: string | null; isActive: boolean; updatedAt: string; vars: string[] };
type Log = { id: string; at: string; channel: string; to: string; toName: string | null; templateKey: string | null; subject: string | null; body: string; status: string; provider: string | null; error: string | null; attempts: number; sentAt: string | null; by: string | null; entity: string | null; linkUrl: string | null };
type Status = { disabled: boolean; whatsapp: string; email: string };

const LOG_FILTERS: { key: string; label: string; match: (r: Log) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "failed", label: "Failed", match: (r) => r.status === "FAILED" },
  { key: "queued", label: "Queued", match: (r) => r.status === "QUEUED" },
  { key: "skipped", label: "Skipped", match: (r) => r.status === "SKIPPED" },
  { key: "sent", label: "Sent", match: (r) => r.status === "SENT" },
];
const STATUS_LABEL: Record<string, string> = { QUEUED: "Queued", SENT: "Sent", FAILED: "Failed", SKIPPED: "Skipped" };
const channelIcon = (c: string) => (c === "EMAIL" ? <Mail className="size-4 text-muted" aria-label="E-mail" /> : <MessageCircle className="size-4 text-muted" aria-label="WhatsApp" />);

export function MessagingView({ templates, logs, status, canEdit }: { templates: Tpl[]; logs: Log[]; status: Status; canEdit: boolean }) {
  const failed = logs.filter((l) => l.status === "FAILED").length;
  return (
    <>
      <PageHeader title="Messaging" description="E-mail and WhatsApp templates, the outbox of everything sent, and the providers in use. Failed messages retry after 2, 10 and 30 minutes." />
      <Tabs defaultValue={failed ? "outbox" : "templates"}>
        <TabsList>
          <TabsTrigger value="templates">Templates</TabsTrigger>
          <TabsTrigger value="outbox">Outbox {failed > 0 && <Badge tone="danger" className="ml-1">{failed} failed</Badge>}</TabsTrigger>
          <TabsTrigger value="providers">Providers</TabsTrigger>
        </TabsList>
        <TabsContent value="templates"><Templates templates={templates} canEdit={canEdit} /></TabsContent>
        <TabsContent value="outbox"><Outbox logs={logs} canEdit={canEdit} /></TabsContent>
        <TabsContent value="providers"><Providers status={status} canEdit={canEdit} /></TabsContent>
      </Tabs>
    </>
  );
}

function Templates({ templates, canEdit }: { templates: Tpl[]; canEdit: boolean }) {
  const [sel, setSel] = React.useState(templates[0]?.id ?? "");
  const t = templates.find((x) => x.id === sel);
  const keys = [...new Set(templates.map((x) => x.key))];
  return (
    <div className="mt-4 grid gap-6 lg:grid-cols-[280px_1fr]">
      <nav aria-label="Templates" className="space-y-3">
        {keys.map((k) => {
          const group = templates.filter((x) => x.key === k);
          return (
            <div key={k}>
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">{group[0]!.name}</p>
              <ul className="space-y-1">
                {group.map((g) => (
                  <li key={g.id}>
                    <button type="button" onClick={() => setSel(g.id)} aria-current={g.id === sel ? "true" : undefined}
                      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-2 ${g.id === sel ? "bg-surface-2 font-medium" : ""}`}>
                      {channelIcon(g.channel)} {CHANNELS[g.channel as keyof typeof CHANNELS]}
                      {!g.isActive && <Badge className="ml-auto">Off</Badge>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
      {t ? <TemplateEditor key={t.id + t.updatedAt} t={t} canEdit={canEdit} /> : <EmptyState icon={Mail} title="No templates" description="Templates are created automatically." />}
    </div>
  );
}

function TemplateEditor({ t, canEdit }: { t: Tpl; canEdit: boolean }) {
  const { run, busy, errors } = useAction();
  const [f, setF] = React.useState({ subject: t.subject ?? "", body: t.body, providerTemplate: t.providerTemplate ?? "", isActive: t.isActive });
  const ref = React.useRef<HTMLTextAreaElement>(null);
  const insert = (v: string) => {
    const el = ref.current;
    const token = `{{${v}}}`;
    if (!el) return setF((p) => ({ ...p, body: p.body + token }));
    const [a, b] = [el.selectionStart, el.selectionEnd];
    const next = f.body.slice(0, a) + token + f.body.slice(b);
    setF((p) => ({ ...p, body: next }));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + token.length, a + token.length); });
  };
  const used = new Set([...`${f.subject} ${f.body}`.matchAll(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g)].map((m) => m[1]));
  const unknown = [...used].filter((v) => !t.vars.includes(v!));
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void run(() => saveMessageTemplate({ id: t.id, ...f }), { success: "Template saved" }); }}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-medium">{channelIcon(t.channel)} {t.name} · {CHANNELS[t.channel as keyof typeof CHANNELS]}</h2>
        <label className="flex items-center gap-2 text-sm"><Switch checked={f.isActive} disabled={!canEdit} onCheckedChange={(v) => setF({ ...f, isActive: v })} aria-label="Template on" /> {f.isActive ? "On" : "Off"}</label>
      </div>
      <fieldset disabled={!canEdit} className="space-y-4">
        {t.channel === "EMAIL" && <Field label="Subject" error={errors.subject} required><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>}
        <Field label="Message" error={errors.body} required hint="Placeholders in {{double braces}} are filled in when the message is sent.">
          <Textarea ref={ref} rows={10} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} className="font-mono text-sm" />
        </Field>
        <div className="flex flex-wrap gap-1.5" aria-label="Insert placeholder">
          {t.vars.map((v) => <Button key={v} type="button" size="sm" onClick={() => insert(v)} className={used.has(v) ? "" : "opacity-70"}>{`{{${v}}}`}</Button>)}
        </div>
        {unknown.length > 0 && <p className="text-sm text-danger" role="alert">Unknown placeholder{unknown.length > 1 ? "s" : ""}: {unknown.map((u) => `{{${u}}}`).join(", ")}. They will be sent as typed.</p>}
        {t.channel === "WHATSAPP" && (
          <Field label="Approved WhatsApp template name" hint="Messages outside a 24-hour chat window must use a template approved at the provider. Leave empty in sandbox mode.">
            <Input value={f.providerTemplate} onChange={(e) => setF({ ...f, providerTemplate: e.target.value })} className="font-mono" />
          </Field>
        )}
      </fieldset>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted">Last changed {formatDateTime(t.updatedAt)}</span>
        {canEdit && <Button type="submit" variant="primary" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save template</Button>}
      </div>
    </form>
  );
}

function Outbox({ logs, canEdit }: { logs: Log[]; canEdit: boolean }) {
  const { selectedId, select } = useSplitSelection();
  const [filter, setFilter] = React.useState("all");
  const { run, busy } = useAction();
  const rows = logs.filter((LOG_FILTERS.find((f) => f.key === filter) ?? LOG_FILTERS[0]!).match);
  const sel = logs.find((l) => l.id === selectedId) ?? null;
  const columns = React.useMemo<ColumnDef<Log, unknown>[]>(() => [
    { accessorKey: "at", header: "When", size: 150, cell: ({ getValue }) => <span className="font-mono text-xs">{formatDateTime(String(getValue()))}</span> },
    { accessorKey: "channel", header: "", size: 36, cell: ({ getValue }) => channelIcon(String(getValue())) },
    { accessorKey: "to", header: "To", cell: ({ row }) => <span className="truncate">{row.original.toName ? `${row.original.toName} · ` : ""}<span className="text-muted">{row.original.to}</span></span> },
    { accessorKey: "subject", header: "Subject", cell: ({ row }) => <span className="truncate">{row.original.subject ?? row.original.body.split("\n")[0]}</span> },
    { accessorKey: "status", header: "Status", size: 100, cell: ({ getValue }) => <StatusPill status={STATUS_LABEL[String(getValue())] ?? String(getValue())} /> },
  ], []);
  return (
    <div className="mt-4">
      <SplitView
        list={<DataTable data={rows} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} exportFileName="message-log" searchPlaceholder="Filter by recipient or subject…"
          toolbar={<FilterChips filters={LOG_FILTERS} rows={logs} value={filter} onChange={setFilter} dangerKeys={["failed"]} />}
          emptyState={<EmptyState icon={Inbox} title="Nothing sent yet" description="E-mails and WhatsApp messages appear here with their delivery status." />} />}
        detailTitle={sel ? (sel.subject ?? "Message") : undefined}
        detail={sel && (
          <div className="space-y-4">
            <DL items={[
              ["Status", <StatusPill key="s" status={STATUS_LABEL[sel.status] ?? sel.status} />],
              ["Channel", CHANNELS[sel.channel as keyof typeof CHANNELS] ?? sel.channel],
              ["To", `${sel.toName ? sel.toName + " · " : ""}${sel.to}`],
              ["Provider", sel.provider ?? "—"],
              ["Attempts", String(sel.attempts)],
              ["Sent", sel.sentAt ? formatDateTime(sel.sentAt) : "—"],
              ["By", sel.by ?? "System"],
              ["Template", sel.templateKey ?? "—"],
            ]} />
            {sel.error && <p className="rounded-md bg-danger-soft p-3 text-sm text-danger" role="alert">{sel.error}</p>}
            <section>
              <SectionTitle>Message</SectionTitle>
              <pre className="whitespace-pre-wrap rounded-md border border-border bg-surface-2 p-3 font-sans text-sm">{sel.body}</pre>
            </section>
            {canEdit && sel.status === "FAILED" && sel.templateKey !== "portal.invite" && (
              <Button variant="primary" disabled={busy} onClick={() => void run(() => retryMessage({ id: sel.id }), { success: (d) => (d?.status === "SENT" ? "Sent" : `Still ${d?.status?.toLowerCase()}`) })}>{busy ? <Loader2 className="animate-spin" /> : <RotateCw />} Retry now</Button>
            )}
          </div>
        )}
      />
    </div>
  );
}

function Providers({ status, canEdit }: { status: Status; canEdit: boolean }) {
  const { run, busy } = useAction();
  const [channel, setChannel] = React.useState<"EMAIL" | "WHATSAPP">("EMAIL");
  const [to, setTo] = React.useState("");
  const label = (p: string) => (p.startsWith("sandbox") ? "Sandbox (logged, not delivered)" : p);
  return (
    <div className="mt-4 grid max-w-3xl gap-6">
      {status.disabled && <p className="rounded-md border border-accent/40 bg-accent-soft p-3 text-sm text-accent-text" role="status">Messaging is turned off for this server (MESSAGING_DISABLED). Messages are logged as skipped.</p>}
      <DL items={[["E-mail", label(status.email)], ["WhatsApp", label(status.whatsapp)]]} />
      <p className="text-sm text-muted">Providers are set by the server administrator in the environment: <code className="font-mono text-xs">EMAIL_PROVIDER=smtp</code> with <code className="font-mono text-xs">SMTP_*</code>, and <code className="font-mono text-xs">WHATSAPP_PROVIDER=meta</code> with <code className="font-mono text-xs">WHATSAPP_TOKEN</code> and <code className="font-mono text-xs">WHATSAPP_PHONE_NUMBER_ID</code>. Without them, messages go to the sandbox and appear in the outbox only.</p>
      {canEdit && (
        <form className="space-y-3 rounded-lg border border-border p-4" onSubmit={(e) => { e.preventDefault(); void run(() => sendTestMessage({ channel, to }), { success: (d) => (d?.status === "SENT" ? "Test message sent" : `Test message ${d?.status?.toLowerCase()}: ${d?.error ?? ""}`) }); }}>
          <SectionTitle>Send a test message</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-[160px_1fr_auto] sm:items-end">
            <Field label="Channel"><NativeSelect value={channel} onChange={(e) => setChannel(e.target.value as "EMAIL" | "WHATSAPP")}><option value="EMAIL">E-mail</option><option value="WHATSAPP">WhatsApp</option></NativeSelect></Field>
            <Field label={channel === "EMAIL" ? "E-mail address" : "Mobile number"}><Input value={to} onChange={(e) => setTo(e.target.value)} required /></Field>
            <Button type="submit" variant="primary" disabled={busy || !to}>{busy ? <Loader2 className="animate-spin" /> : <Send />} Send test</Button>
          </div>
        </form>
      )}
    </div>
  );
}
