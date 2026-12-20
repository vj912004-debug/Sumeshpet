"use client";
import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Ban, Gavel, Landmark, Loader2, Pencil, Plus, Send, ThumbsDown, Trophy } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { EmptyState } from "@/components/ui/empty-state";
import { NextBestActionBar, type NextAction } from "@/components/ui/next-action";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { Attachments, DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { FilterChips, ReasonDialog, useNewParam } from "@/components/serve/common";
import { useAction } from "@/components/ui/use-action";
import { addDays } from "@/lib/dates";
import { formatDate, formatINR } from "@/lib/format";
import { markEmdRefundedAction, saveTenderAction, setTenderStatusAction } from "@/server/actions/insights";
import type { LogRow, AttachmentRow } from "@/server/queries/record";

type Row = {
  id: string; tenderNo: string; title: string; authority: string; customerId: string | null; customer: string | null; portal: string | null;
  publishedOn: string | null; dueDate: string; status: string; estimatedValue: string; quotedValue: string | null; emdAmount: string; emdMode: string | null;
  emdRef: string | null; emdRefundedOn: string | null; bgNo: string | null; bgBank: string | null; bgAmount: string | null; bgExpiry: string | null;
  quotationId: string | null; quotationNo: string | null; notes: string | null;
};
type QuoteOpt = ComboOption & { customerId: string };
const STATUS: Record<string, string> = { PREPARING: "Preparing", SUBMITTED: "Submitted", WON: "Won", LOST: "Lost", CANCELLED: "Cancelled" };
const EMD_MODE: Record<string, string> = { DD: "Demand draft", BG: "Bank guarantee", ONLINE: "Online", EXEMPT: "Exempt (MSE/NSIC)" };
const emdToRecover = (r: Row) => ["LOST", "CANCELLED"].includes(r.status) && Number(r.emdAmount) > 0 && r.emdMode !== "EXEMPT" && !r.emdRefundedOn;

export function TendersView({ rows, customers, quotes, extras, today, canCreate, canEdit }: {
  rows: Row[]; customers: ComboOption[]; quotes: QuoteOpt[]; extras: { logs: LogRow[]; attachments: AttachmentRow[] } | null; today: string; canCreate: boolean; canEdit: boolean;
}) {
  const { selectedId, select } = useSplitSelection();
  const [newOpen, setNewOpen] = useNewParam(canCreate);
  const [edit, setEdit] = React.useState<Row | null>(null);
  const filters = React.useMemo(() => [
    { key: "open", label: "Open", match: (r: Row) => ["PREPARING", "SUBMITTED"].includes(r.status) },
    { key: "due", label: "Due in 7 days", match: (r: Row) => r.status === "PREPARING" && r.dueDate >= today && r.dueDate <= addDays(today, 7) },
    { key: "emd", label: "EMD to recover", match: emdToRecover },
    { key: "bg", label: "BG expiring (30 d)", match: (r: Row) => !!r.bgExpiry && !r.emdRefundedOn && r.bgExpiry >= today && r.bgExpiry <= addDays(today, 30) && r.status !== "CANCELLED" },
    { key: "won", label: "Won", match: (r: Row) => r.status === "WON" },
    { key: "all", label: "All", match: () => true },
  ], [today]);
  const [filter, setFilter] = React.useState("open");
  const shown = rows.filter((filters.find((f) => f.key === filter) ?? filters[0]!).match);
  const sel = rows.find((r) => r.id === selectedId) ?? null;
  const columns = React.useMemo<ColumnDef<Row, unknown>[]>(() => [
    { accessorKey: "tenderNo", header: "Tender no.", size: 150, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "title", header: "For", cell: ({ row }) => <span className="min-w-0"><span className="block truncate">{row.original.title}</span><span className="block truncate text-xs text-muted">{row.original.authority}</span></span> },
    { accessorKey: "dueDate", header: "Due", size: 110, cell: ({ row }) => <span className={`font-mono text-xs ${row.original.status === "PREPARING" && row.original.dueDate < today ? "text-danger" : ""}`}>{formatDate(row.original.dueDate)}</span> },
    { accessorKey: "estimatedValue", header: "Estimate", size: 130, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={String(getValue())} /> },
    { accessorKey: "emdAmount", header: "EMD", size: 120, meta: { align: "right" }, cell: ({ row }) => <span className="inline-flex items-center gap-1">{emdToRecover(row.original) && <Badge tone="attention">Recover</Badge>}<Amount value={row.original.emdAmount} muted={row.original.emdMode === "EXEMPT"} /></span> },
    { accessorKey: "status", header: "Status", size: 110, cell: ({ getValue }) => <StatusPill status={STATUS[String(getValue())] ?? String(getValue())} /> },
  ], [today]);
  return (
    <>
      <PageHeader title="Tenders" description="Government and PSU bids: due dates, EMD and bank guarantees. You are reminded 3 days before a bid is due and 15 days before a guarantee expires."
        actions={canCreate && <Button variant="primary" onClick={() => setNewOpen(true)}><Plus /> New tender</Button>} />
      <SplitView
        list={<DataTable data={shown} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} exportFileName="tenders" searchPlaceholder="Filter by number, title, authority…"
          toolbar={<FilterChips filters={filters} rows={rows} value={filter} onChange={setFilter} dangerKeys={["emd", "due"]} />}
          emptyState={<EmptyState icon={Gavel} title="No tenders here" description="Record a tender when you decide to bid, to track its EMD, guarantee and result." />} />}
        detailTitle={sel ? `${sel.tenderNo}` : undefined}
        detail={sel && <TenderDetail key={sel.id} t={sel} today={today} canEdit={canEdit} extras={extras} onEdit={() => setEdit(sel)} />}
      />
      <TenderDialog open={newOpen || !!edit} onOpenChange={(o) => { if (!o) { setNewOpen(false); setEdit(null); } }} initial={edit} customers={customers} quotes={quotes} onSaved={(id) => select(id)} />
    </>
  );
}

function TenderDetail({ t, today, canEdit, extras, onEdit }: { t: Row; today: string; canEdit: boolean; extras: { logs: LogRow[]; attachments: AttachmentRow[] } | null; onEdit: () => void }) {
  const { run, busy } = useAction();
  const [reason, setReason] = React.useState<null | "LOST" | "CANCELLED" | "WON" | "SUBMITTED">(null);
  const [refundOpen, setRefundOpen] = React.useState(false);
  const [refundOn, setRefundOn] = React.useState(today);
  const actions: NextAction[] = [];
  if (canEdit) {
    if (t.status === "PREPARING") actions.push({ label: "Mark submitted", icon: Send, primary: true, onClick: () => (t.quotedValue ? setReason("SUBMITTED") : onEdit()) });
    if (t.status === "SUBMITTED") actions.push({ label: "Won", icon: Trophy, primary: true, onClick: () => setReason("WON") }, { label: "Lost", icon: ThumbsDown, onClick: () => setReason("LOST") });
    if (emdToRecover(t) || (t.status === "WON" && Number(t.emdAmount) > 0 && t.emdMode !== "EXEMPT" && !t.emdRefundedOn)) actions.push({ label: "EMD refunded", icon: Landmark, primary: emdToRecover(t), onClick: () => setRefundOpen(true) });
    if (["PREPARING", "SUBMITTED"].includes(t.status)) actions.push({ label: "Cancel", icon: Ban, onClick: () => setReason("CANCELLED") });
  }
  const hint = t.status === "PREPARING" ? (t.quotedValue ? `Bid due ${formatDate(t.dueDate)}` : "Enter the quoted value, then mark it submitted") : emdToRecover(t) ? "Ask the authority to return the EMD" : t.status === "WON" ? "Raise the sales order from the linked quotation" : undefined;
  const reasonCfg = { SUBMITTED: { title: "Mark tender submitted", label: "Submission reference / note", confirm: "Mark submitted" }, WON: { title: "Tender won", label: "LoA / PO reference", confirm: "Mark won" }, LOST: { title: "Tender lost", label: "Why did we lose? (L1 price, technical, …)", confirm: "Mark lost" }, CANCELLED: { title: "Cancel tender", label: "Reason", confirm: "Cancel tender" } } as const;
  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div><p className="font-medium">{t.title}</p><p className="text-sm text-muted">{t.authority}{t.portal ? ` · ${t.portal}` : ""}</p></div>
        <div className="flex items-center gap-2"><StatusPill status={STATUS[t.status] ?? t.status} />{canEdit && !["WON", "LOST", "CANCELLED"].includes(t.status) && <Button size="sm" onClick={onEdit}><Pencil /> Edit</Button>}</div>
      </div>
      <NextBestActionBar actions={actions} hint={hint} />
      <DL items={[
        ["Due", formatDate(t.dueDate)], ["Published", t.publishedOn ? formatDate(t.publishedOn) : "—"],
        ["Estimated value", formatINR(t.estimatedValue)], ["Our quote", t.quotedValue ? formatINR(t.quotedValue) : "—"],
        ["Customer", t.customer ?? "—"], ["Quotation", t.quotationId ? <Link key="q" className="text-accent-text hover:underline" href={`/sell/quotations/${t.quotationId}`}>{t.quotationNo ?? "Open"}</Link> : "—"],
      ]} />
      <section className="space-y-2">
        <SectionTitle>EMD & bank guarantee</SectionTitle>
        <DL items={[
          ["EMD", `${formatINR(t.emdAmount)}${t.emdMode ? ` · ${EMD_MODE[t.emdMode]}` : ""}`], ["EMD reference", t.emdRef ?? "—"],
          ["EMD refunded", t.emdRefundedOn ? formatDate(t.emdRefundedOn) : emdToRecover(t) ? "Not yet: recover it" : "—"],
          ["BG", t.bgNo ? `${t.bgNo}${t.bgBank ? ` · ${t.bgBank}` : ""}` : "—"], ["BG amount", t.bgAmount ? formatINR(t.bgAmount) : "—"],
          ["BG expiry", t.bgExpiry ? <span key="e" className={t.bgExpiry <= addDays(today, 15) && !t.emdRefundedOn ? "text-danger" : ""}>{formatDate(t.bgExpiry)}</span> : "—"],
        ]} />
      </section>
      {t.notes && <section><SectionTitle>Notes</SectionTitle><p className="whitespace-pre-wrap text-sm">{t.notes}</p></section>}
      {extras && <>
        <section><SectionTitle>Documents</SectionTitle><Attachments entity="Tender" entityId={t.id} items={extras.attachments} canEdit={canEdit} /></section>
        <section><SectionTitle>History</SectionTitle><HistoryList logs={extras.logs} /></section>
      </>}
      {reason && <ReasonDialog open onOpenChange={(o) => { if (!o) setReason(null); }} title={reasonCfg[reason].title} label={reasonCfg[reason].label} confirmLabel={reasonCfg[reason].confirm} danger={reason === "CANCELLED" || reason === "LOST"} busy={busy}
        onConfirm={async (note) => (await run(() => setTenderStatusAction({ id: t.id, status: reason, note }), { success: `Tender ${STATUS[reason]!.toLowerCase()}` })) !== false} />}
      <Dialog open={refundOpen} onOpenChange={setRefundOpen}>
        <DialogContent title="EMD refunded" description={`${formatINR(t.emdAmount)} from ${t.authority}`} className="w-[min(94vw,420px)]">
          <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if ((await run(() => markEmdRefundedAction({ id: t.id, on: refundOn }), { success: "EMD marked refunded" })) !== false) setRefundOpen(false); }}>
            <Field label="Received on" required><Input type="date" value={refundOn} max={today} onChange={(e) => setRefundOn(e.target.value)} /></Field>
            <div className="flex justify-end gap-2"><Button type="button" onClick={() => setRefundOpen(false)}>Back</Button><Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save</Button></div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const blank = { tenderNo: "", title: "", authority: "", customerId: "", portal: "", publishedOn: "", dueDate: "", estimatedValue: "", quotedValue: "", emdAmount: "", emdMode: "", emdRef: "", bgNo: "", bgBank: "", bgAmount: "", bgExpiry: "", quotationId: "", notes: "" };

function TenderDialog({ open, onOpenChange, initial, customers, quotes, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; initial: Row | null; customers: ComboOption[]; quotes: QuoteOpt[]; onSaved: (id: string) => void }) {
  const { run, busy, errors } = useAction();
  const [f, setF] = React.useState(blank);
  React.useEffect(() => {
    if (!open) return;
    if (!initial) return setF(blank);
    const s = (v: string | null) => v ?? "";
    setF({ tenderNo: initial.tenderNo, title: initial.title, authority: initial.authority, customerId: s(initial.customerId), portal: s(initial.portal), publishedOn: s(initial.publishedOn), dueDate: initial.dueDate,
      estimatedValue: Number(initial.estimatedValue) ? initial.estimatedValue : "", quotedValue: s(initial.quotedValue), emdAmount: Number(initial.emdAmount) ? initial.emdAmount : "", emdMode: s(initial.emdMode), emdRef: s(initial.emdRef),
      bgNo: s(initial.bgNo), bgBank: s(initial.bgBank), bgAmount: s(initial.bgAmount), bgExpiry: s(initial.bgExpiry), quotationId: s(initial.quotationId), notes: s(initial.notes) });
  }, [open, initial]);
  const up = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const quoteOpts = f.customerId ? quotes.filter((q) => q.customerId === f.customerId) : quotes;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await run(() => saveTenderAction({ ...f, id: initial?.id ?? null, emdMode: (f.emdMode || null) as "DD" | "BG" | "ONLINE" | "EXEMPT" | null }), { success: initial ? "Tender updated" : "Tender recorded" });
    if (r) { onOpenChange(false); onSaved(r.id); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={initial ? `Edit ${initial.tenderNo}` : "New tender"} className="w-[min(96vw,760px)]">
        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Tender number" error={errors.tenderNo} required><Input value={f.tenderNo} onChange={up("tenderNo")} className="font-mono" /></Field>
            <Field label="Issuing authority" error={errors.authority} required><Input value={f.authority} onChange={up("authority")} placeholder="e.g. Demo State Transmission Corp" /></Field>
            <Field label="Subject of the tender" error={errors.title} required className="sm:col-span-2"><Input value={f.title} onChange={up("title")} placeholder="Supply of 6000 LPH transformer oil filtration plant" /></Field>
            <Field label="Customer (if in masters)"><Combobox options={customers} value={f.customerId} onChange={(v) => setF({ ...f, customerId: v, quotationId: "" })} placeholder="Optional" /></Field>
            <Field label="Portal"><Input value={f.portal} onChange={up("portal")} placeholder="GeM, eProcure, nProcure…" /></Field>
            <Field label="Published on" error={errors.publishedOn}><Input type="date" value={f.publishedOn} onChange={up("publishedOn")} /></Field>
            <Field label="Bid due" error={errors.dueDate} required><Input type="date" value={f.dueDate} onChange={up("dueDate")} /></Field>
            <Field label="Estimated value (₹)" error={errors.estimatedValue}><Input inputMode="decimal" value={f.estimatedValue} onChange={up("estimatedValue")} className="text-right font-mono" /></Field>
            <Field label="Our quoted value (₹)" error={errors.quotedValue}><Input inputMode="decimal" value={f.quotedValue} onChange={up("quotedValue")} className="text-right font-mono" /></Field>
            <Field label="Linked quotation" className="sm:col-span-2"><Combobox options={quoteOpts} value={f.quotationId} onChange={(v) => setF({ ...f, quotationId: v })} placeholder="Optional" /></Field>
          </div>
          <fieldset className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-3">
            <legend className="px-1 text-sm font-medium">EMD & bank guarantee</legend>
            <Field label="EMD (₹)" error={errors.emdAmount}><Input inputMode="decimal" value={f.emdAmount} onChange={up("emdAmount")} className="text-right font-mono" /></Field>
            <Field label="Mode"><NativeSelect value={f.emdMode} onChange={up("emdMode")}><option value="">—</option>{Object.entries(EMD_MODE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect></Field>
            <Field label="DD / UTR reference"><Input value={f.emdRef} onChange={up("emdRef")} /></Field>
            <Field label="BG number" error={errors.bgNo}><Input value={f.bgNo} onChange={up("bgNo")} /></Field>
            <Field label="Bank"><Input value={f.bgBank} onChange={up("bgBank")} /></Field>
            <Field label="BG amount (₹)" error={errors.bgAmount}><Input inputMode="decimal" value={f.bgAmount} onChange={up("bgAmount")} className="text-right font-mono" /></Field>
            <Field label="BG expiry" error={errors.bgExpiry}><Input type="date" value={f.bgExpiry} onChange={up("bgExpiry")} /></Field>
          </fieldset>
          <Field label="Notes"><Textarea rows={3} value={f.notes} onChange={up("notes")} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save tender</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
