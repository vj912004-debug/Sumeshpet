"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, Loader2, ShoppingCart } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/overlay";
import { formatINR, formatIndianNumber } from "@/lib/format";
import { indentFromMrpAction } from "@/server/actions/make";
import type { MrpData } from "@/server/queries/make";
import { cn } from "@/lib/utils";

const QTY = (v: string) => formatIndianNumber(v || "0", Number(v) % 1 ? 3 : 0);

/** Net requirements: demand of open work orders against stock, open POs and open indents. */
export function MrpView({ data }: { data: MrpData }) {
  const router = useRouter();
  const actionable = data.rows.filter((r) => Number(r.suggest) > 0);
  const [sel, setSel] = React.useState<Record<string, { on: boolean; qty: string }>>(() => Object.fromEntries(actionable.map((r) => [r.itemId, { on: true, qty: Number(r.suggest).toString() }])));
  const [busy, setBusy] = React.useState(false);
  const [view, setView] = React.useState<"short" | "all">("short");
  const rows = view === "short" ? actionable : data.rows;
  const picked = actionable.filter((r) => sel[r.itemId]?.on && Number(sel[r.itemId]?.qty) > 0);
  const go = async () => {
    setBusy(true);
    const r = await indentFromMrpAction(picked.map((x) => ({ itemId: x.itemId, qty: sel[x.itemId]!.qty, workOrderId: x.workOrderLinks.length === 1 ? x.workOrderLinks[0]!.id : null })));
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(`Indent ${r.data!.docNo} raised`);
    router.push(`/buy/indents/${r.data!.id}`);
  };
  return (
    <>
      <PageHeader title="MRP / shortages" description={`Material needed by ${data.openWorkOrders} open work order(s), netted against stores and WIP stock, open purchase orders and open indents. Items below reorder level are topped up.`}
        actions={data.canIndent && actionable.length > 0 ? <Button variant="primary" disabled={busy || !picked.length} onClick={() => void go()}>{busy ? <Loader2 className="animate-spin" /> : <ShoppingCart />} Raise indent ({picked.length})</Button> : undefined} />
      <div className="mb-3 flex gap-1" role="radiogroup" aria-label="Show">
        {([["short", `To indent ${actionable.length}`], ["all", `All items ${data.rows.length}`]] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={view === k} onClick={() => setView(k)} className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs", view === k ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted hover:bg-surface-2")}>{l}</button>)}
      </div>
      {rows.length === 0 ? <EmptyState icon={CheckCircle2} title="Nothing short" description="Stock, open purchase orders and indents cover every open work order." /> : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-border text-left text-xs text-muted">
              <tr>{data.canIndent && <th className="w-10 px-3 py-2" />}<th className="px-3 py-2">Item</th><th className="px-3 py-2 text-right">Needed</th><th className="px-3 py-2 text-right">In stock</th><th className="px-3 py-2 text-right">On order</th><th className="px-3 py-2 text-right">Indented</th><th className="px-3 py-2 text-right">Net short</th><th className="w-28 px-3 py-2 text-right">Indent qty</th><th className="px-3 py-2">For</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.itemId} className="border-b border-border last:border-0">
                  {data.canIndent && <td className="px-3 py-2">{Number(r.suggest) > 0 && <Checkbox aria-label={`Indent ${r.name}`} checked={!!sel[r.itemId]?.on} onCheckedChange={(v) => setSel((s) => ({ ...s, [r.itemId]: { ...s[r.itemId]!, on: !!v } }))} />}</td>}
                  <td className="px-3 py-2">{r.name}<span className="block font-mono text-xs text-muted">{r.code}{r.lastPurchaseRate && ` · last ₹${formatINR(r.lastPurchaseRate).replace("₹", "")}`}</span></td>
                  <td className="px-3 py-2 text-right font-mono">{QTY(r.gross)} <span className="text-xs text-muted">{r.uomCode}</span></td>
                  <td className="px-3 py-2 text-right font-mono">{QTY(r.onHand)}</td>
                  <td className="px-3 py-2 text-right font-mono">{QTY(r.onOrder)}</td>
                  <td className="px-3 py-2 text-right font-mono">{QTY(r.indented)}</td>
                  <td className={cn("px-3 py-2 text-right font-mono", Number(r.net) > 0 && "text-danger")}>{QTY(r.net)}{r.reason === "REORDER" && <Badge tone="attention" className="ml-1.5">Reorder</Badge>}</td>
                  <td className="px-3 py-2">{Number(r.suggest) > 0 && data.canIndent ? <Input aria-label={`Indent quantity ${r.name}`} className="h-8 text-right font-mono" value={sel[r.itemId]?.qty ?? ""} onChange={(e) => setSel((s) => ({ ...s, [r.itemId]: { ...s[r.itemId]!, qty: e.target.value } }))} /> : <span className="block text-right font-mono text-xs text-subtle">{QTY(r.suggest)}</span>}</td>
                  <td className="px-3 py-2 text-xs">{r.workOrderLinks.map((w) => w.id ? <Link key={w.docNo} className="mr-1.5 font-mono text-info hover:underline" href={`/make/work-orders/${w.id}`}>{w.docNo}</Link> : <span key={w.docNo} className="mr-1.5 font-mono">{w.docNo}</span>)}{!r.workOrderLinks.length && <span className="text-muted">Reorder level</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
