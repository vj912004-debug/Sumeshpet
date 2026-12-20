"use client";
import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Copy, MessageSquareText } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { Dialog, DialogContent, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { Textarea } from "@/components/ui/input";
import { formatDate, formatINR, formatIndianNumber } from "@/lib/format";
import type { payables, receivables, retentions } from "@/server/queries/money";
import { cn } from "@/lib/utils";

type AR = Awaited<ReturnType<typeof receivables>>;
type AP = Awaited<ReturnType<typeof payables>>;
type RT = Awaited<ReturnType<typeof retentions>>;
const m = (v: string) => (Number(v) === 0 ? "" : formatIndianNumber(v, 2));

export function AgeingView({ ar, ap, rt, companyName, show }: { ar: AR | null; ap: AP | null; rt: RT | null; companyName: string; show: { ar: boolean; ap: boolean } }) {
  const [remind, setRemind] = React.useState<string | null>(null);
  const [party, setParty] = React.useState<string | null>(null);
  const rtDue = (rt ?? []).filter((r) => r.dueDate && r.dueDate <= (ar?.asOf ?? "")).reduce((s, r) => s + Number(r.amount), 0);
  return (
    <>
      <PageHeader title="Receivables & ageing" description="What customers owe and what we owe vendors, aged from the due date. Overdue customers are blocked on new orders and dispatch beyond the allowed days unless the owner approves." />
      <Tabs defaultValue={show.ar ? "ar" : "ap"}>
        <TabsList>
          {show.ar && <TabsTrigger value="ar">Receivables · {formatINR(ar!.summary.total)}</TabsTrigger>}
          {show.ap && <TabsTrigger value="ap">Payables · {formatINR(ap!.summary.total)}</TabsTrigger>}
          {show.ar && <TabsTrigger value="rt">Retention ({rt!.length})</TabsTrigger>}
        </TabsList>

        {show.ar && ar && (
          <TabsContent value="ar" className="space-y-4 pt-4">
            <Buckets buckets={ar.summary.buckets} />
            <PartyTable head="Customer" rows={ar.byCustomer.map((c) => ({ id: c.customerId, name: c.customerName, buckets: c.buckets, total: c.total, extra: c.maxDays > 0 ? `${c.maxDays}d oldest` : null, limit: c.creditLimit }))}
              selected={party} onSelect={setParty} ledgerHref={(id) => `/money/ledgers?tab=ledger&party=${id}`} onRemind={(id) => setRemind(id)} />
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-subtle">Open invoices{party && ` · ${ar.byCustomer.find((c) => c.customerId === party)?.customerName}`}{party && <button type="button" className="ml-2 cursor-pointer text-info normal-case tracking-normal hover:underline" onClick={() => setParty(null)}>show all</button>}</h3>
              <DocTable rows={ar.invoices.filter((i) => !party || i.customerId === party).map((i) => ({ id: i.id, href: i.kind === "OPENING" ? null : `/money/invoices/${i.id}`, docNo: i.docNo, party: i.customerName, date: i.docDate, due: i.dueDate, total: i.total, balance: i.balance, days: i.daysOverdue }))} />
            </section>
          </TabsContent>
        )}

        {show.ap && ap && (
          <TabsContent value="ap" className="space-y-4 pt-4">
            <Buckets buckets={ap.summary.buckets} />
            <PartyTable head="Vendor" rows={ap.byVendor.map((v) => ({ id: v.vendorId, name: v.vendorName, buckets: v.buckets, total: v.total, extra: null, limit: null }))} selected={null} onSelect={() => {}} ledgerHref={(id) => `/money/ledgers?tab=ledger&party=${id}`} payHref={(id) => `/money/payments?new=1&vendor=${id}`} />
            <DocTable rows={ap.bills.map((b) => ({ id: b.id, href: b.isOpening ? null : `/buy/bills/${b.id}`, docNo: b.isOpening ? b.docNo : b.vendorInvoiceNo ? `${b.docNo} · ${b.vendorInvoiceNo}` : b.docNo, party: b.vendorName, date: b.docDate, due: b.dueDate, total: b.total, balance: b.balance, days: b.daysOverdue }))} />
          </TabsContent>
        )}

        {show.ar && rt && (
          <TabsContent value="rt" className="space-y-3 pt-4">
            <p className="text-sm text-muted">Retention held back on machine orders, due a set number of days after commissioning (or dispatch, until commissioned). {rtDue > 0 && <b className="text-foreground">{formatINR(rtDue.toFixed(2))} is due now.</b>}</p>
            <div className="overflow-x-auto rounded-lg border border-border bg-surface">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-left text-xs text-muted"><tr><th className="px-3 py-2 font-medium">Sales order</th><th className="font-medium">Customer</th><th className="font-medium">Milestone</th><th className="font-medium">Invoice</th><th className="font-medium">Commissioned</th><th className="font-medium">Due</th><th className="px-3 text-right font-medium">Amount</th><th className="px-3 font-medium">Status</th></tr></thead>
                <tbody>
                  {rt.map((r) => {
                    const due = !!r.dueDate && r.dueDate <= (ar?.asOf ?? "");
                    return (
                      <tr key={r.id} className="border-t border-border">
                        <td className="px-3 py-1.5"><Link href={`/sell/sales-orders/${r.soId}`} className="font-mono text-xs text-info hover:underline">{r.soNo}</Link></td>
                        <td>{r.customerName}</td><td className="text-muted">{r.label}</td>
                        <td>{r.invoiceId ? <Link href={`/money/invoices/${r.invoiceId}`} className="font-mono text-xs text-info hover:underline">{r.invoiceNo}</Link> : <span className="text-xs text-muted">Not invoiced</span>}</td>
                        <td className="font-mono text-xs">{r.commissionedOn ? formatDate(r.commissionedOn) : "—"}</td>
                        <td className={cn("font-mono text-xs", due && "font-semibold text-danger")}>{r.dueDate ? formatDate(r.dueDate) : "—"}</td>
                        <td className="px-3 text-right font-mono">{formatIndianNumber(r.amount, 2)}</td>
                        <td className="px-3"><StatusPill status={due ? "Overdue" : r.status === "INVOICED" ? "Invoiced" : "Pending"} /></td>
                      </tr>
                    );
                  })}
                  {rt.length === 0 && <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">No retention outstanding.</td></tr>}
                </tbody>
              </table>
            </div>
          </TabsContent>
        )}
      </Tabs>
      {ar && <ReminderDialog key={remind ?? "rm-none"} customerId={remind} ar={ar} companyName={companyName} onClose={() => setRemind(null)} />}
    </>
  );
}

function Buckets({ buckets }: { buckets: { bucket: string; amount: string }[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
      {buckets.map((b, i) => (
        <div key={b.bucket} className="rounded-lg border border-border bg-surface p-3">
          <p className="text-xs text-muted">{b.bucket === "Not due" ? "Not yet due" : `${b.bucket} days overdue`}</p>
          <p className={cn("font-mono text-lg font-semibold", i >= 3 && Number(b.amount) > 0 && "text-danger")}>{formatINR(b.amount)}</p>
        </div>
      ))}
    </div>
  );
}

type PRow = { id: string; name: string; buckets: { bucket: string; amount: string }[]; total: string; extra: string | null; limit: string | null };
function PartyTable({ head, rows, selected, onSelect, ledgerHref, onRemind, payHref }: { head: string; rows: PRow[]; selected: string | null; onSelect: (id: string) => void; ledgerHref: (id: string) => string; onRemind?: (id: string) => void; payHref?: (id: string) => string }) {
  const labels = rows[0]?.buckets.map((b) => b.bucket) ?? ["Not due", "1–30", "31–60", "61–90", "90+"];
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="w-full text-sm">
        <thead className="bg-surface-2 text-left text-xs text-muted"><tr><th className="px-3 py-2 font-medium">{head}</th>{labels.map((l) => <th key={l} className="px-3 text-right font-medium">{l}</th>)}<th className="px-3 text-right font-medium">Total</th>{rows.some((r) => r.limit) && <th className="px-3 text-right font-medium">Credit limit</th>}<th className="px-3" /></tr></thead>
        <tbody>
          {rows.map((r) => {
            const over = r.limit != null && Number(r.limit) > 0 && Number(r.total) > Number(r.limit);
            return (
              <tr key={r.id} className={cn("cursor-pointer border-t border-border hover:bg-surface-2", selected === r.id && "bg-selected")} onClick={() => onSelect(r.id)}>
                <td className="px-3 py-1.5"><span className="font-medium">{r.name}</span>{r.extra && <span className="ml-2 text-xs text-danger">{r.extra}</span>}</td>
                {r.buckets.map((b, i) => <td key={b.bucket} className={cn("px-3 text-right font-mono", i >= 3 && Number(b.amount) > 0 && "text-danger")}>{m(b.amount)}</td>)}
                <td className="px-3 text-right font-mono font-medium">{formatIndianNumber(r.total, 2)}</td>
                {rows.some((x) => x.limit) && <td className={cn("px-3 text-right font-mono text-xs", over ? "text-danger" : "text-muted")}>{r.limit && Number(r.limit) > 0 ? formatIndianNumber(r.limit, 0) : "—"}</td>}
                <td className="whitespace-nowrap px-3 text-right" onClick={(e) => e.stopPropagation()}>
                  <Button size="sm" variant="ghost" asChild><Link href={ledgerHref(r.id)}>Ledger</Link></Button>
                  {onRemind && <Button size="sm" variant="ghost" onClick={() => onRemind(r.id)}><MessageSquareText /> Reminder</Button>}
                  {payHref && <Button size="sm" variant="ghost" asChild><Link href={payHref(r.id)}>Pay</Link></Button>}
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && <tr><td colSpan={9} className="px-3 py-8 text-center text-muted">Nothing outstanding.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

type DRow = { id: string; href: string | null; docNo: string; party: string; date: string; due: string; total: string; balance: string; days: number };
function DocTable({ rows }: { rows: DRow[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="w-full text-sm">
        <thead className="bg-surface-2 text-left text-xs text-muted"><tr><th className="px-3 py-2 font-medium">Document</th><th className="font-medium">Party</th><th className="font-medium">Date</th><th className="font-medium">Due</th><th className="px-3 text-right font-medium">Total</th><th className="px-3 text-right font-medium">Balance</th><th className="px-3 text-right font-medium">Overdue</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-border">
              <td className="px-3 py-1.5">{r.href ? <Link href={r.href} className="font-mono text-xs text-info hover:underline">{r.docNo}</Link> : <span className="font-mono text-xs">{r.docNo} <span className="font-sans text-subtle">· opening</span></span>}</td>
              <td className="truncate">{r.party}</td><td className="font-mono text-xs">{formatDate(r.date)}</td><td className="font-mono text-xs">{formatDate(r.due)}</td>
              <td className="px-3 text-right font-mono text-muted">{formatIndianNumber(r.total, 2)}</td><td className="px-3 text-right font-mono">{formatIndianNumber(r.balance, 2)}</td>
              <td className={cn("px-3 text-right font-mono text-xs", r.days > 60 ? "font-semibold text-danger" : r.days > 0 ? "text-danger" : "text-muted")}>{r.days > 0 ? `${r.days}d` : "—"}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-muted">Nothing open.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/** A polite reminder drafted from the open invoices; the user copies and sends it themselves. */
function ReminderDialog({ customerId, ar, companyName, onClose }: { customerId: string | null; ar: AR; companyName: string; onClose: () => void }) {
  const c = ar.byCustomer.find((x) => x.customerId === customerId);
  const inv = ar.invoices.filter((i) => i.customerId === customerId);
  const overdue = inv.filter((i) => i.daysOverdue > 0);
  const list = (overdue.length ? overdue : inv).map((i) => `• ${i.docNo} dated ${formatDate(i.docDate)} — ${formatINR(i.balance)}${i.daysOverdue > 0 ? ` (due ${formatDate(i.dueDate)}, ${i.daysOverdue} days overdue)` : ` (due ${formatDate(i.dueDate)})`}`).join("\n");
  const [text, setText] = React.useState(c ? `Dear Sir/Madam,\n\nGreetings from ${companyName}. As per our records, the following ${overdue.length ? "invoices are overdue" : "invoices are open"} on your account:\n\n${list}\n\nTotal outstanding: ${formatINR(c.total)}\n\nWe request you to kindly arrange the payment at the earliest. If already paid, please share the UTR so we can update our records.\n\nThank you,\nAccounts — ${companyName}` : "");
  return (
    <Dialog open={!!c} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Reminder to ${c?.customerName ?? ""}`} description="A draft from the open invoices. Edit, copy, and send it by email or WhatsApp." className="max-w-2xl">
        <Textarea aria-label="Reminder text" rows={14} value={text} onChange={(e) => setText(e.target.value)} className="font-mono text-xs" />
        <div className="mt-3 flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Close</Button><Button variant="primary" onClick={async () => { await navigator.clipboard.writeText(text); toast.success("Copied"); }}><Copy /> Copy</Button></div>
      </DialogContent>
    </Dialog>
  );
}
