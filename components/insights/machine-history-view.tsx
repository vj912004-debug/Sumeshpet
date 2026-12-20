"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Cog, Search } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { DL } from "@/components/records/record-extras";
import { formatDate } from "@/lib/format";
import { todayIst } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { machineHistory } from "@/server/queries/insights";

type Data = Awaited<ReturnType<typeof machineHistory>>;
const TONE: Record<string, string> = { success: "bg-success", danger: "bg-danger", info: "bg-info", neutral: "bg-border-strong" };

export function MachineHistoryView({ serial, data }: { serial: string; data: Data }) {
  const router = useRouter();
  const [q, setQ] = React.useState(serial);
  const search = (s: string) => router.push(`/insights/machines?serial=${encodeURIComponent(s.trim())}`);
  const s = data?.summary;
  const warranty = s?.warrantyUntil ? (s.warrantyUntil >= todayIst() ? `Until ${formatDate(s.warrantyUntil)}` : `Ended ${formatDate(s.warrantyUntil)}`) : "—";
  return (
    <>
      <PageHeader title="Machine history" description="Everything about one machine by serial number: order, factory test, installation, AMC, service calls, oil tests and rentals." />
      <form className="mb-4 flex max-w-lg gap-2" role="search" onSubmit={(e) => { e.preventDefault(); if (q.trim().length >= 2) search(q); }}>
        <Input aria-label="Serial number" placeholder="Serial number, e.g. SPF-26035-1" value={q} onChange={(e) => setQ(e.target.value)} autoFocus className="font-mono" />
        <Button type="submit" variant="primary" disabled={q.trim().length < 2}><Search /> Find</Button>
      </form>
      {!data ? (
        <EmptyState icon={Cog} title="Type a serial number" description="Works for machines we built, rental fleet units and customer transformers. Part of a serial is enough." />
      ) : data.matches.length === 0 ? (
        <EmptyState icon={Search} title={`Nothing found for “${data.query}”`} description="Check the serial number; it must match a test certificate, fleet machine or customer equipment." />
      ) : !s ? (
        <div className="max-w-lg">
          <p className="mb-2 text-sm text-muted">{data.matches.length} serial numbers match. Pick one:</p>
          <ul className="divide-y divide-border rounded-lg border border-border">{data.matches.map((m) => <li key={m}><button type="button" className="w-full cursor-pointer px-3 py-2 text-left font-mono text-sm hover:bg-surface-2" onClick={() => { setQ(m); search(m); }}>{m}</button></li>)}</ul>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <aside className="h-fit rounded-lg border border-border bg-surface p-4">
            <p className="font-mono text-lg font-semibold">{s.serialNo}</p>
            <p className="mb-3 text-sm text-muted">{s.model}</p>
            <DL cols={2} items={[
              ["Owner", s.owner ? <Link key="o" className="hover:underline" href={`/sell/customers?id=${s.owner.id}`}>{s.owner.name}</Link> : s.fleet ? "Our rental fleet" : "—"],
              ["Warranty", warranty],
              ["Fleet status", s.fleet ? <Link key="f" className="hover:underline" href={`/rent/fleet?id=${s.fleet.id}`}>{s.fleet.status.replace("_", " ").toLowerCase()}</Link> : "—"],
              ["Oil condition", s.oilVerdict ? <Badge key="v" tone={s.oilVerdict === "FAIL" ? "danger" : s.oilVerdict === "WARN" ? "attention" : "success"}>{s.oilVerdict}</Badge> : "—"],
              ["Service calls", String(s.calls)], ["Oil readings", String(s.readings)],
            ]} />
          </aside>
          <section aria-label="Timeline">
            {data.events.length === 0 ? <p className="text-sm text-muted">No events recorded for this machine yet.</p> : (
              <ol className="relative space-y-3 border-l border-border pl-5">
                {data.events.map((e, i) => (
                  <li key={i} className="relative">
                    <span className={cn("absolute -left-[25px] top-1.5 size-2.5 rounded-full ring-2 ring-background", TONE[e.tone ?? "neutral"])} aria-hidden />
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-mono text-xs text-muted">{formatDate(e.date)}</span>
                      <Badge>{e.kind}</Badge>
                      {e.href ? <Link className="text-sm font-medium hover:underline" href={e.href}>{e.title}</Link> : <span className="text-sm font-medium">{e.title}</span>}
                    </div>
                    {e.detail && <p className="text-xs text-muted">{e.detail}</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}
    </>
  );
}
