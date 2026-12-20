"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, FileCode2 } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/overlay";
import { SectionTitle } from "@/components/records/record-extras";
import { formatDateTime } from "@/lib/format";

const TYPES: { key: string; label: string }[] = [
  { key: "SALES", label: "Sales" }, { key: "CREDIT_NOTE", label: "Credit notes" }, { key: "PURCHASE", label: "Purchases" },
  { key: "RECEIPT", label: "Receipts" }, { key: "PAYMENT", label: "Payments" }, { key: "JOURNAL", label: "Journals" },
  { key: "CONTRA", label: "Contra" }, { key: "PAYROLL", label: "Payroll" }, { key: "OPENING", label: "Opening balances" },
];

export function TallyView({ from, to, counts, history, canExport }: { from: string; to: string; counts: Record<string, number>; history: { id: string; at: string; who: string; label: string }[]; canExport: boolean }) {
  const router = useRouter();
  const [range, setRange] = React.useState({ from, to });
  const [picked, setPicked] = React.useState<string[]>(TYPES.filter((t) => t.key !== "OPENING").map((t) => t.key));
  React.useEffect(() => setRange({ from, to }), [from, to]);
  const total = picked.reduce((s, k) => s + (counts[k] ?? 0), 0);
  const href = `/api/money/tally?from=${from}&to=${to}&types=${picked.join(",")}`;
  const stale = range.from !== from || range.to !== to;
  return (
    <>
      <PageHeader title="Tally export" description="Download posted vouchers and the ledgers they use as Tally XML. In Tally: Gateway of Tally → Import → Data, and choose the file." />
      <div className="grid max-w-4xl gap-6">
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); router.push(`/money/tally?from=${range.from}&to=${range.to}`); }}>
          <Field label="From"><Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} required /></Field>
          <Field label="To"><Input type="date" value={range.to} min={range.from} onChange={(e) => setRange({ ...range, to: e.target.value })} required /></Field>
          <Button type="submit" variant={stale ? "primary" : "outline"}>Count vouchers</Button>
        </form>
        <fieldset className="rounded-lg border border-border p-4">
          <legend className="px-1 text-sm font-medium">Voucher types</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {TYPES.map((t) => (
              <label key={t.key} className="flex items-center gap-2 text-sm">
                <Checkbox checked={picked.includes(t.key)} onCheckedChange={(v) => setPicked((p) => (v === true ? [...p, t.key] : p.filter((x) => x !== t.key)))} />
                <span className="flex-1">{t.label}</span>
                <span className="font-mono text-xs text-muted">{counts[t.key] ?? 0}</span>
              </label>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">Export opening balances once, when you first set up the company in Tally. Ledgers are created under the matching Tally groups; existing ledgers with the same name are reused.</p>
        </fieldset>
        {total === 0 ? (
          <EmptyState icon={FileCode2} title="Nothing to export" description={stale ? "Press Count vouchers to refresh for the new dates." : "No posted vouchers of the chosen types in this period."} />
        ) : canExport ? (
          <div className="flex items-center gap-3">
            <Button variant="primary" asChild disabled={stale}><a href={href} aria-disabled={stale} onClick={(e) => { if (stale) e.preventDefault(); }}><Download /> Download {total} voucher{total === 1 ? "" : "s"}</a></Button>
            {stale && <span className="text-sm text-muted">Dates changed: count again before downloading.</span>}
          </div>
        ) : (
          <p className="text-sm text-muted">{total} vouchers. Your role can view but not export; ask an accounts admin.</p>
        )}
        <section>
          <SectionTitle>Recent exports</SectionTitle>
          {history.length === 0 ? <p className="text-sm text-muted">No exports yet.</p> : (
            <ul className="divide-y divide-border text-sm">
              {history.map((h) => <li key={h.id} className="flex justify-between gap-3 py-2"><span>{h.label}</span><span className="font-mono text-xs text-muted">{h.who} · {formatDateTime(h.at)}</span></li>)}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
