"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Ban, CalendarClock, CheckCircle2, Loader2, Plus, ReceiptText, RefreshCw, ShieldCheck } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { EmptyState } from "@/components/ui/empty-state";
import { DocChainStrip, type ChainNode } from "@/components/ui/doc-chain";
import { NextBestActionBar, type NextAction } from "@/components/ui/next-action";
import { Dialog, DialogContent, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Combobox } from "@/components/ui/combobox";
import { Attachments, DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { useAction } from "@/components/ui/use-action";
import { FilterChips, ReasonDialog } from "./common";
import { AMC_STATUS_LABEL, AMC_VISIT_LABEL, CALL_KIND_LABEL, CALL_STATUS_LABEL } from "@/lib/rent-serve";
import { FREQUENCY_LABEL, type BillingFrequency } from "@/lib/amc";
import { statusLabel } from "@/lib/doc-status";
import { addDays, todayIst } from "@/lib/dates";
import { formatDate, formatINR } from "@/lib/format";
import { amcAction, saveAmcAction } from "@/server/actions/serve";
import type { AmcDetail, AmcRow, CustomerPick, EquipmentPick } from "@/server/queries/serve";
import { cn } from "@/lib/utils";

const FILTERS: { key: string; label: string; match: (r: AmcRow) => boolean }[] = [
  { key: "active", label: "Active", match: (r) => r.status === "ACTIVE" },
  { key: "renewal", label: "Renewal due", match: (r) => r.renewalDue },
  { key: "draft", label: "Drafts", match: (r) => r.status === "DRAFT" },
  { key: "ended", label: "Ended", match: (r) => ["EXPIRED", "RENEWED", "CANCELLED"].includes(r.status) },
  { key: "all", label: "All", match: () => true },
];

export function AmcList({ rows, preview, customers, equipment, canCreate }: { rows: AmcRow[]; preview: AmcDetail | null; customers: CustomerPick; equipment: EquipmentPick; canCreate: boolean }) {
  const router = useRouter();
  const { selectedId, select } = useSplitSelection();
  const [filter, setFilter] = React.useState("active");
  const [create, setCreate] = React.useState(false);
  const f = FILTERS.find((x) => x.key === filter)!;
  const data = React.useMemo(() => rows.filter(f.match), [rows, f]);
  const columns = React.useMemo<ColumnDef<AmcRow, unknown>[]>(() => [
    { accessorKey: "docNo", header: "AMC", size: 130, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "customerName", header: "Customer", cell: ({ row }) => <span className="truncate"><span className="font-medium">{row.original.customerName}</span><span className="text-muted"> · {row.original.city}</span></span> },
    { accessorKey: "endDate", header: "Period", size: 170, cell: ({ row }) => <span className={cn("font-mono text-xs", row.original.renewalDue && "font-semibold text-accent-text")}>{formatDate(row.original.startDate)} – {formatDate(row.original.endDate)}</span> },
    { id: "visits", header: "Visits", size: 90, accessorFn: (r) => r.visitsDone, cell: ({ row }) => <span className="font-mono text-xs">{row.original.visitsDone}/{row.original.visitsTotal}</span> },
    { accessorKey: "nextVisit", header: "Next visit", size: 100, cell: ({ getValue }) => <span className="font-mono text-xs text-muted">{getValue() ? formatDate(String(getValue())) : "—"}</span> },
    { accessorKey: "value", header: "Value", size: 120, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={String(getValue())} /> },
    { accessorKey: "status", header: "Status", size: 120, cell: ({ row }) => <StatusPill status={row.original.renewalDue ? "Renewal due" : AMC_STATUS_LABEL[row.original.status]!} /> },
  ], []);
  return (
    <>
      <PageHeader title="AMC contracts" description="Visits are scheduled automatically and become service calls 7 days before they are due. Periodic invoices and a renewal quotation 30 days before expiry."
        actions={canCreate ? <Button variant="primary" onClick={() => setCreate(true)}><Plus /> New AMC</Button> : undefined} />
      <SplitView
        list={<DataTable data={data} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} searchPlaceholder="Filter by number or customer…" exportFileName="amc-contracts"
          toolbar={<FilterChips filters={FILTERS} rows={rows} value={filter} onChange={setFilter} />}
          emptyState={<EmptyState icon={ShieldCheck} title="No AMC contracts here" description="Create an AMC from an approved service quotation, or directly here." actions={canCreate ? <Button variant="primary" onClick={() => setCreate(true)}><Plus /> New AMC</Button> : undefined} />} />}
        detailTitle={preview && <span className="font-mono">{preview.amc.docNo}</span>}
        detail={preview && preview.amc.id === selectedId ? <AmcView key={preview.amc.id} data={preview} /> : null}
      />
      {create && <AmcDialog customers={customers} equipment={equipment} onClose={() => setCreate(false)} onSaved={(id) => { setCreate(false); router.replace(`/serve/amc?id=${id}`); }} />}
    </>
  );
}

function AmcView({ data }: { data: AmcDetail }) {
  const router = useRouter();
  const { run, busy } = useAction();
  const [cancel, setCancel] = React.useState(false);
  const a = data.amc;
  const p = data.perms;
  const unbilled = data.billing.filter((b) => !b.invoice && b.due);
  const nodes: ChainNode[] = data.chain.map((x) => ({ type: x.type, docNo: x.docNo, href: x.href, current: x.current, status: x.status }));
  const bill = (seq: number) => run(() => amcAction(a.id, { op: "bill", seq }), { success: "AMC invoice drafted" }).then((r) => { if (r && r.docId) router.push(`/money/invoices/${r.docId}`); });
  const renew = () => run(() => amcAction(a.id, { op: "renew" }), { success: "Renewal quotation drafted" }).then((r) => { if (r && r.docId) router.push(`/sell/quotations/${r.docId}/edit`); });

  const actions: NextAction[] = [];
  let hint: string | undefined;
  if (a.status === "DRAFT" && p.approve) actions.push({ label: "Activate AMC", icon: CheckCircle2, primary: true, onClick: () => void run(() => amcAction(a.id, { op: "activate" }), { success: "AMC active — visits scheduled" }) });
  if (a.status === "DRAFT" && !p.approve) hint = "Waiting for the service manager to activate";
  if (unbilled.length && p.bill && a.status !== "DRAFT") actions.push({ label: `Bill period ${unbilled[0]!.seq} (${formatINR(unbilled[0]!.amount)})`, icon: ReceiptText, primary: actions.length === 0, onClick: () => void bill(unbilled[0]!.seq) });
  if (a.renewalDue && !a.renewalQuoteId && p.renew) actions.push({ label: "Draft renewal quotation", icon: RefreshCw, primary: actions.length === 0, onClick: () => void renew() });
  if (a.renewalQuoteId) hint = "Renewal quotation drafted — follow it up in Sell → Quotations";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={AMC_STATUS_LABEL[a.status]!} />{a.renewalDue && <Badge tone="attention"><CalendarClock className="size-3" /> Ends {formatDate(a.endDate)}</Badge>}
        <span className="text-sm text-muted">{a.customerName}</span>
        {["DRAFT", "ACTIVE"].includes(a.status) && p.cancel && <Button variant="ghost" size="sm" className="ml-auto text-danger" onClick={() => setCancel(true)}><Ban /> Cancel</Button>}
      </div>
      {nodes.length > 1 && <DocChainStrip nodes={nodes} />}
      <NextBestActionBar actions={busy ? [] : actions} hint={hint} />
      {a.status === "CANCELLED" && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">Cancelled: {a.cancelledReason}</p>}
      <Tabs defaultValue="overview">
        <TabsList className="overflow-x-auto">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="visits">Visits <span className="ml-1 font-mono text-subtle">{data.visits.filter((v) => v.status !== "CANCELLED").length}</span></TabsTrigger>
          <TabsTrigger value="billing">Billing</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="space-y-4 pt-3">
          <DL items={[
            ["Customer", <Link key="c" href={`/sell/customers?id=${a.customerId}`} className="hover:underline">{a.customerName}</Link>], ["Site", a.site || "—"],
            ["Period", `${formatDate(a.startDate)} – ${formatDate(a.endDate)}`], ["Visits per year", a.visitsPerYear],
            ["Value (before GST)", formatINR(a.value)], ["Billing", FREQUENCY_LABEL[a.billingFrequency as BillingFrequency]],
            ["Response SLA", `${a.responseHours} hours`], ["Customer PO", a.customerPoNo || "—"],
          ]} />
          <div><SectionTitle>Scope</SectionTitle><p className="whitespace-pre-line text-sm">{a.scope}</p></div>
          <div><SectionTitle>Covered equipment</SectionTitle>{data.equipment.length === 0 ? <p className="text-sm text-muted">All equipment at the site.</p> : <ul className="space-y-0.5 text-sm">{data.equipment.map((e) => <li key={e.id}><Link className="text-info hover:underline" href={`/serve/equipment?id=${e.id}`}>{e.name}</Link>{e.serialNo && <span className="text-muted"> · {e.serialNo}</span>}</li>)}</ul>}</div>
        </TabsContent>
        <TabsContent value="visits" className="space-y-3 pt-3">
          {data.visits.length === 0 ? <p className="text-sm text-muted">Visits are scheduled when the AMC is activated.</p> : (
            <ol className="divide-y divide-border rounded-lg border border-border text-sm">{data.visits.map((v) => (
              <li key={v.id} className="flex items-center gap-3 px-3 py-2">
                <span className="w-6 font-mono text-xs text-muted">#{v.seq}</span><span className="font-mono text-xs">{formatDate(v.dueDate)}</span>
                <StatusPill status={v.overdue ? "Overdue" : AMC_VISIT_LABEL[v.status]!} />
                {v.callId && <Link className="ml-auto text-xs text-info hover:underline" href={`/serve/calls?id=${v.callId}`}>Open call</Link>}
              </li>
            ))}</ol>
          )}
          {data.calls.length > 0 && <div><SectionTitle>Calls under this AMC</SectionTitle><ul className="space-y-1 text-sm">{data.calls.map((c) => <li key={c.id} className="flex items-center gap-2"><Link className="font-mono text-xs text-info hover:underline" href={`/serve/calls?id=${c.id}`}>{c.docNo}</Link><span>{CALL_KIND_LABEL[c.kind]}</span><span className="text-xs text-muted">{formatDate(c.reportedAt)}</span><span className="ml-auto"><StatusPill status={CALL_STATUS_LABEL[c.status]!} /></span></li>)}</ul></div>}
        </TabsContent>
        <TabsContent value="billing" className="pt-3">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted"><tr className="border-b border-border"><th className="py-1.5 text-left font-medium">#</th><th className="py-1.5 text-left font-medium">Period</th><th className="py-1.5 text-right font-medium">Amount</th><th className="py-1.5 pl-3 text-left font-medium">Invoice</th></tr></thead>
            <tbody>{data.billing.map((b) => (
              <tr key={b.seq} className="border-b border-border">
                <td className="py-1.5 font-mono text-xs text-muted">{b.seq}</td><td className="py-1.5 font-mono text-xs">{formatDate(b.from)} – {formatDate(b.to)}</td>
                <td className="py-1.5 text-right"><Amount value={b.amount} /></td>
                <td className="py-1.5 pl-3">{b.invoice ? <Link className="font-mono text-xs text-info hover:underline" href={`/money/invoices/${b.invoice.id}`}>{b.invoice.docNo} · {statusLabel("TI", b.invoice.status)}</Link> : b.due && p.bill && a.status !== "DRAFT" && a.status !== "CANCELLED" ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void bill(b.seq)}><ReceiptText /> Bill now</Button> : <span className="text-xs text-subtle">{b.due ? "—" : `From ${formatDate(b.from)}`}</span>}</td>
              </tr>
            ))}</tbody>
          </table>
          <p className="mt-2 text-xs text-muted">The daily job drafts invoices automatically when a period starts; GST at {a.taxRatePct}% on SAC as per the contract.</p>
        </TabsContent>
        <TabsContent value="activity" className="space-y-4 pt-3">
          <Attachments entity="AmcContract" entityId={a.id} items={data.extras.attachments} canEdit={p.edit} />
          <HistoryList logs={data.extras.logs} />
        </TabsContent>
      </Tabs>
      <ReasonDialog open={cancel} onOpenChange={setCancel} title={`Cancel ${a.docNo}`} description="Scheduled visits that have no call yet are cancelled too." confirmLabel="Cancel AMC" danger busy={busy}
        onConfirm={async (t) => (await run(() => amcAction(a.id, { op: "cancel", reason: t }), { success: "AMC cancelled" })) !== false} />
    </div>
  );
}

function AmcDialog({ customers, equipment, onClose, onSaved }: { customers: CustomerPick; equipment: EquipmentPick; onClose: () => void; onSaved: (id: string) => void }) {
  const { run, busy, errors } = useAction();
  const today = todayIst();
  const [v, setV] = React.useState({ docDate: today, customerId: "", billingAddressId: "", siteAddressId: "", customerPoNo: "", startDate: today, endDate: addDays(addDays(today, 365), -1), visitsPerYear: "4", scope: "Quarterly inspection, oil sampling and BDV test of covered transformers; one filtration per year if BDV is below limit; priority breakdown response.", value: "", taxRatePct: "18", billingFrequency: "QUARTERLY" as BillingFrequency, responseHours: "24", equipmentIds: [] as string[] });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((p) => ({ ...p, [k]: e.target.value }));
  const cust = customers.find((c) => c.id === v.customerId);
  const eqs = equipment.filter((e) => e.customerId === v.customerId);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await run(() => saveAmcAction({ ...v }), { success: "AMC saved as draft" });
    if (r) onSaved(r.id);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="New AMC contract" description="Saved as a draft. Activating it schedules the visits and the billing periods." className="w-[min(96vw,720px)]">
        <form onSubmit={submit} className="grid grid-cols-2 gap-3" noValidate>
          <Field label="Customer" required error={errors.customerId} className="col-span-2"><Combobox value={v.customerId} onChange={(id) => { const c = customers.find((x) => x.id === id); setV((p) => ({ ...p, customerId: id, equipmentIds: [], billingAddressId: c?.addresses.find((a) => a.isDefaultBilling)?.id ?? c?.addresses[0]?.id ?? "", siteAddressId: c?.addresses.find((a) => a.isDefaultShipping)?.id ?? c?.addresses[0]?.id ?? "" })); }} options={customers.map((c) => ({ value: c.id, label: c.name, hint: c.code }))} aria-label="Customer" placeholder="Search customer…" invalid={!!errors.customerId} /></Field>
          <Field label="Billing address" required error={errors.billingAddressId}><NativeSelect value={v.billingAddressId} onChange={set("billingAddressId")}>{cust?.addresses.map((a) => <option key={a.id} value={a.id}>{a.label} · {a.city}</option>)}</NativeSelect></Field>
          <Field label="Site" required error={errors.siteAddressId}><NativeSelect value={v.siteAddressId} onChange={set("siteAddressId")}>{cust?.addresses.map((a) => <option key={a.id} value={a.id}>{a.label} · {a.city}</option>)}</NativeSelect></Field>
          <Field label="Start" htmlFor="a-start" required error={errors.startDate}><Input id="a-start" type="date" value={v.startDate} onChange={(e) => setV((p) => ({ ...p, startDate: e.target.value, endDate: addDays(addDays(e.target.value, 365), -1) }))} /></Field>
          <Field label="End" htmlFor="a-end" required error={errors.endDate}><Input id="a-end" type="date" value={v.endDate} onChange={set("endDate")} /></Field>
          <Field label="Value before GST (₹)" htmlFor="a-value" required error={errors.value}><Input id="a-value" value={v.value} onChange={set("value")} inputMode="decimal" className="font-mono" /></Field>
          <Field label="Billing" htmlFor="a-freq"><NativeSelect id="a-freq" value={v.billingFrequency} onChange={set("billingFrequency")}>{Object.entries(FREQUENCY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect></Field>
          <Field label="Visits per year" htmlFor="a-visits" error={errors.visitsPerYear}><Input id="a-visits" value={v.visitsPerYear} onChange={set("visitsPerYear")} inputMode="numeric" /></Field>
          <Field label="Response SLA (hours)" htmlFor="a-sla" error={errors.responseHours}><Input id="a-sla" value={v.responseHours} onChange={set("responseHours")} inputMode="numeric" /></Field>
          <Field label="Customer PO" htmlFor="a-po"><Input id="a-po" value={v.customerPoNo} onChange={set("customerPoNo")} /></Field>
          <Field label="GST %" htmlFor="a-gst"><Input id="a-gst" value={v.taxRatePct} onChange={set("taxRatePct")} inputMode="decimal" /></Field>
          <Field label="Scope" htmlFor="a-scope" required error={errors.scope} className="col-span-2"><Textarea id="a-scope" value={v.scope} onChange={set("scope")} rows={3} /></Field>
          {eqs.length > 0 && (
            <fieldset className="col-span-2">
              <legend className="mb-1 text-xs font-medium text-muted">Covered equipment</legend>
              <div className="flex flex-wrap gap-1.5">{eqs.map((e) => { const on = v.equipmentIds.includes(e.id); return <button key={e.id} type="button" aria-pressed={on} onClick={() => setV((p) => ({ ...p, equipmentIds: on ? p.equipmentIds.filter((x) => x !== e.id) : [...p.equipmentIds, e.id] }))} className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs", on ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted hover:bg-surface-2")}>{e.name}</button>; })}</div>
            </fieldset>
          )}
          <div className="col-span-2 flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Save draft</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

