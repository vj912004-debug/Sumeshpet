"use client";
import * as React from "react";
import { useRouter, usePathname } from "next/navigation";
import { toast } from "sonner";
import { Check, CheckCheck, EyeOff, FileSpreadsheet, Landmark, Link2, Loader2, RefreshCw, Undo2, Upload, Wallet } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { NativeSelect } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { SectionTitle } from "@/components/records/record-extras";
import { formatDate, formatINR, formatIndianNumber } from "@/lib/format";
import { bankLineAction, confirmAllSuggestedAction, importStatementFileAction, receiptFromLineAction, rematchAction } from "@/server/actions/money";
import type { bankReco } from "@/server/queries/money";
import { cn } from "@/lib/utils";

type Reco = Awaited<ReturnType<typeof bankReco>>;
type Line = Reco["statements"][number]["lines"][number];
type Props = {
  banks: { id: string; name: string }[]; accountId: string | null; statementId: string | null; reco: Reco | null;
  customers: { id: string; name: string }[]; perms: { import: boolean; edit: boolean; receipt: boolean };
};
const STATUS: Record<string, string> = { MATCHED: "Matched", SUGGESTED: "Suggested", UNMATCHED: "Unmatched", IGNORED: "Ignored" };

export function BankView({ banks, accountId, statementId, reco, customers, perms }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<"open" | "all">("open");
  const [pick, setPick] = React.useState<Line | null>(null);
  const [rcpt, setRcpt] = React.useState<Line | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const st = reco?.statements.find((s) => s.id === statementId) ?? reco?.statements[0] ?? null;
  const lines = st ? st.lines.filter((l) => filter === "all" || l.status === "SUGGESTED" || l.status === "UNMATCHED") : [];
  const diff = reco?.statementBalance != null ? Number(reco.statementBalance) - Number(reco.bookBalance) : null;

  const act = async (key: string, fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) => {
    setBusy(key);
    const r = await fn();
    setBusy(null);
    if (!r.ok) { toast.error(r.error); return false; }
    toast.success(msg);
    router.refresh();
    return true;
  };
  const upload = async (file: File) => {
    if (!accountId) return;
    const fd = new FormData();
    fd.set("accountId", accountId);
    fd.set("file", file);
    setBusy("upload");
    const r = await importStatementFileAction(fd);
    setBusy(null);
    if (!r.ok) return void toast.error(r.error);
    toast.success(`${r.data!.lines} lines imported · ${r.data!.suggested} matched automatically${r.data!.duplicates ? ` · ${r.data!.duplicates} already imported` : ""}`);
    router.replace(`${pathname}?account=${accountId}&statement=${r.data!.id}`);
    router.refresh();
  };

  if (!banks.length) return <><PageHeader title="Bank reconciliation" /><EmptyState icon={Landmark} title="No bank ledger" description="Add a bank account under Settings → Company, then come back." /></>;
  return (
    <>
      <PageHeader title="Bank reconciliation" description="Upload the bank statement (.xlsx or .csv from net banking). Lines are matched to receipts and payments by amount, date and reference; confirm the suggestions and deal with the rest." />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Bank account" htmlFor="bk-acc" className="w-72"><NativeSelect id="bk-acc" value={accountId ?? ""} onChange={(e) => router.push(`${pathname}?account=${e.target.value}`)}>{banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</NativeSelect></Field>
        {reco && <>
          <Stat label="Balance as per books" value={formatINR(reco.bookBalance)} />
          <Stat label="Balance as per bank" value={reco.statementBalance != null ? formatINR(reco.statementBalance) : "—"} />
          <Stat label="Difference" value={diff == null ? "—" : formatINR(diff.toFixed(2))} tone={diff == null ? undefined : Math.abs(diff) < 0.5 ? "success" : "warning"} />
        </>}
        {perms.import && (
          <div className="ml-auto">
            <input ref={fileRef} type="file" accept=".xlsx,.csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />
            <Button variant="primary" disabled={busy === "upload" || !accountId} onClick={() => fileRef.current?.click()}>{busy === "upload" ? <Loader2 className="animate-spin" /> : <Upload />} Upload statement</Button>
          </div>
        )}
      </div>

      {!reco || !reco.statements.length ? (
        <EmptyState icon={FileSpreadsheet} title="No statement uploaded" description="Download the statement for the month from net banking as Excel or CSV. The file needs Date, Narration and Withdrawal/Deposit (or Amount) columns." actions={perms.import ? <Button variant="outline" onClick={() => fileRef.current?.click()}><Upload /> Upload statement</Button> : undefined} />
      ) : (
        <div className="grid gap-4 @container xl:grid-cols-[1fr_22rem]">
          <section className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <NativeSelect aria-label="Statement" className="h-8 w-auto" value={st?.id ?? ""} onChange={(e) => router.push(`${pathname}?account=${accountId}&statement=${e.target.value}`)}>
                {reco.statements.map((s) => <option key={s.id} value={s.id}>{s.fileName} · {formatDate(s.from)} – {formatDate(s.to)}</option>)}
              </NativeSelect>
              {st && <span className="text-xs text-muted">{st.counts.matched} matched · {st.counts.suggested} suggested · {st.counts.unmatched} unmatched of {st.counts.total}</span>}
              <div className="ml-auto flex gap-1" role="radiogroup" aria-label="Line filter">
                {(["open", "all"] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={filter === k} onClick={() => setFilter(k)} className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs", filter === k ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted hover:bg-surface-2")}>{k === "open" ? "To review" : "All lines"}</button>)}
              </div>
              {perms.edit && st && <>
                <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void act("rematch", () => rematchAction(st.id), "Matching re-run")}><RefreshCw /> Re-match</Button>
                {st.counts.suggested > 0 && <Button size="sm" variant="primary" disabled={!!busy} onClick={() => void act("all", () => confirmAllSuggestedAction(st.id), `${st.counts.suggested} suggestions confirmed`)}><CheckCheck /> Confirm all {st.counts.suggested}</Button>}
              </>}
            </div>
            <div className="overflow-x-auto rounded-lg border border-border bg-surface">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-left text-xs text-muted"><tr><th className="px-3 py-2 font-medium">Date</th><th className="font-medium">Narration</th><th className="px-2 text-right font-medium">Withdrawal</th><th className="px-2 text-right font-medium">Deposit</th><th className="font-medium">Matched to</th><th className="px-3 font-medium" /></tr></thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.id} className="border-t border-border align-top">
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{formatDate(l.date)}</td>
                      <td className="max-w-xs py-2"><p className="truncate text-xs" title={l.description}>{l.description}</p>{l.reference && <p className="font-mono text-[11px] text-subtle">{l.reference}</p>}</td>
                      <td className="px-2 py-2 text-right font-mono text-xs">{Number(l.debit) ? formatIndianNumber(l.debit, 2) : ""}</td>
                      <td className="px-2 py-2 text-right font-mono text-xs text-success">{Number(l.credit) ? formatIndianNumber(l.credit, 2) : ""}</td>
                      <td className="w-56 max-w-56 py-2 text-xs">
                        <StatusPill status={STATUS[l.status] ?? l.status} />
                        {l.book && <p className="mt-0.5 truncate" title={l.book.narration ?? ""}><span className="font-mono">{l.book.refNo ?? l.book.docNo}</span>{l.status === "SUGGESTED" && l.score != null && <span className="text-subtle"> · {l.score}% match</span>}</p>}
                        {l.book?.party && <p className="truncate text-muted">{l.book.party}</p>}
                        {l.matchedByName && l.status === "MATCHED" && <p className="text-subtle">by {l.matchedByName}</p>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-right">
                        {perms.edit && l.status === "SUGGESTED" && <Button size="icon-sm" variant="ghost" aria-label="Confirm match" title="Confirm" onClick={() => void act(l.id, () => bankLineAction(l.id, "confirm", l.book?.id ?? null), "Matched")}><Check /></Button>}
                        {perms.edit && (l.status === "UNMATCHED" || l.status === "SUGGESTED") && <Button size="icon-sm" variant="ghost" aria-label="Match to a book entry" title="Match to…" onClick={() => setPick(l)}><Link2 /></Button>}
                        {perms.receipt && l.status === "UNMATCHED" && Number(l.credit) > 0 && <Button size="icon-sm" variant="ghost" aria-label="Create receipt" title="Create receipt" onClick={() => setRcpt(l)}><Wallet /></Button>}
                        {perms.edit && (l.status === "UNMATCHED" || l.status === "SUGGESTED") && <Button size="icon-sm" variant="ghost" aria-label="Ignore line" title="Ignore (bank charges booked separately, reversal…)" onClick={() => void act(l.id, () => bankLineAction(l.id, "ignore"), "Ignored")}><EyeOff /></Button>}
                        {perms.edit && (l.status === "MATCHED" || l.status === "IGNORED") && <Button size="icon-sm" variant="ghost" aria-label="Undo" title="Undo" onClick={() => void act(l.id, () => bankLineAction(l.id, "unmatch"), "Back to unmatched")}><Undo2 /></Button>}
                      </td>
                    </tr>
                  ))}
                  {lines.length === 0 && <tr><td colSpan={6} className="px-3 py-8 text-center text-sm text-muted">Every line in this statement is reconciled.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
          <aside>
            <SectionTitle>In books, not in bank ({reco.unreconciled.length})</SectionTitle>
            <ul className="max-h-[32rem] divide-y divide-border overflow-auto rounded-lg border border-border bg-surface">
              {reco.unreconciled.map((b) => (
                <li key={b.id} className="px-3 py-2 text-xs">
                  <div className="flex gap-2"><span className="font-mono">{formatDate(b.date)}</span><span className="font-mono font-medium">{b.refNo ?? b.docNo}</span><span className={cn("ml-auto font-mono", b.direction === "IN" ? "text-success" : "")}>{b.direction === "IN" ? "+" : "−"}{formatIndianNumber(b.amount, 2)}</span></div>
                  <p className="truncate text-muted">{b.party ?? b.narration}</p>
                </li>
              ))}
              {reco.unreconciled.length === 0 && <li className="px-3 py-6 text-center text-xs text-muted">Nothing outstanding.</li>}
            </ul>
            <p className="mt-2 text-xs text-muted">Cheques issued but not presented and deposits in transit stay here until they appear on a statement.</p>
          </aside>
        </div>
      )}

      <PickDialog line={pick} entries={reco?.unreconciled ?? []} onClose={() => setPick(null)} onPick={(id) => act("pick", () => bankLineAction(pick!.id, "confirm", id), "Matched")} />
      <ReceiptDialog key={rcpt?.id ?? "rc-none"} line={rcpt} customers={customers} onClose={() => setRcpt(null)} onCreate={(cid) => act("rcpt", async () => { const r = await receiptFromLineAction(rcpt!.id, cid); if (r.ok) toast.info(`Receipt ${r.data!.docNo} created and matched`); return r; }, "Done")} />
    </>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "success" | "warning" }) {
  return <div className="rounded-lg border border-border bg-surface px-3 py-1.5"><p className="text-xs text-muted">{label}</p><p className={cn("font-mono font-semibold", tone === "success" && "text-success", tone === "warning" && "text-accent-text")}>{value}</p></div>;
}

function PickDialog({ line, entries, onClose, onPick }: { line: Line | null; entries: Reco["unreconciled"]; onClose: () => void; onPick: (journalLineId: string) => Promise<boolean> }) {
  const dirIn = line ? Number(line.credit) > 0 : true;
  const amt = line ? Number(dirIn ? line.credit : line.debit) : 0;
  const list = entries.filter((e) => (e.direction === "IN") === dirIn).sort((a, b) => Math.abs(Number(a.amount) - amt) - Math.abs(Number(b.amount) - amt));
  return (
    <Dialog open={!!line} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Match to a book entry" description={line ? `${formatDate(line.date)} · ${dirIn ? "deposit" : "withdrawal"} of ${formatINR(amt.toFixed(2))} · ${line.description}` : ""} className="max-w-2xl">
        <ul className="max-h-96 divide-y divide-border overflow-auto rounded-lg border border-border">
          {list.map((e) => (
            <li key={e.id}><button type="button" className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left text-sm hover:bg-surface-2" onClick={async () => { if (await onPick(e.id)) onClose(); }}>
              <span className="font-mono text-xs">{formatDate(e.date)}</span><span className="font-mono text-xs font-medium">{e.refNo ?? e.docNo}</span><span className="truncate text-xs text-muted">{e.party ?? e.narration}</span>
              <span className={cn("ml-auto font-mono", Math.abs(Number(e.amount) - amt) < 0.01 && "font-semibold text-success")}>{formatIndianNumber(e.amount, 2)}</span>
            </button></li>
          ))}
          {list.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">No open {dirIn ? "receipts" : "payments"} in the books. Record it first, or ignore the line.</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

function ReceiptDialog({ line, customers, onClose, onCreate }: { line: Line | null; customers: { id: string; name: string }[]; onClose: () => void; onCreate: (customerId: string | null) => Promise<boolean> }) {
  const guess = line ? customers.find((c) => line.description.toLowerCase().includes(c.name.toLowerCase().split(" ").slice(0, 2).join(" "))) : undefined;
  const [cid, setCid] = React.useState(guess?.id ?? "");
  return (
    <Dialog open={!!line} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Create receipt from bank line" description={line ? `${formatINR(line.credit)} on ${formatDate(line.date)} — allocated to the customer's oldest invoices and matched to this line.` : ""}>
        <div className="space-y-3">
          <p className="rounded-md bg-surface-2 px-3 py-2 text-xs">{line?.description}</p>
          <Field label="Customer" required hint={guess ? "Guessed from the narration — check it" : "Leave empty to let the system guess from the narration"}>
            <Combobox value={cid} onChange={setCid} options={customers.map((c) => ({ value: c.id, label: c.name }))} />
          </Field>
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={async () => { if (await onCreate(cid || null)) onClose(); }}>Create receipt</Button></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
