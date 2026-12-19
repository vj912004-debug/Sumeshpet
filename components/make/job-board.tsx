"use client";
import * as React from "react";
import Link from "next/link";
import { Hammer, Truck } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { NativeSelect } from "@/components/ui/input";
import { JobCardDialog, type JobCardLike } from "./make-dialogs";
import { PRODUCTION_STAGES } from "@/lib/make";
import { formatDate } from "@/lib/format";
import type { JobBoardData } from "@/server/queries/make";
import { cn } from "@/lib/utils";

type Card = JobBoardData["cards"][number];

/** Shop-floor board: one column per stage, cards for every open work order. */
export function JobBoard({ data }: { data: JobBoardData }) {
  const [card, setCard] = React.useState<JobCardLike | null>(null);
  const [show, setShow] = React.useState<"open" | "all">("open");
  const today = new Date().toISOString().slice(0, 10);
  const cards = data.cards.filter((c) => show === "all" || c.status !== "DONE" && c.status !== "SKIPPED");
  const out = data.cards.filter((c) => c.outsourced && c.sentOn && !c.receivedOn);
  return (
    <>
      <PageHeader title="Job cards" description="Every stage of every open work order. Click a card to start it, log hours, send it out for job work or mark it done." />
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <NativeSelect aria-label="Show" className="h-8 w-44" value={show} onChange={(e) => setShow(e.target.value as "open")}><option value="open">Open stages</option><option value="all">All stages</option></NativeSelect>
        {out.length > 0 && <span className="flex items-center gap-1.5 text-muted"><Truck className="size-4" /> {out.length} out for job work: {out.map((c) => `${c.woNo} at ${c.vendorName}`).join(", ")}</span>}
      </div>
      {data.cards.length === 0 ? <EmptyState icon={Hammer} title="No open work orders" description="Release a work order to put its stages on the board." /> : (
        <div className="grid auto-cols-[minmax(230px,1fr)] grid-flow-col gap-3 overflow-x-auto pb-2">
          {PRODUCTION_STAGES.map((s) => {
            const col = cards.filter((c) => c.stage === s.stage);
            return (
              <section key={s.stage} aria-label={s.label} className="flex min-h-64 flex-col rounded-lg border border-border bg-surface-2/50">
                <h2 className="flex items-center justify-between border-b border-border px-3 py-2 text-xs font-semibold">{s.label.split(" (")[0]}<span className="font-mono text-subtle">{col.length}</span></h2>
                <div className="flex-1 space-y-2 p-2">
                  {col.map((c) => <CardTile key={c.id} c={c} late={!!c.dueDate && c.dueDate < today} onClick={data.canEdit ? () => setCard(c) : undefined} />)}
                  {col.length === 0 && <p className="px-1 py-4 text-center text-xs text-subtle">Nothing here</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}
      <JobCardDialog key={card?.id ?? "none"} card={card} vendors={data.vendors} onClose={() => setCard(null)} />
    </>
  );
}

function CardTile({ c, late, onClick }: { c: Card; late: boolean; onClick?: () => void }) {
  return (
    <div className={cn("rounded-md border bg-surface p-2.5 text-sm shadow-xs", c.status === "IN_PROGRESS" ? "border-accent" : "border-border", c.status === "DONE" && "opacity-60")}>
      <button type="button" onClick={onClick} disabled={!onClick} className="block w-full cursor-pointer text-left disabled:cursor-default" aria-label={`${c.woNo} ${c.stageLabel}`}>
        <p className="flex items-center gap-1.5"><span className="font-mono text-xs">{c.woNo}</span>{c.priority === "HIGH" && <Badge tone="attention">High</Badge>}{c.outsourced && <Badge tone="info">Job work</Badge>}</p>
        <p className="mt-0.5 line-clamp-2 font-medium">{c.woItem}</p>
        <p className="text-xs text-muted">{c.customer || "Stock build"}</p>
        <p className="mt-1.5 flex items-center justify-between text-xs">
          <span className={cn("font-mono", late && "text-danger")}>{c.dueDate ? `due ${formatDate(c.dueDate)}` : ""}</span>
          <span className="font-mono text-muted">{Number(c.actualHours) > 0 ? `${Number(c.actualHours)}/` : ""}{Number(c.plannedHours)} h</span>
        </p>
        {c.status === "IN_PROGRESS" && <p className="mt-1 text-xs text-accent-text">In progress{c.operatorName && ` · ${c.operatorName}`}{c.vendorName && ` · ${c.vendorName}`}</p>}
      </button>
      <Link href={`/make/work-orders/${c.woId}`} className="mt-1 inline-block text-xs text-info hover:underline">Open work order</Link>
    </div>
  );
}
