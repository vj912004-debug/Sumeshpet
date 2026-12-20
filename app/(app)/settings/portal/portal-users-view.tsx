"use client";
import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Copy, Globe, KeyRound, Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog, DialogContent, Checkbox, Switch } from "@/components/ui/overlay";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { FilterChips, useNewParam } from "@/components/serve/common";
import { useAction } from "@/components/ui/use-action";
import { formatDateTime } from "@/lib/format";
import { invitePortalUser, resetPortalPassword, setPortalUserActive } from "@/server/actions/portal";
import type { LogRow } from "@/server/queries/record";

type Row = { id: string; name: string; email: string; phone: string | null; isActive: boolean; customer: string; customerCode: string; lastLoginAt: string | null; createdAt: string };
type CustomerOpt = ComboOption & { email: string; phone: string };

const FILTERS: { key: string; label: string; match: (r: Row) => boolean }[] = [
  { key: "active", label: "Active", match: (r) => r.isActive },
  { key: "never", label: "Never signed in", match: (r) => r.isActive && !r.lastLoginAt },
  { key: "off", label: "Turned off", match: (r) => !r.isActive },
  { key: "all", label: "All", match: () => true },
];

export function PortalUsersView({ rows, customers, logs, canCreate, canEdit }: { rows: Row[]; customers: CustomerOpt[]; logs: LogRow[]; canCreate: boolean; canEdit: boolean }) {
  const { selectedId, select } = useSplitSelection();
  const [filter, setFilter] = React.useState("active");
  const [inviteOpen, setInviteOpen] = useNewParam(canCreate);
  const [secret, setSecret] = React.useState<{ title: string; email: string; password: string; sent: string[] } | null>(null);
  const shown = rows.filter((FILTERS.find((f) => f.key === filter) ?? FILTERS[0]!).match);
  const selected = rows.find((r) => r.id === selectedId) ?? null;

  const columns = React.useMemo<ColumnDef<Row, unknown>[]>(() => [
    { accessorKey: "name", header: "Name" },
    { accessorKey: "customer", header: "Customer", cell: ({ row }) => <span className="truncate">{row.original.customer} <span className="font-mono text-xs text-muted">{row.original.customerCode}</span></span> },
    { accessorKey: "email", header: "E-mail", cell: ({ getValue }) => <span className="text-muted">{String(getValue())}</span> },
    { accessorKey: "isActive", header: "Status", size: 110, cell: ({ getValue }) => <StatusPill status={getValue() ? "Active" : "Inactive"} /> },
    { accessorKey: "lastLoginAt", header: "Last sign-in", size: 150, cell: ({ getValue }) => <span className="font-mono text-xs text-muted">{getValue() ? formatDateTime(String(getValue())) : "never"}</span> },
  ], []);

  return (
    <>
      <PageHeader
        title="Customer portal"
        description="Logins for customer contacts. They see only their own quotes, invoices, payments, rentals, certificates and service calls, and can raise a breakdown call."
        actions={canCreate && <Button variant="primary" onClick={() => setInviteOpen(true)}><UserPlus /> Invite contact</Button>}
      />
      <SplitView
        list={
          <DataTable
            data={shown}
            columns={columns}
            getRowId={(r) => r.id}
            selectedId={selectedId}
            onSelect={(r) => select(r.id)}
            searchPlaceholder="Filter by name, customer, e-mail…"
            exportFileName="portal-users"
            toolbar={<FilterChips filters={FILTERS} rows={rows} value={filter} onChange={setFilter} />}
            emptyState={<EmptyState icon={Globe} title="No portal logins yet" description="Invite a customer contact. They get an e-mail with a temporary password and can see their documents and raise service calls." actions={canCreate ? <Button variant="primary" onClick={() => setInviteOpen(true)}><UserPlus /> Invite contact</Button> : undefined} />}
          />
        }
        detailTitle={selected?.name}
        detail={selected && <PortalUserDetail key={selected.id} row={selected} canEdit={canEdit} logs={logs.filter((l) => l.entityId === selected.id)} onPassword={(password) => setSecret({ title: "New temporary password", email: selected.email, password, sent: [] })} />}
      />
      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} customers={customers} onDone={(r, email) => { select(r.id); setSecret({ title: "Portal login created", email, password: r.password, sent: r.sent }); }} />
      <SecretDialog secret={secret} onClose={() => setSecret(null)} />
    </>
  );
}

function PortalUserDetail({ row, canEdit, logs, onPassword }: { row: Row; canEdit: boolean; logs: LogRow[]; onPassword: (p: string) => void }) {
  const { run, busy } = useAction();
  return (
    <div className="space-y-6">
      <DL items={[
        ["Customer", `${row.customer} (${row.customerCode})`],
        ["E-mail", row.email],
        ["Phone", row.phone ?? "—"],
        ["Created", formatDateTime(row.createdAt)],
        ["Last sign-in", row.lastLoginAt ? formatDateTime(row.lastLoginAt) : "Never"],
      ]} />
      {canEdit && (
        <section className="space-y-3">
          <SectionTitle>Access</SectionTitle>
          <label className="flex items-center justify-between gap-3 rounded-md border border-border p-3 text-sm">
            <span>
              <span className="block font-medium">Portal access</span>
              <span className="text-muted">Turning it off signs them out at once.</span>
            </span>
            <Switch checked={row.isActive} disabled={busy} onCheckedChange={(v) => void run(() => setPortalUserActive({ id: row.id, isActive: v }), { success: v ? "Portal access turned on" : "Portal access turned off" })} aria-label="Portal access" />
          </label>
          <Button disabled={busy || !row.isActive} onClick={async () => {
            const r = await run(() => resetPortalPassword({ id: row.id }), { refresh: false });
            if (r) onPassword(r.password);
          }}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />} Reset password</Button>
        </section>
      )}
      <section className="space-y-2">
        <SectionTitle>Activity</SectionTitle>
        <HistoryList logs={logs} />
      </section>
    </div>
  );
}

function InviteDialog({ open, onOpenChange, customers, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; customers: CustomerOpt[]; onDone: (r: { id: string; password: string; sent: string[] }, email: string) => void }) {
  const { run, busy, errors } = useAction();
  const [f, setF] = React.useState({ customerId: "", name: "", email: "", phone: "", sendWhatsapp: false });
  React.useEffect(() => { if (open) setF({ customerId: "", name: "", email: "", phone: "", sendWhatsapp: false }); }, [open]);
  const pickCustomer = (id: string) => {
    const c = customers.find((x) => x.value === id);
    setF((p) => ({ ...p, customerId: id, email: p.email || c?.email || "", phone: p.phone || c?.phone || "" }));
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await run(() => invitePortalUser({ ...f, phone: f.phone || null }), { success: "Portal login created" });
    if (r) { onOpenChange(false); onDone(r, f.email); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Invite a customer contact" description="They get an e-mail with a sign-in link and a temporary password, and are asked to change it.">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Customer" error={errors.customerId} required>
            <Combobox options={customers} value={f.customerId} onChange={pickCustomer} placeholder="Search customers…" />
          </Field>
          <Field label="Contact name" error={errors.name} required>
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="off" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="E-mail (login)" error={errors.email} required>
              <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="off" />
            </Field>
            <Field label="Mobile" error={errors.phone}>
              <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={f.sendWhatsapp} disabled={!f.phone} onCheckedChange={(v) => setF({ ...f, sendWhatsapp: v === true })} />
            Also send the invitation on WhatsApp
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Create login & send</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SecretDialog({ secret, onClose }: { secret: { title: string; email: string; password: string; sent: string[] } | null; onClose: () => void }) {
  return (
    <Dialog open={!!secret} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent title={secret?.title ?? ""} description="This password is shown once. It is not stored in the message log.">
        {secret && (
          <div className="space-y-4">
            <DL items={[["Login", secret.email], ["Sent by", secret.sent.length ? secret.sent.join(" and ") : "Not sent: share it yourself"]]} />
            <div className="flex items-center gap-2 rounded-md border border-border bg-surface-2 p-3">
              <code className="flex-1 font-mono text-base tracking-wide" data-testid="temp-password">{secret.password}</code>
              <Button onClick={() => { void navigator.clipboard?.writeText(secret.password); toast.success("Copied"); }}><Copy /> Copy</Button>
            </div>
            <div className="flex justify-end"><Button variant="primary" onClick={onClose}>Done</Button></div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
