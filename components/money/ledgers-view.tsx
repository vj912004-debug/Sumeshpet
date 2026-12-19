"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { toast } from "sonner";
import { Ban, BookOpen, Plus, Trash2 } from "lucide-react";
import Decimal from "decimal.js";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { formatDate, formatINR, formatIndianNumber } from "@/lib/format";
import { cancelJournalAction, createJournalAction } from "@/server/actions/money";
import type { accountsList, dayBook, ledgerStatement, profitAndLoss, trialBalance } from "@/server/queries/money";
import { cn } from "@/lib/utils";

type Tab = "tb" | "ledger" | "daybook" | "pl" | "journal";
const TABS: { key: Tab; label: string }[] = [
  { key: "tb", label: "Trial balance" }, { key: "ledger", label: "Ledger" }, { key: "daybook", label: "Day book" }, { key: "pl", label: "P&L by business line" }, { key: "journal", label: "Journal & contra" },
];
const COST_CENTRE_OPTIONS = [["", "—"], ["MFG", "Manufacturing"], ["SERVICE", "Service"], ["RENTAL", "Rental"], ["ADMIN", "Admin"]] as const;
const GROUP_LABEL: Record<string, string> = { ASSET: "Assets", LIABILITY: "Liabilities", EQUITY: "Capital", INCOME: "Income", EXPENSE: "Expenses" };

type Accounts = Awaited<ReturnType<typeof accountsList>>;
type Props = {
  tab: Tab; from: string; to: string; asOf: string; accountId: string | null; partyId: string | null;
  accounts: Accounts; parties: { id: string; name: string; type: "CUSTOMER" | "VENDOR" }[];
  tb: Awaited<ReturnType<typeof trialBalance>> | null;
  ledger: Awaited<ReturnType<typeof ledgerStatement>> | null;
  daybook: Awaited<ReturnType<typeof dayBook>> | null;
  pl: Awaited<ReturnType<typeof profitAndLoss>> | null;
  perms: { journal: boolean; cancel: boolean };
};

const money = (v: string) => (Number(v) === 0 ? "" : formatIndianNumber(v, 2));

export function LedgersView(p: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) if (v === null || v === "") next.delete(k); else next.set(k, v);
    router.push(`${pathname}?${next.toString()}`, { scroll: false });
  };
  const [journalOpen, setJournalOpen] = React.useState(() => p.perms.journal && params.get("new") === "1");
  const [cancelId, setCancelId] = React.useState<{ id: string; docNo: string } | null>(null);
  const ledgers = p.accounts.filter((a) => !a.isGroup);

  return (
    <>
      <PageHeader title="Ledgers & journals" description="Every posted document lands here as a voucher. Drill from the trial balance into any ledger, and from any line to its source document."
        actions={p.perms.journal ? <Button variant="primary" onClick={() => setJournalOpen(true)}><Plus /> Journal / contra</Button> : undefined} />
      <div className="mb-4 flex flex-wrap items-end gap-3 border-b border-border">
        <nav className="flex gap-1" aria-label="Ledger views">
          {TABS.map((t) => <button key={t.key} type="button" onClick={() => go({ tab: t.key })} className={cn("-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm", p.tab === t.key ? "border-accent font-medium" : "border-transparent text-muted hover:text-foreground")} aria-current={p.tab === t.key ? "page" : undefined}>{t.label}</button>)}
        </nav>
        <div className="ml-auto flex flex-wrap items-center gap-2 pb-2">
          {p.tab === "tb" ? (
            <label className="flex items-center gap-2 text-xs text-muted">As of <Input type="date" className="h-8 w-40" value={p.asOf} onChange={(e) => go({ asOf: e.target.value })} /></label>
          ) : (
            <>
              <label className="flex items-center gap-2 text-xs text-muted">From <Input type="date" className="h-8 w-40" value={p.from} onChange={(e) => go({ from: e.target.value })} /></label>
              <label className="flex items-center gap-2 text-xs text-muted">To <Input type="date" className="h-8 w-40" value={p.to} onChange={(e) => go({ to: e.target.value })} /></label>
            </>
          )}
        </div>
      </div>

      {p.tab === "tb" && p.tb && <TrialBalance tb={p.tb} onOpen={(id) => go({ tab: "ledger", account: id, party: null })} />}
      {p.tab === "ledger" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Combobox className="w-80" value={p.accountId ?? ""} onChange={(v) => go({ account: v, party: null })} options={ledgers.map((a) => ({ value: a.id, label: `${a.code} ${a.name}`, hint: formatINR(a.balance), keywords: [a.code, a.kind ?? ""] }))} />
            <Combobox className="w-72" value={p.partyId ?? ""} onChange={(v) => go({ party: v, account: null })} options={p.parties.map((x) => ({ value: x.id, label: x.name, hint: x.type === "CUSTOMER" ? "Customer" : "Vendor" }))} />
            {p.partyId && <Button variant="ghost" size="sm" onClick={() => go({ party: null })}>Clear party</Button>}
          </div>
          {p.ledger ? <LedgerTable l={p.ledger} /> : <EmptyState icon={BookOpen} title="Pick a ledger or a party" description="Choose an account, or a customer or vendor to see their account statement." />}
        </div>
      )}
      {p.tab === "daybook" && p.daybook && <DayBook entries={p.daybook} />}
      {p.tab === "pl" && p.pl && <ProfitLoss pl={p.pl} />}
      {p.tab === "journal" && p.daybook && <DayBook entries={p.daybook.filter((e) => e.voucherType === "JOURNAL" || e.voucherType === "CONTRA")} onCancel={p.perms.cancel ? (e) => setCancelId(e) : undefined} empty="No manual journal or contra vouchers in this period." />}

      {p.perms.journal && <JournalDialog key={String(journalOpen)} open={journalOpen} onClose={() => setJournalOpen(false)} accounts={ledgers} parties={p.parties} />}
      <CancelJournal key={cancelId?.id ?? "jc-none"} entry={cancelId} onClose={() => setCancelId(null)} />
    </>
  );
}

function TrialBalance({ tb, onOpen }: { tb: NonNullable<Props["tb"]>; onOpen: (id: string) => void }) {
  const balanced = tb.totals.debit === tb.totals.credit;
  const groups = ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"].map((g) => ({ g, rows: tb.rows.filter((r) => r.group === g) })).filter((x) => x.rows.length);
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <table className="w-full text-sm">
        <thead className="bg-surface-2 text-left text-xs text-muted"><tr><th className="w-20 px-3 py-2 font-medium">Code</th><th className="font-medium">Ledger</th><th className="w-40 px-3 text-right font-medium">Debit</th><th className="w-40 px-3 text-right font-medium">Credit</th></tr></thead>
        {groups.map(({ g, rows }) => (
          <tbody key={g}>
            <tr className="border-t border-border bg-surface-2/50"><td colSpan={4} className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-subtle">{GROUP_LABEL[g]}</td></tr>
            {rows.map((r) => (
              <tr key={r.id} className="cursor-pointer border-t border-border hover:bg-surface-2" onClick={() => onOpen(r.id)}>
                <td className="px-3 py-1.5 font-mono text-xs text-muted">{r.code}</td>
                <td><button type="button" className="cursor-pointer text-left hover:underline" onClick={(e) => { e.stopPropagation(); onOpen(r.id); }}>{r.name}</button></td>
                <td className="px-3 text-right font-mono">{money(r.debit)}</td>
                <td className="px-3 text-right font-mono">{money(r.credit)}</td>
              </tr>
            ))}
          </tbody>
        ))}
        <tfoot><tr className="border-t-2 border-border font-semibold"><td className="px-3 py-2" colSpan={2}>Total {balanced ? <StatusPill status="Matched" /> : <span className="text-danger">· out by {formatINR(new Decimal(tb.totals.debit).sub(tb.totals.credit).abs().toFixed(2))}</span>}</td><td className="px-3 text-right font-mono">{formatIndianNumber(tb.totals.debit, 2)}</td><td className="px-3 text-right font-mono">{formatIndianNumber(tb.totals.credit, 2)}</td></tr></tfoot>
      </table>
    </div>
  );
}

const REF_HREF: Record<string, (id: string) => string> = {
  TI: (id) => `/money/invoices/${id}`, CN: (id) => `/money/credit-notes/${id}`, BILL: (id) => `/buy/bills/${id}`, RCPT: (id) => `/money/receipts?id=${id}`, PAY: (id) => `/money/payments?id=${id}`, VPAY: (id) => `/money/payments?id=${id}`,
};
const refLink = (refType: string | null, refId: string | null, label: string | null) => (refType && refId && REF_HREF[refType] ? <Link href={REF_HREF[refType]!(refId)} className="font-mono text-xs text-info hover:underline">{label}</Link> : <span className="font-mono text-xs text-muted">{label ?? ""}</span>);

function LedgerTable({ l }: { l: NonNullable<Props["ledger"]> }) {
  const dr = l.rows.reduce((s, r) => s.add(r.debit), new Decimal(0)), cr = l.rows.reduce((s, r) => s.add(r.credit), new Decimal(0));
  const bank = l.account.kind === "BANK" || l.account.kind === "CASH";
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <div className="flex items-center gap-3 border-b border-border px-3 py-2 text-sm"><span className="font-mono text-xs text-muted">{l.account.code}</span><span className="font-medium">{l.account.name}</span><span className="ml-auto text-xs text-muted">{formatDate(l.from)} – {formatDate(l.to)}</span></div>
      <table className="w-full text-sm">
        <thead className="bg-surface-2 text-left text-xs text-muted"><tr><th className="px-3 py-2 font-medium">Date</th><th className="font-medium">Voucher</th><th className="font-medium">Source</th><th className="font-medium">Particulars</th><th className="px-3 text-right font-medium">Debit</th><th className="px-3 text-right font-medium">Credit</th><th className="px-3 text-right font-medium">Balance</th></tr></thead>
        <tbody>
          <tr className="border-t border-border text-muted"><td className="px-3 py-1.5" colSpan={6}>Opening balance</td><td className="px-3 text-right font-mono">{formatIndianNumber(l.opening, 2)}</td></tr>
          {l.rows.map((r) => (
            <tr key={r.id} className="border-t border-border">
              <td className="whitespace-nowrap px-3 py-1.5 font-mono text-xs">{formatDate(r.date)}</td>
              <td className="whitespace-nowrap text-xs"><span className="font-mono">{r.docNo}</span> <span className="text-muted">{r.voucherType}</span></td>
              <td className="whitespace-nowrap">{refLink(r.refType, r.refId, r.refNo)}</td>
              <td className="max-w-md truncate text-xs">{r.party ? <b className="font-medium">{r.party} · </b> : null}<span className="text-muted">{r.narration}</span>{r.costCentre && <span className="ml-1 rounded bg-surface-2 px-1 text-[10px] text-subtle">{r.costCentre}</span>}{bank && r.reconciled && <span className="ml-1 text-[10px] text-success">reconciled</span>}</td>
              <td className="px-3 text-right font-mono">{money(r.debit)}</td>
              <td className="px-3 text-right font-mono">{money(r.credit)}</td>
              <td className="px-3 text-right font-mono">{formatIndianNumber(r.balance, 2)}</td>
            </tr>
          ))}
          {l.rows.length === 0 && <tr className="border-t border-border"><td colSpan={7} className="px-3 py-6 text-center text-muted">No entries in this period.</td></tr>}
        </tbody>
        <tfoot><tr className="border-t-2 border-border font-semibold"><td className="px-3 py-2" colSpan={4}>Closing balance</td><td className="px-3 text-right font-mono">{formatIndianNumber(dr.toFixed(2), 2)}</td><td className="px-3 text-right font-mono">{formatIndianNumber(cr.toFixed(2), 2)}</td><td className="px-3 text-right font-mono">{formatIndianNumber(l.closing, 2)}</td></tr></tfoot>
      </table>
    </div>
  );
}

function DayBook({ entries, onCancel, empty = "No vouchers in this period." }: { entries: NonNullable<Props["daybook"]>; onCancel?: (e: { id: string; docNo: string }) => void; empty?: string }) {
  if (!entries.length) return <EmptyState icon={BookOpen} title="Nothing here" description={empty} />;
  return (
    <div className="space-y-2">
      {entries.map((e) => (
        <article key={e.id} className={cn("rounded-lg border border-border bg-surface", e.status === "CANCELLED" && "opacity-60")}>
          <header className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1.5 text-sm">
            <span className="font-mono text-xs">{formatDate(e.date)}</span><span className="font-mono text-xs font-medium">{e.docNo}</span><span className="text-xs text-muted">{e.voucherLabel}</span>
            {refLink(e.refType, e.refId, e.refNo)}
            {e.status === "CANCELLED" && <StatusPill status="Cancelled" />}
            {!e.isAuto && <span className="text-xs text-subtle">manual · {e.createdByName}</span>}
            <span className="ml-auto font-mono text-sm">{formatINR(e.total)}</span>
            {onCancel && !e.isAuto && e.status !== "CANCELLED" && <Button size="icon-sm" variant="ghost" aria-label={`Cancel ${e.docNo}`} onClick={() => onCancel({ id: e.id, docNo: e.docNo })}><Ban /></Button>}
          </header>
          <table className="w-full text-xs">
            <tbody>
              {e.lines.map((l, i) => <tr key={i}><td className="py-1 pl-3">{Number(l.credit) > 0 && <span className="inline-block w-6" />}{l.account}{l.party && <span className="text-muted"> · {l.party}</span>}{l.costCentre && <span className="ml-1 text-subtle">[{l.costCentre}]</span>}</td><td className="w-32 px-3 text-right font-mono">{money(l.debit)}</td><td className="w-32 px-3 text-right font-mono">{money(l.credit)}</td></tr>)}
            </tbody>
          </table>
          {e.narration && <p className="border-t border-border px-3 py-1 text-xs text-muted">{e.narration}</p>}
        </article>
      ))}
    </div>
  );
}

function ProfitLoss({ pl }: { pl: NonNullable<Props["pl"]> }) {
  const centres = pl.byCentre;
  const section = (g: "INCOME" | "EXPENSE") => pl.rows.filter((r) => r.group === g);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 @container sm:grid-cols-2 lg:grid-cols-4">
        {centres.filter((c) => c.centre !== "NONE" || Number(c.expense) || Number(c.income)).map((c) => (
          <div key={c.centre} className="rounded-lg border border-border bg-surface p-3">
            <p className="text-xs text-muted">{c.label}</p>
            <p className={cn("font-mono text-lg font-semibold", Number(c.profit) < 0 && "text-danger")}>{formatINR(c.profit)}</p>
            <p className="text-xs text-muted">Income {formatINR(c.income)} · Expense {formatINR(c.expense)}</p>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-surface-2 text-left text-xs text-muted"><tr><th className="px-3 py-2 font-medium">Ledger</th>{centres.map((c) => <th key={c.centre} className="px-3 text-right font-medium">{c.label}</th>)}<th className="px-3 text-right font-medium">Total</th></tr></thead>
          {(["INCOME", "EXPENSE"] as const).map((g) => (
            <tbody key={g}>
              <tr className="border-t border-border bg-surface-2/50"><td colSpan={centres.length + 2} className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-subtle">{GROUP_LABEL[g]}</td></tr>
              {section(g).map((r) => <tr key={r.id} className="border-t border-border"><td className="px-3 py-1.5"><span className="font-mono text-xs text-muted">{r.code}</span> {r.name}</td>{centres.map((c) => <td key={c.centre} className="px-3 text-right font-mono">{money(r.by[c.centre] ?? "0")}</td>)}<td className="px-3 text-right font-mono font-medium">{formatIndianNumber(r.total, 2)}</td></tr>)}
              {section(g).length === 0 && <tr className="border-t border-border"><td colSpan={centres.length + 2} className="px-3 py-3 text-center text-xs text-muted">None in this period.</td></tr>}
            </tbody>
          ))}
          <tfoot><tr className="border-t-2 border-border font-semibold"><td className="px-3 py-2">Net profit</td>{centres.map((c) => <td key={c.centre} className={cn("px-3 text-right font-mono", Number(c.profit) < 0 && "text-danger")}>{formatIndianNumber(c.profit, 2)}</td>)}<td className={cn("px-3 text-right font-mono", Number(pl.profit) < 0 && "text-danger")}>{formatIndianNumber(pl.profit, 2)}</td></tr></tfoot>
        </table>
      </div>
      <p className="text-xs text-muted">Each invoice and bill is tagged with its business line when posted. Costs without a business line show as Unallocated — tag them with a journal.</p>
    </div>
  );
}

type JLine = { accountId: string; debit: string; credit: string; partyId: string; costCentre: string };
function JournalDialog({ open, onClose, accounts, parties }: { open: boolean; onClose: () => void; accounts: Accounts; parties: Props["parties"] }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [type, setType] = React.useState<"JOURNAL" | "CONTRA">("JOURNAL");
  const [date, setDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [narration, setNarration] = React.useState("");
  const blank = (): JLine => ({ accountId: "", debit: "", credit: "", partyId: "", costCentre: "" });
  const [lines, setLines] = React.useState<JLine[]>([blank(), blank()]);
  const options = accounts.filter((a) => type === "JOURNAL" || a.kind === "BANK" || a.kind === "CASH");
  const dr = lines.reduce((s, l) => s.add(Number(l.debit) || 0), new Decimal(0)), cr = lines.reduce((s, l) => s.add(Number(l.credit) || 0), new Decimal(0));
  const upd = (i: number, patch: Partial<JLine>) => setLines((x) => x.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const partyKind = (accId: string) => accounts.find((a) => a.id === accId)?.kind;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="New voucher" description="Journal for adjustments and business-line tagging; contra for moving money between bank and cash." className="max-w-4xl">
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const r = await createJournalAction({ voucherType: type, date, narration, lines: lines.filter((l) => l.accountId).map((l) => { const k = partyKind(l.accountId); return { accountId: l.accountId, debit: l.debit || "0", credit: l.credit || "0", partyType: l.partyId ? (k === "DEBTORS" ? "CUSTOMER" : "VENDOR") : null, partyId: l.partyId || null, costCentre: l.costCentre || null }; }) });
          setBusy(false);
          if (!r.ok) return void toast.error(r.error);
          toast.success(`${type === "CONTRA" ? "Contra" : "Journal"} ${r.data!.docNo} posted`);
          onClose();
          router.refresh();
        }}>
          <div className="grid grid-cols-[10rem_10rem_1fr] gap-3">
            <Field label="Type" htmlFor="jv-type"><NativeSelect id="jv-type" value={type} onChange={(e) => { setType(e.target.value as "JOURNAL" | "CONTRA"); setLines([blank(), blank()]); }}><option value="JOURNAL">Journal</option><option value="CONTRA">Contra</option></NativeSelect></Field>
            <Field label="Date" htmlFor="jv-date" required><Input id="jv-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
            <Field label="Narration" htmlFor="jv-nar" required><Input id="jv-nar" value={narration} onChange={(e) => setNarration(e.target.value)} placeholder="What and why" /></Field>
          </div>
          <div className="space-y-2">
            <div className="grid grid-cols-[1fr_12rem_8rem_7rem_7rem_2rem] gap-2 text-xs text-muted"><span>Ledger</span><span>Party</span><span>Business line</span><span className="text-right">Debit</span><span className="text-right">Credit</span><span /></div>
            {lines.map((l, i) => {
              const k = partyKind(l.accountId);
              const partyOpts = parties.filter((x) => (k === "DEBTORS" ? x.type === "CUSTOMER" : k === "CREDITORS" ? x.type === "VENDOR" : false));
              return (
                <div key={i} className="grid grid-cols-[1fr_12rem_8rem_7rem_7rem_2rem] items-center gap-2">
                  <Combobox value={l.accountId} onChange={(v) => upd(i, { accountId: v, partyId: "" })} options={options.map((a) => ({ value: a.id, label: `${a.code} ${a.name}`, keywords: [a.code] }))} />
                  <Combobox value={l.partyId} onChange={(v) => upd(i, { partyId: v })} disabled={!partyOpts.length} options={partyOpts.map((x) => ({ value: x.id, label: x.name }))} />
                  <NativeSelect aria-label="Business line" value={l.costCentre} onChange={(e) => upd(i, { costCentre: e.target.value })}>{COST_CENTRE_OPTIONS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</NativeSelect>
                  <Input aria-label={`Debit line ${i + 1}`} inputMode="decimal" className="text-right font-mono" value={l.debit} onChange={(e) => upd(i, { debit: e.target.value, credit: e.target.value ? "" : l.credit })} />
                  <Input aria-label={`Credit line ${i + 1}`} inputMode="decimal" className="text-right font-mono" value={l.credit} onChange={(e) => upd(i, { credit: e.target.value, debit: e.target.value ? "" : l.debit })} />
                  <Button type="button" size="icon-sm" variant="ghost" aria-label="Remove line" disabled={lines.length <= 2} onClick={() => setLines((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button>
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between">
            <Button type="button" size="sm" variant="outline" onClick={() => setLines((x) => [...x, blank()])}><Plus /> Add line</Button>
            <span className={cn("font-mono text-sm", dr.eq(cr) && dr.gt(0) ? "text-success" : "text-danger")}>Dr {formatIndianNumber(dr.toFixed(2), 2)} · Cr {formatIndianNumber(cr.toFixed(2), 2)}{!dr.eq(cr) && ` · difference ${formatIndianNumber(dr.sub(cr).abs().toFixed(2), 2)}`}</span>
          </div>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={busy || !dr.eq(cr) || dr.lte(0) || !narration.trim()}>Post voucher</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CancelJournal({ entry, onClose }: { entry: { id: string; docNo: string } | null; onClose: () => void }) {
  const router = useRouter();
  const [text, setText] = React.useState("");
  return (
    <Dialog open={!!entry} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Cancel ${entry?.docNo ?? ""}`} description="Only manual vouchers can be cancelled here. Vouchers from documents are cancelled with their document.">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const r = await cancelJournalAction(entry!.id, text); if (!r.ok) return void toast.error(r.error); toast.success("Voucher cancelled"); onClose(); router.refresh(); }}>
          <Field label="Reason" htmlFor="jc-r" required><Textarea id="jc-r" rows={2} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Back</Button><Button type="submit" variant="danger" disabled={text.trim().length < 3}>Cancel voucher</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
