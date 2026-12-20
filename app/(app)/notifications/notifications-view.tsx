"use client";
import * as React from "react";
import Link from "next/link";
import { Bell, CheckCheck, Loader2, Save, X } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Checkbox } from "@/components/ui/overlay";
import { SectionTitle } from "@/components/records/record-extras";
import { FilterChips } from "@/components/serve/common";
import { useAction } from "@/components/ui/use-action";
import { NOTIFY_KINDS, type NotifyPrefs } from "@/lib/messaging";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { dismissNotification, saveNotifyPrefs } from "@/server/actions/messaging";
import { markNotificationsRead } from "@/server/actions/preferences";

type Row = { id: string; title: string; body: string | null; href: string | null; kind: string; at: string; dueAt: string | null; read: boolean };
const KIND_LABEL: Record<string, string> = { overdue: "Overdue", attention: "Needs action", success: "Done", info: "Update", approval: "Approval" };
const FILTERS: { key: string; label: string; match: (r: Row) => boolean }[] = [
  { key: "unread", label: "Unread", match: (r) => !r.read },
  { key: "overdue", label: "Overdue", match: (r) => r.kind === "overdue" },
  { key: "all", label: "All", match: () => true },
];

export function NotificationsView({ rows, prefs, email, phone }: { rows: Row[]; prefs: NotifyPrefs; email: string; phone: string | null }) {
  const [filter, setFilter] = React.useState(rows.some((r) => !r.read) ? "unread" : "all");
  const { run, busy } = useAction();
  const shown = rows.filter((FILTERS.find((f) => f.key === filter) ?? FILTERS[0]!).match);
  return (
    <>
      <PageHeader title="Notifications" description="Everything the system has told you, and where else you want to hear about it."
        actions={rows.some((r) => !r.read) && <Button disabled={busy} onClick={() => void run(async () => { await markNotificationsRead(); return { ok: true as const, data: undefined }; }, { success: "All marked read" })}><CheckCheck /> Mark all read</Button>} />
      <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
        <section aria-label="Notifications">
          <div className="mb-3"><FilterChips filters={FILTERS} rows={rows} value={filter} onChange={setFilter} dangerKeys={["overdue"]} /></div>
          {shown.length === 0 ? (
            <EmptyState icon={Bell} title="You are all caught up" description="New approvals, overdue items and updates show up here and on the bell." />
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
              {shown.map((n) => (
                <li key={n.id} className={cn("flex items-start gap-3 px-4 py-3", n.read && "opacity-70")}>
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.kind === "overdue" ? "bg-danger" : n.kind === "attention" ? "bg-accent" : n.kind === "success" ? "bg-success" : "bg-info")} aria-hidden />
                  <div className="min-w-0 flex-1">
                    {n.href ? <Link href={n.href} onClick={() => { if (!n.read) void markNotificationsRead([n.id]); }} className="text-sm font-medium hover:underline">{n.title}</Link> : <p className="text-sm font-medium">{n.title}</p>}
                    {n.body && <p className="text-sm text-muted">{n.body}</p>}
                    <p className="mt-0.5 font-mono text-[11px] text-subtle">{KIND_LABEL[n.kind] ?? n.kind} · {formatDateTime(n.at)}{n.dueAt ? ` · due ${formatDateTime(n.dueAt)}` : ""}{n.read ? " · read" : ""}</p>
                  </div>
                  <Button variant="ghost" size="icon" aria-label={`Dismiss ${n.title}`} disabled={busy} onClick={() => void run(() => dismissNotification({ id: n.id }))}><X /></Button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <Prefs prefs={prefs} email={email} phone={phone} />
      </div>
    </>
  );
}

function Prefs({ prefs, email, phone }: { prefs: NotifyPrefs; email: string; phone: string | null }) {
  const [p, setP] = React.useState(prefs);
  const { run, busy } = useAction();
  const toggle = (k: string, ch: "email" | "whatsapp", v: boolean) => setP((x) => ({ ...x, [k]: { ...x[k], [ch]: v } }));
  return (
    <section className="space-y-3 self-start rounded-lg border border-border bg-surface p-4" aria-labelledby="prefs-title">
      <SectionTitle><span id="prefs-title">Also send me</span></SectionTitle>
      <p className="text-xs text-muted">In-app notifications are always on. E-mail goes to {email}; WhatsApp to {phone ?? "no mobile on file (ask an admin to add it)"}.</p>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-muted"><th className="py-1 font-medium">Kind</th><th className="w-16 py-1 text-center font-medium">E-mail</th><th className="w-20 py-1 text-center font-medium">WhatsApp</th></tr></thead>
        <tbody>
          {Object.entries(NOTIFY_KINDS).map(([k, label]) => (
            <tr key={k} className="border-t border-border">
              <td className="py-2">{label}</td>
              <td className="text-center"><Checkbox aria-label={`${label} by e-mail`} checked={!!p[k]?.email} onCheckedChange={(v) => toggle(k, "email", v === true)} /></td>
              <td className="text-center"><Checkbox aria-label={`${label} on WhatsApp`} disabled={!phone} checked={!!p[k]?.whatsapp} onCheckedChange={(v) => toggle(k, "whatsapp", v === true)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex justify-end"><Button variant="primary" disabled={busy} onClick={() => void run(() => saveNotifyPrefs(p), { success: "Preferences saved" })}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save</Button></div>
    </section>
  );
}
