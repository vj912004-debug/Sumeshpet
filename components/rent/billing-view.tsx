"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, CheckCheck, ChevronLeft, ChevronRight, Loader2, ReceiptText, Zap } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { Checkbox } from "@/components/ui/overlay";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionTitle } from "@/components/records/record-extras";
import { useAction } from "@/components/ui/use-action";
import { addMonths, monthLabel } from "@/lib/dates";
import { formatDate, formatDateTime, formatINR } from "@/lib/format";
import { generateRunAction, postDraftsAction } from "@/server/actions/rent";
import type { BillingData } from "@/server/queries/rent";
import { cn } from "@/lib/utils";

const KIND: Record<string, string> = { RENT: "Rent", MINIMUM: "Min. period", OPERATOR: "Operator", TRANSPORT: "Transport", DAMAGE: "Damage" };

export function BillingView({ data }: { data: BillingData }) {
  const router = useRouter();
  const { run, busy } = useAction();
  const [sel, setSel] = React.useState<string[]>(data.drafts.map((d) => d.id));
  React.useEffect(() => setSel(data.drafts.map((d) => d.id)), [data.drafts]);
  const total = data.preview.reduce((s, p) => s + Number(p.taxable), 0);
  const toBill = data.preview.filter((p) => !p.draftExists);
  const go = (n: number) => router.push(`/rent/billing?period=${addMonths(data.from, n).slice(0, 7)}`);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10">
      <PageHeader title="Rental invoicing" description="Rent is billed monthly in arrears: from dispatch (or the last billed day) to month end or return, part months pro-rata by days. The scheduler drafts last month's invoices at 6:00 on the 1st." />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="icon-sm" variant="outline" onClick={() => go(-1)} aria-label="Previous month"><ChevronLeft /></Button>
          <h2 className="min-w-40 text-center text-base font-semibold">{monthLabel(data.from)}</h2>
          <Button size="icon-sm" variant="outline" onClick={() => go(1)} aria-label="Next month"><ChevronRight /></Button>
          <span className="font-mono text-xs text-muted">{formatDate(data.from)} – {formatDate(data.to)}</span>
          <div className="ml-auto flex items-center gap-3">
            <span className="text-sm text-muted">{toBill.length} contract{toBill.length === 1 ? "" : "s"} · <b className="font-mono text-foreground">{formatINR(toBill.reduce((s, p) => s + Number(p.taxable), 0), 0)}</b> + GST</span>
            {data.perms.generate && <Button variant="primary" disabled={busy || !toBill.length} onClick={() => run(() => generateRunAction(data.from, data.to, toBill.map((p) => p.contractId)), { success: (r) => `${r?.created.length ?? 0} invoice draft${r?.created.length === 1 ? "" : "s"} created${r?.skipped.length ? `, ${r.skipped.length} skipped` : ""}` })}>{busy ? <Loader2 className="animate-spin" /> : <Zap />}Generate drafts</Button>}
          </div>
        </div>
        {data.preview.length === 0 ? (
          <EmptyState icon={CalendarClock} title={`Nothing to bill for ${monthLabel(data.from)}`} description="Every machine on rent is already billed up to the end of this period, or nothing was on rent." />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-xs text-muted"><tr><th className="px-3 py-2 text-left font-medium">Contract</th><th className="px-3 py-2 text-left font-medium">What will be billed</th><th className="px-3 py-2 text-right font-medium">Taxable</th></tr></thead>
              <tbody>
                {data.preview.map((p) => (
                  <tr key={p.contractId} className={cn("border-t border-border align-top", p.draftExists && "opacity-60")}>
                    <td className="w-64 px-3 py-2"><Link href={`/rent/contracts/${p.contractId}`} className="font-mono text-xs text-info hover:underline">{p.docNo}</Link><div className="text-xs">{p.customerName} <span className="text-muted">· {p.siteCity}</span></div>{p.draftExists && <Badge className="mt-1">Draft exists</Badge>}</td>
                    <td className="px-3 py-2">
                      <ul className="space-y-0.5 text-xs">{p.lines.map((l, i) => <li key={i} className="flex gap-2"><Badge tone={l.kind === "DAMAGE" ? "danger" : l.kind === "MINIMUM" ? "attention" : "neutral"} className="shrink-0">{KIND[l.kind]}</Badge><span className="min-w-0 flex-1 truncate text-muted" title={l.description}>{l.note || l.description.split("\n")[0]}</span><span className="font-mono">{formatINR(l.amount, 0)}</span></li>)}</ul>
                    </td>
                    <td className="w-32 px-3 py-2 text-right"><Amount value={p.taxable} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr className="border-t border-border bg-surface-2 font-semibold"><td className="px-3 py-2" colSpan={2}>Total for {monthLabel(data.from)}</td><td className="px-3 py-2 text-right"><Amount value={String(total)} /></td></tr></tfoot>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <SectionTitle action={data.perms.post && data.drafts.length > 0 ? <Button size="sm" variant="primary" disabled={busy || !sel.length} onClick={() => run(() => postDraftsAction(sel), { success: (r) => `${r ?? sel.length} invoice${r === 1 ? "" : "s"} posted` })}><CheckCheck /> Post selected ({sel.length})</Button> : undefined}>Drafts to review and post</SectionTitle>
        {data.drafts.length === 0 ? <p className="text-sm text-muted">No rental invoice drafts waiting.</p> : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
            {data.drafts.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                {data.perms.post && <Checkbox checked={sel.includes(d.id)} onCheckedChange={(c) => setSel((p) => (c ? [...p, d.id] : p.filter((x) => x !== d.id)))} aria-label={`Select ${d.docNo}`} />}
                <Link href={`/money/invoices/${d.id}`} className="font-mono text-xs text-info hover:underline">{d.docNo}</Link>
                <span className="min-w-0 flex-1 truncate">{d.customerName} <span className="text-muted">· {d.ref}</span></span>
                <Amount value={d.total} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <SectionTitle>Invoice runs</SectionTitle>
        {data.runs.length === 0 ? <p className="text-sm text-muted">No runs yet.</p> : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
            {data.runs.map((r) => (
              <li key={r.id} className="px-3 py-2 text-sm">
                <div className="flex flex-wrap items-center gap-2"><ReceiptText className="size-4 text-muted" /><span className="font-mono text-xs">{r.period.split(" – ").map((x) => formatDate(x)).join(" – ")}</span><Badge tone={r.trigger === "SCHEDULED" ? "info" : "neutral"}>{r.trigger === "SCHEDULED" ? "Scheduler" : r.byName ?? "Manual"}</Badge><span className="text-xs text-muted">{formatDateTime(r.at)}</span><span className="ml-auto text-xs">{r.invoices} invoice{r.invoices === 1 ? "" : "s"} · <b className="font-mono">{formatINR(r.total, 0)}</b></span></div>
                {r.skipped.length > 0 && <ul className="mt-1 text-xs text-danger">{r.skipped.map((s) => <li key={s.contractNo}>Skipped {s.contractNo}: {s.reason}</li>)}</ul>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
