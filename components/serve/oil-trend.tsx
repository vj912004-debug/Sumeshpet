"use client";
import * as React from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { VERDICT_LABEL, evaluateValue, type OilParam } from "@/lib/oil";
import { formatDate } from "@/lib/format";

type Reading = { id: string; takenAt: string; stage: string; values: Record<string, number | null> };
const STAGE: Record<string, string> = { BEFORE: "before work", AFTER: "after work", ROUTINE: "routine", LAB: "lab" };

/**
 * One small chart per oil test (small multiples, one y-scale each), with the
 * watch and action limits drawn as labelled dashed lines in status colours.
 */
export function OilTrend({ params, readings }: { params: OilParam[]; readings: Reading[] }) {
  const shown = params.filter((p) => readings.filter((r) => r.values[p.code] != null).length >= 1);
  if (shown.length === 0) return <p className="text-sm text-muted">No oil readings yet. They come from site reports and lab reports.</p>;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {shown.map((p) => <ParamChart key={p.code} p={p} readings={readings} />)}
    </div>
  );
}

function ParamChart({ p, readings }: { p: OilParam; readings: Reading[] }) {
  const data = readings.filter((r) => r.values[p.code] != null).map((r) => ({ t: new Date(r.takenAt).getTime(), v: r.values[p.code] as number, stage: r.stage }));
  const last = data[data.length - 1];
  const verdict = last ? evaluateValue(p, last.v) : null;
  const fail = Number(p.failLimit);
  const warn = p.warnLimit != null && p.warnLimit !== "" ? Number(p.warnLimit) : null;
  const vals = [...data.map((x) => x.v), fail, ...(warn != null ? [warn] : [])];
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const pad = (max - min || Math.abs(max) || 1) * 0.15;
  const domain: [number, number] = [Math.max(0, +(min - pad).toFixed(3)), +(max + pad).toFixed(3)];
  return (
    <figure className="rounded-lg border border-border p-3">
      <figcaption className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{p.name} <span className="text-xs font-normal text-muted">{p.unit}</span></span>
        {last && <span className="text-xs"><span className="font-mono font-semibold">{last.v}</span> <span className={verdict === "FAIL" ? "text-danger" : verdict === "WARN" ? "text-accent-text" : "text-success"}>{verdict ? VERDICT_LABEL[verdict] : ""}</span></span>}
      </figcaption>
      <div className="h-36" role="img" aria-label={`${p.name} trend: ${data.map((x) => `${formatDate(new Date(x.t).toISOString())} ${x.v}`).join(", ")}`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 44, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeOpacity={0.6} vertical={false} />
            <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={(t: number) => new Date(t).toLocaleDateString("en-IN", { month: "short", year: "2-digit" })} tick={{ fontSize: 10, fill: "var(--muted)" }} tickLine={false} axisLine={{ stroke: "var(--border)" }} minTickGap={24} />
            <YAxis domain={domain} tick={{ fontSize: 10, fill: "var(--muted)" }} tickLine={false} axisLine={false} width={40} tickCount={4} tickFormatter={(v: number) => String(+v.toPrecision(3))} />
            {warn != null && <ReferenceLine y={warn} stroke="var(--accent)" strokeDasharray="4 3" label={{ value: "Watch", position: "right", fontSize: 10, fill: "var(--muted)" }} />}
            <ReferenceLine y={fail} stroke="var(--danger)" strokeDasharray="4 3" label={{ value: "Action", position: "right", fontSize: 10, fill: "var(--muted)" }} />
            <Tooltip
              cursor={{ stroke: "var(--subtle)", strokeWidth: 1 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const x = payload[0]!.payload as { t: number; v: number; stage: string };
                const vd = evaluateValue(p, x.v);
                return (
                  <div className="rounded-md border border-border bg-surface px-2 py-1 text-xs shadow-md">
                    <p className="text-muted">{formatDate(new Date(x.t).toISOString())} · {STAGE[x.stage] ?? x.stage}</p>
                    <p><span className="font-mono font-semibold">{x.v}</span> {p.unit} · {vd ? VERDICT_LABEL[vd] : ""}</p>
                  </div>
                );
              }}
            />
            <Line type="monotone" dataKey="v" stroke="var(--info)" strokeWidth={2} dot={{ r: 4, fill: "var(--info)", stroke: "var(--surface)", strokeWidth: 2 }} activeDot={{ r: 5 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
