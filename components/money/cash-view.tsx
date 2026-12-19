"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { Ban, Banknote, Plus, Wallet } from "lucide-react";
import Decimal from "decimal.js";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { Checkbox, Dialog, DialogContent } from "@/components/ui/overlay";
import { DL, SectionTitle } from "@/components/records/record-extras";
import { PAYMENT_MODES } from "@/lib/accounts";
import { formatDate, formatINR, formatINRCompact } from "@/lib/format";
import { cancelPaymentAction, cancelReceiptAction, createPaymentAction, createReceiptAction } from "@/server/actions/money";
import { cn } from "@/lib/utils";

export type CashMode = "receipt" | "payment";
export type CashRow = {
  id: string; docNo: string; date: string; partyId: string; partyName: string; amount: string; tdsAmount: string; mode: string; reference: string | null; notes: string | null;
  status: string; bank: string; cancelledReason: string | null; unallocated: string; allocations: { docId: string; docNo: string; amount: string; extra?: string | null }[];
};
export type OpenDoc = { id: string; docNo: string; ref?: string | null; date: string; dueDate: string; partyId: string; balance: string; daysOverdue: number };
type Props = {
  mode: CashMode; rows: CashRow[]; parties: { id: string; name: string; code: string }[]; openDocs: OpenDoc[]; banks: { id: string; name: string; kind: string | null }[];
  perms: { create: boolean; cancel: boolean }; prefill: { open: boolean; partyId: string | null; docId: string | null };
};

const T = {
  receipt: { title: "Receipts", description: "Money received from customers, allocated to their invoices (oldest first unless you choose). TDS deducted by the customer is credited too.", party: "Customer", docs: "invoices", doc: "Invoice", new: "New receipt", docHref: (id: string) => `/money/invoices/${id}`, empty: "Record a receipt when a customer pays." },
  payment: { title: "Payments", description: "Payments to vendors against posted bills. TDS is already deducted on the bill, so pay the net amount.", party: "Vendor", docs: "bills", doc: "Bill", new: "New payment", docHref: (id: string) => `/buy/bills/${id}`, empty: "Pay a vendor against their approved bills." },
} as const;

export function CashView({ mode, rows, parties, openDocs, banks, perms, prefill }: Props) {
  const router = useRouter();
  const t = T[mode];
  const { selectedId, select } = useSplitSelection();
  const [newOpen, setNewOpen] = React.useState(prefill.open && perms.create);
  const [filter, setFilter] = React.useState<"posted" | "cancelled" | "all">("posted");
  const [cancel, setCancel] = React.useState<CashRow | null>(null);
  const data = React.useMemo(() => rows.filter((r) => filter === "all" || (filter === "posted" ? r.status !== "CANCELLED" : r.status === "CANCELLED")), [rows, filter]);
  const sel = rows.find((r) => r.id === selectedId) ?? null;
  const month = new Date().toISOString().slice(0, 7);
  const monthTotal = rows.filter((r) => r.status !== "CANCELLED" && r.date.startsWith(month)).reduce((s, r) => s + Number(r.amount), 0);

  const columns = React.useMemo<ColumnDef<CashRow, unknown>[]>(() => [
    { accessorKey: "docNo", header: "Number", size: 150, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "date", header: "Date", size: 105, cell: ({ getValue }) => <span className="font-mono text-xs">{formatDate(String(getValue()))}</span> },
    { accessorKey: "partyName", header: t.party, cell: ({ getValue }) => <span className="truncate font-medium">{String(getValue())}</span> },
    { accessorKey: "mode", header: "Mode", size: 90, cell: ({ row }) => <span className="text-muted">{row.original.mode}{row.original.reference ? ` · ${row.original.reference}` : ""}</span> },
    { accessorKey: "bank", header: "Bank", size: 140, cell: ({ getValue }) => <span className="truncate text-muted">{String(getValue())}</span> },
    { accessorKey: "amount", header: "Amount", size: 130, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={String(getValue())} /> },
    { id: "alloc", header: "Against", size: 170, accessorFn: (r) => r.allocations.map((a) => a.docNo).join(", "), cell: ({ row }) => <span className="truncate font-mono text-xs text-muted">{row.original.allocations.map((a) => a.docNo).join(", ") || (Number(row.original.unallocated) > 0 ? "On account" : "—")}</span> },
    { accessorKey: "status", header: "Status", size: 110, cell: ({ getValue }) => <StatusPill status={String(getValue()) === "CANCELLED" ? "Cancelled" : "Posted"} /> },
  ], [t.party]);

  const newBtn = perms.create ? <Button variant="primary" onClick={() => setNewOpen(true)}><Plus /> {t.new}</Button> : undefined;
  return (
    <>
      <PageHeader title={t.title} description={t.description} actions={newBtn} />
      <SplitView
        list={
          <DataTable data={data} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} searchPlaceholder={`Filter by number, ${t.party.toLowerCase()}, reference…`} exportFileName={t.title.toLowerCase()}
            toolbar={
              <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Status filter">
                {(["posted", "cancelled", "all"] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={filter === k} onClick={() => setFilter(k)} className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs capitalize", filter === k ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted hover:bg-surface-2")}>{k} <span className="font-mono text-subtle">{rows.filter((r) => k === "all" || (k === "posted" ? r.status !== "CANCELLED" : r.status === "CANCELLED")).length}</span></button>)}
                <span className="ml-2 font-mono text-xs text-subtle">this month {formatINRCompact(monthTotal)}</span>
              </div>
            }
            emptyState={<EmptyState icon={mode === "receipt" ? Wallet : Banknote} title={`No ${t.title.toLowerCase()} yet`} description={t.empty} actions={newBtn} />}
          />
        }
        detailTitle={sel && <span className="font-mono">{sel.docNo}</span>}
        detail={sel ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2"><StatusPill status={sel.status === "CANCELLED" ? "Cancelled" : "Posted"} /><span className="ml-auto font-mono text-lg font-semibold">{formatINR(sel.amount)}</span></div>
            {sel.status === "CANCELLED" && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">Cancelled: {sel.cancelledReason}</p>}
            <DL items={[[t.party, sel.partyName], ["Date", formatDate(sel.date)], ["Mode", sel.mode], ["Reference", sel.reference || "—"], ["Bank / cash", sel.bank], ...(mode === "receipt" ? [["TDS by customer", formatINR(sel.tdsAmount)] as [string, string]] : []), ["On account", formatINR(sel.unallocated)], ["Notes", sel.notes || "—"]]} />
            <section>
              <SectionTitle>Allocated to</SectionTitle>
              {sel.allocations.length === 0 ? <p className="text-sm text-muted">Not allocated — held on account.</p> : (
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {sel.allocations.map((a) => <li key={a.docId} className="flex items-center gap-2 px-3 py-2 text-sm"><Link href={t.docHref(a.docId)} className="font-mono text-info hover:underline">{a.docNo}</Link>{a.extra && <span className="text-muted">· {a.extra}</span>}<span className="ml-auto font-mono">{formatINR(a.amount)}</span></li>)}
                </ul>
              )}
            </section>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" asChild><Link href={`/money/ledgers?tab=ledger&party=${sel.partyId}`}>Party ledger</Link></Button>
              {perms.cancel && sel.status !== "CANCELLED" && <Button variant="outline" size="sm" className="text-danger" onClick={() => setCancel(sel)}><Ban /> Cancel</Button>}
            </div>
          </div>
        ) : null}
      />
      {perms.create && <NewDialog key={String(newOpen)} mode={mode} open={newOpen} onClose={() => setNewOpen(false)} parties={parties} openDocs={openDocs} banks={banks} prefill={prefill} onDone={(id) => { setNewOpen(false); router.replace(`/money/${mode === "receipt" ? "receipts" : "payments"}?id=${id}`); router.refresh(); }} />}
      <CancelDialog key={cancel?.id ?? "cancel-none"} row={cancel} onClose={() => setCancel(null)} onConfirm={async (reason) => {
        const r = mode === "receipt" ? await cancelReceiptAction(cancel!.id, reason) : await cancelPaymentAction(cancel!.id, reason);
        if (!r.ok) { toast.error(r.error); return false; }
        toast.success(`${cancel!.docNo} cancelled and its allocations reversed`);
        router.refresh();
        return true;
      }} />
    </>
  );
}

function NewDialog({ mode, open, onClose, parties, openDocs, banks, prefill, onDone }: { mode: CashMode; open: boolean; onClose: () => void; parties: Props["parties"]; openDocs: OpenDoc[]; banks: Props["banks"]; prefill: Props["prefill"]; onDone: (id: string) => void }) {
  const t = T[mode];
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<Record<string, string>>({});
  const [partyId, setPartyId] = React.useState(prefill.partyId ?? "");
  const docs = openDocs.filter((d) => d.partyId === partyId);
  const pre = prefill.docId ? openDocs.find((d) => d.id === prefill.docId) : undefined;
  const [f, setF] = React.useState({ date: new Date().toISOString().slice(0, 10), amount: pre?.balance ?? "", tds: "", mode: "NEFT", bankAccountId: banks.find((b) => b.kind === "BANK")?.id ?? banks[0]?.id ?? "", reference: "", notes: "" });
  const [manual, setManual] = React.useState(!!pre);
  const [alloc, setAlloc] = React.useState<Record<string, string>>(pre ? { [pre.id]: pre.balance } : {});
  const due = docs.reduce((s, d) => s.add(d.balance), new Decimal(0));
  const credit = new Decimal(Number(f.amount) || 0).add(mode === "receipt" ? Number(f.tds) || 0 : 0);
  const allocated = Object.entries(alloc).filter(([id]) => docs.some((d) => d.id === id)).reduce((s, [, v]) => s.add(Number(v) || 0), new Decimal(0));
  // FIFO preview when not choosing invoices by hand
  const fifo = React.useMemo(() => { let left = credit; return Object.fromEntries([...docs].sort((a, b) => a.date.localeCompare(b.date)).map((d) => { const a = Decimal.min(left, d.balance); left = left.sub(a); return [d.id, a.gt(0) ? a.toFixed(2) : ""]; })); }, [docs, credit]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const allocations = manual ? Object.entries(alloc).filter(([id, v]) => docs.some((d) => d.id === id) && Number(v) > 0) : [];
    const base = { date: f.date, amount: f.amount, mode: f.mode, bankAccountId: f.bankAccountId, reference: f.reference || null, notes: f.notes || null };
    const r = mode === "receipt"
      ? await createReceiptAction({ ...base, customerId: partyId, tdsAmount: f.tds || "0", allocations: manual ? allocations.map(([invoiceId, amount]) => ({ invoiceId, amount })) : undefined })
      : await createPaymentAction({ ...base, vendorId: partyId, allocations: manual ? allocations.map(([billId, amount]) => ({ billId, amount })) : undefined });
    setBusy(false);
    if (!r.ok) { setErr(r.fieldErrors ?? {}); return void toast.error(r.error); }
    toast.success(`${mode === "receipt" ? "Receipt" : "Payment"} ${r.data!.docNo} posted`);
    onDone(r.data!.id);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={t.new} description={mode === "receipt" ? "Posts to the bank and the customer's ledger at once." : "Posts to the bank and the vendor's ledger at once."} className="max-w-3xl">
        <form className="space-y-4" onSubmit={submit}>
          <div className="grid grid-cols-2 gap-3 @container">
            <Field label={t.party} required error={err.customerId ?? err.vendorId} className="col-span-2">
              <Combobox value={partyId} onChange={(v) => { setPartyId(v); setAlloc({}); setManual(false); }} options={parties.map((p) => { const n = openDocs.filter((d) => d.partyId === p.id); const b = n.reduce((s, d) => s + Number(d.balance), 0); return { value: p.id, label: p.name, hint: b > 0 ? `${n.length} open · ${formatINRCompact(b)}` : p.code, keywords: [p.code] }; })} />
            </Field>
            <Field label="Date" htmlFor="cv-date" required><Input id="cv-date" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
            <Field label={mode === "receipt" ? "Amount received" : "Amount paid"} htmlFor="cv-amt" required error={err.amount}><Input id="cv-amt" inputMode="decimal" className="text-right font-mono" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
            {mode === "receipt" && <Field label="TDS deducted by customer" htmlFor="cv-tds" hint="Credited to the invoice; claimed against Form 26AS"><Input id="cv-tds" inputMode="decimal" className="text-right font-mono" value={f.tds} onChange={(e) => setF({ ...f, tds: e.target.value })} placeholder="0" /></Field>}
            <Field label="Mode" htmlFor="cv-mode"><NativeSelect id="cv-mode" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>{PAYMENT_MODES.map((m) => <option key={m}>{m}</option>)}</NativeSelect></Field>
            <Field label="Bank / cash" htmlFor="cv-bank" required error={err.bankAccountId}><NativeSelect id="cv-bank" value={f.bankAccountId} onChange={(e) => setF({ ...f, bankAccountId: e.target.value })}>{banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</NativeSelect></Field>
            <Field label={f.mode === "CHEQUE" ? "Cheque no." : "UTR / reference"} htmlFor="cv-ref"><Input id="cv-ref" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
          </div>

          {partyId && (
            <section>
              <SectionTitle action={docs.length > 0 && <label className="flex items-center gap-2 text-xs"><Checkbox checked={manual} onCheckedChange={(v) => { setManual(v === true); if (v === true && !Object.keys(alloc).length) setAlloc(Object.fromEntries(Object.entries(fifo).filter(([, a]) => a))); }} /> Choose {t.docs}</label>}>Open {t.docs} · {formatINR(due.toFixed(2))} due</SectionTitle>
              {docs.length === 0 ? <p className="text-sm text-muted">No open {t.docs}. The amount is held on account.</p> : (
                <div className="max-h-56 overflow-auto rounded-lg border border-border">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-surface-2 text-left text-xs text-muted"><tr><th className="px-3 py-1.5 font-medium">{t.doc}</th><th className="font-medium">Due</th><th className="text-right font-medium">Balance</th><th className="w-36 px-3 text-right font-medium">Allocate</th></tr></thead>
                    <tbody>
                      {docs.map((d) => (
                        <tr key={d.id} className="border-t border-border">
                          <td className="px-3 py-1.5"><span className="font-mono text-xs">{d.docNo}</span>{d.ref && <span className="text-xs text-muted"> · {d.ref}</span>}</td>
                          <td className={cn("font-mono text-xs", d.daysOverdue > 0 && "text-danger")}>{formatDate(d.dueDate)}{d.daysOverdue > 0 && ` · ${d.daysOverdue}d`}</td>
                          <td className="text-right font-mono text-xs">{formatINR(d.balance)}</td>
                          <td className="px-3 py-1">{manual
                            ? <Input aria-label={`Allocate to ${d.docNo}`} inputMode="decimal" className="h-7 text-right font-mono text-xs" value={alloc[d.id] ?? ""} onChange={(e) => setAlloc({ ...alloc, [d.id]: e.target.value })} />
                            : <span className="block text-right font-mono text-xs text-muted">{fifo[d.id] ? formatINR(fifo[d.id]!) : "—"}</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {manual && <p className={cn("mt-2 text-xs", allocated.gt(credit) ? "text-danger" : "text-muted")}>Allocated {formatINR(allocated.toFixed(2))} of {formatINR(credit.toFixed(2))}{credit.gt(allocated) ? ` · ${formatINR(credit.sub(allocated).toFixed(2))} on account` : ""}</p>}
              {!manual && docs.length > 0 && <p className="mt-2 text-xs text-muted">Oldest first. {credit.gt(due) ? `${formatINR(credit.sub(due).toFixed(2))} will be held on account.` : ""}</p>}
            </section>
          )}
          <Field label="Notes" htmlFor="cv-notes"><Textarea id="cv-notes" rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={busy || !partyId || !(Number(f.amount) > 0) || (manual && allocated.gt(credit))}>Post {mode}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CancelDialog({ row, onClose, onConfirm }: { row: CashRow | null; onClose: () => void; onConfirm: (reason: string) => Promise<boolean> }) {
  const [text, setText] = React.useState("");
  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Cancel ${row?.docNo ?? ""}`} description="The voucher is reversed and the invoices or bills it paid become open again.">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await onConfirm(text)) onClose(); }}>
          <Field label="Reason" htmlFor="cc-r" required><Textarea id="cc-r" rows={2} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Back</Button><Button type="submit" variant="danger" disabled={text.trim().length < 3}>Cancel {row?.docNo}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
