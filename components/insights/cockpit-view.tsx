"use client";
import * as React from "react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, BarChart3, Table2 } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { StatTile } from "@/components/ui/stat-tile";
import { Badge } from "@/components/ui/badge";
import { formatINR, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Cockpit } from "@/server/queries/insights";

/** ₹ in lakh / crore for axes and tiles (full value stays in tooltips and tables). */
export function inrShort(n: number): string {
  const a = Math.abs(n), s = n < 0 ? "−" : "";
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(a >= 1e8 ? 0 : 1)} Cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(a >= 1e6 ? 0 : 1)} L`;
  if (a >= 1e3) return `${s}₹${Math.round(a / 1e3)}k`;
  return `${s}₹${Math.round(a)}`;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const mLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const LINES = [
  { key: "MACHINE", label: "Machines", color: "var(--series-1)" },
  { key: "SERVICE", label: "Service", color: "var(--series-2)" },
  { key: "RENTAL", label: "Rental", color: "var(--series-3)" },
  { key: "SPARES", label: "Spares & other", color: "var(--series-4)" },
] as const;

const AXIS = { fontSize: 11, fill: "var(--muted)" };

function Panel({ title, sub, children, toggle, className }: { title: string; sub?: string; children: React.ReactNode; toggle?: { table: boolean; set: (t: boolean) => void }; className?: string }) {
  return (
    <section className={cn("rounded-lg border border-border bg-surface p-4", className)} aria-label={title}>
      <div className="mb-3 flex items-start gap-2">
        <div className="min-w-0 flex-1"><h2 className="text-sm font-semibold">{title}</h2>{sub && <p className="text-xs text-muted">{sub}</p>}</div>
        {toggle && (
          <div className="flex rounded-md border border-border p-0.5" role="radiogroup" aria-label={`${title}: view`}>
            {([false, true] as const).map((t) => (
              <button key={String(t)} type="button" role="radio" aria-checked={toggle.table === t} aria-label={t ? "Table" : "Chart"} title={t ? "Table" : "Chart"} onClick={() => toggle.set(t)}
                className={cn("cursor-pointer rounded px-1.5 py-0.5 text-muted", toggle.table === t && "bg-selected text-foreground")}>{t ? <Table2 className="size-3.5" /> : <BarChart3 className="size-3.5" />}</button>
            ))}
          </div>
        )}
      </div>
      {children}
    </section>
  );
}

function TipBox({ title, rows, footer }: { title: string; rows: { label: string; value: string; color?: string }[]; footer?: string }) {
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium">{title}</p>
      {rows.map((r) => <p key={r.label} className="flex items-center gap-2"><span className="size-2 rounded-sm" style={{ background: r.color }} aria-hidden />{r.label}<span className="ml-auto pl-4 font-mono">{r.value}</span></p>)}
      {footer && <p className="mt-1 border-t border-border pt-1 font-mono font-medium">{footer}</p>}
    </div>
  );
}

type TipPayload = { value?: number | string; dataKey?: string | number; color?: string };
function SalesTip({ active, payload, label }: { active?: boolean; payload?: TipPayload[]; label?: string | number }) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((s, p) => s + Number(p.value ?? 0), 0);
  return <TipBox title={mLabel(String(label))} rows={[...payload].reverse().map((p) => ({ label: LINES.find((l) => l.key === p.dataKey)?.label ?? String(p.dataKey), value: formatINR(Number(p.value), 0), color: String(p.color) }))} footer={`Total ${formatINR(total, 0)}`} />;
}

export function CockpitView({ data }: { data: Cockpit }) {
  const k = data.kpis;
  const [salesTable, setSalesTable] = React.useState(false);
  const [cashTable, setCashTable] = React.useState(false);
  const trend = data.salesTrend.map((m) => m.MACHINE + m.SERVICE + m.RENTAL + m.SPARES);
  const activeLines = LINES.filter((l) => data.salesTrend.some((m) => m[l.key] !== 0));
  const fc = data.forecast;
  return (
    <>
      <PageHeader title="Owner cockpit" description={`The whole business on one page, as of ${formatDate(data.asOf)}. Sales are before GST, net of credit notes.`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <StatTile label="Sales this month" value={inrShort(k.salesMtd)} delta={k.salesChangePct ?? undefined} deltaLabel={k.salesChangePct == null ? "nothing in the same days last month" : "vs same days last month"} trend={trend} />
        <StatTile label="Order book" value={inrShort(k.orderBook)} deltaLabel={`${k.openOrders} open order${k.openOrders === 1 ? "" : "s"}${k.lateOrders ? ` · ${k.lateOrders} late` : ""}`} tone={k.lateOrders ? "attention" : "neutral"} />
        <StatTile label="Receivables" value={inrShort(k.receivables)} deltaLabel={`${inrShort(k.overdue)} overdue`} tone={k.overdue > 0 ? "danger" : "neutral"} />
        <StatTile label="Cash & bank" value={inrShort(k.cash)} deltaLabel={`${inrShort(k.payablesDue14)} payable in 14 days`} tone={fc.goesNegative ? "danger" : "neutral"} />
        <StatTile label="Fleet on hire" value={k.utilisationPct == null ? "—" : `${k.utilisationPct}%`} deltaLabel={`${k.onRent} of ${k.fleetTotal} machines`} />
        <StatTile label="Service SLA (90 days)" value={k.slaResolutionPct == null ? "—" : `${k.slaResolutionPct}%`} deltaLabel={`${k.openCalls} open call${k.openCalls === 1 ? "" : "s"} · resolved on time`} tone={k.slaResolutionPct != null && k.slaResolutionPct < 80 ? "attention" : "neutral"} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[3fr_2fr]">
        <Panel title="Sales by business line" sub="Last 12 months, before GST" toggle={{ table: salesTable, set: setSalesTable }}>
          {salesTable ? (
            <div className="max-h-72 overflow-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-surface text-muted"><tr className="border-b border-border"><th scope="col" className="py-1 text-left font-medium">Month</th>{activeLines.map((l) => <th key={l.key} scope="col" className="py-1 text-right font-medium">{l.label}</th>)}<th scope="col" className="py-1 text-right font-medium">Total</th></tr></thead>
                <tbody>{data.salesTrend.map((m, i) => <tr key={m.month} className="border-b border-border"><th scope="row" className="py-1 text-left font-normal">{mLabel(m.month)}</th>{activeLines.map((l) => <td key={l.key} className="py-1 text-right font-mono">{formatINR(m[l.key], 0)}</td>)}<td className="py-1 text-right font-mono font-medium">{formatINR(trend[i]!, 0)}</td></tr>)}</tbody>
              </table>
            </div>
          ) : (
            <>
              <div className="h-64" role="img" aria-label={`Stacked monthly sales by business line. Latest month ${formatINR(trend.at(-1) ?? 0, 0)}.`}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.salesTrend} margin={{ top: 4, right: 4, bottom: 0, left: 4 }} barCategoryGap="28%">
                    <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
                    <XAxis dataKey="month" tickFormatter={mLabel} tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--border)" }} interval="preserveStartEnd" />
                    <YAxis tickFormatter={inrShort} tick={AXIS} tickLine={false} axisLine={false} width={56} />
                    <Tooltip content={<SalesTip />} cursor={{ fill: "var(--surface-2)" }} />
                    {activeLines.map((l, i) => <Bar key={l.key} dataKey={l.key} stackId="s" fill={l.color} stroke="var(--surface)" strokeWidth={2} radius={i === activeLines.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />)}
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="Legend">
                {activeLines.map((l) => <li key={l.key} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: l.color }} aria-hidden />{l.label}</li>)}
              </ul>
            </>
          )}
        </Panel>

        <Panel title="Cash-flow forecast" sub={`8 weeks from ${inrShort(fc.opening)} today: receivables by due date (half of overdue in week 1), payables, salaries`} toggle={{ table: cashTable, set: setCashTable }}>
          {fc.goesNegative && <p className="mb-2 flex items-center gap-1.5 rounded-md bg-danger-soft px-2 py-1 text-xs text-danger"><AlertTriangle className="size-3.5" aria-hidden /> Cash goes below zero — lowest in week {fc.lowest.week} ({formatINR(Number(fc.lowest.closing), 0)})</p>}
          {cashTable ? (
            <table className="w-full text-xs">
              <thead className="text-muted"><tr className="border-b border-border"><th scope="col" className="py-1 text-left font-medium">Week</th><th scope="col" className="py-1 text-right font-medium">In</th><th scope="col" className="py-1 text-right font-medium">Out</th><th scope="col" className="py-1 text-right font-medium">Closing</th></tr></thead>
              <tbody>{fc.weeks.map((w) => <tr key={w.week} className="border-b border-border"><th scope="row" className="py-1 text-left font-normal">{formatDate(w.from)}</th><td className="py-1 text-right font-mono text-success">{formatINR(w.inflow, 0)}</td><td className="py-1 text-right font-mono text-danger">{formatINR(w.outflow, 0)}</td><td className={cn("py-1 text-right font-mono font-medium", w.closing < 0 && "text-danger")}>{formatINR(w.closing, 0)}</td></tr>)}</tbody>
            </table>
          ) : (
            <div className="h-64" role="img" aria-label={`Projected closing cash by week; lowest ${formatINR(Number(fc.lowest.closing), 0)} in week ${fc.lowest.week}.`}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={fc.weeks} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
                  <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
                  <XAxis dataKey="from" tickFormatter={(d: string) => formatDate(d).slice(0, 6)} tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--border)" }} />
                  <YAxis tickFormatter={inrShort} tick={AXIS} tickLine={false} axisLine={false} width={56} />
                  <ReferenceLine y={0} stroke="var(--danger)" strokeDasharray="4 3" />
                  <Tooltip cursor={{ stroke: "var(--border-strong)" }} content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const w = payload[0]!.payload as (typeof fc.weeks)[number];
                    return <TipBox title={`Week of ${formatDate(w.from)}`} rows={[{ label: "In", value: formatINR(w.inflow, 0) }, { label: "Out", value: formatINR(w.outflow, 0) }, ...Object.entries(w.sources).map(([s, v]) => ({ label: `  ${s}`, value: formatINR(Number(v), 0) }))]} footer={`Closing ${formatINR(w.closing, 0)}`} />;
                  }} />
                  <Line type="monotone" dataKey="closing" stroke="var(--series-1)" strokeWidth={2} dot={{ r: 4, fill: "var(--series-1)", stroke: "var(--surface)", strokeWidth: 2 }} activeDot={{ r: 5 }} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Panel title="Receivables ageing" sub="By days past due date">
          <ul className="space-y-2" aria-label="Ageing buckets">
            {data.ageing.map((b) => {
              const max = Math.max(1, ...data.ageing.map((x) => x.amount));
              return (
                <li key={b.bucket} className="grid grid-cols-[64px_1fr_88px] items-center gap-2 text-xs">
                  <span className="text-muted">{b.bucket}</span>
                  <span className="h-3 rounded-r bg-surface-2"><span className="block h-3 rounded-r" style={{ width: `${(b.amount / max) * 100}%`, background: b.bucket === "Not due" ? "var(--series-1)" : b.bucket === "90+" ? "var(--danger)" : "var(--series-2)" }} /></span>
                  <span className="text-right font-mono">{inrShort(b.amount)}</span>
                </li>
              );
            })}
          </ul>
          <h3 className="mb-1 mt-4 text-xs font-medium text-muted">Largest balances</h3>
          <ul className="space-y-1 text-sm">
            {data.topDebtors.length === 0 && <li className="text-muted">Nothing outstanding.</li>}
            {data.topDebtors.map((d) => <li key={d.customerId} className="flex items-center gap-2"><Link href={`/money/ageing?customer=${d.customerId}`} className="truncate hover:underline">{d.customerName}</Link>{d.maxDays > 60 && <Badge tone="danger">{d.maxDays}d</Badge>}<span className="ml-auto font-mono text-xs">{formatINR(d.total, 0)}</span></li>)}
          </ul>
        </Panel>
        <Panel title="Order book" sub="Open sales orders, value still to invoice">
          <ul className="space-y-1.5 text-sm">
            {data.orderBook.length === 0 && <li className="text-muted">No open orders.</li>}
            {data.orderBook.map((o) => <li key={o.id} className="flex items-center gap-2"><Link href={`/sell/sales-orders/${o.id}`} className="font-mono text-xs text-info hover:underline">{o.docNo}</Link><span className="truncate">{o.customerName}</span>{o.late && <Badge tone="danger">Late</Badge>}<span className="ml-auto font-mono text-xs">{formatINR(o.pending, 0)}</span></li>)}
          </ul>
          <p className="mt-3 text-xs text-muted">Quotation pipeline: {inrShort(k.pipeline)} across {k.openQuotes} open quote{k.openQuotes === 1 ? "" : "s"}.</p>
        </Panel>
        <Panel title="Fleet and cash" sub="Where machines and money are now">
          <dl className="grid grid-cols-2 gap-2 text-sm">
            {[["On hire", data.fleet.onRent], ["Available", data.fleet.available], ["Booked", data.fleet.booked], ["Workshop", data.fleet.maintenance]].map(([l, v]) => <div key={String(l)} className="rounded-md bg-surface-2 px-2 py-1.5"><dt className="text-xs text-muted">{l}</dt><dd className="font-mono font-semibold">{v}</dd></div>)}
          </dl>
          <ul className="mt-3 space-y-1 text-sm">
            {data.cash.map((c) => <li key={c.name} className="flex justify-between"><span className="truncate">{c.name}</span><span className={cn("font-mono text-xs", c.balance < 0 && "text-danger")}>{formatINR(c.balance, 0)}</span></li>)}
          </ul>
          {k.lastPayroll && <p className="mt-3 text-xs text-muted">Last payroll {k.lastPayroll.period}: {formatINR(k.lastPayroll.net, 0)} net.</p>}
        </Panel>
      </div>
    </>
  );
}
