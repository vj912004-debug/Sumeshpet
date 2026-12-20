"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BookmarkPlus, CalendarClock, Download, FileBarChart, Loader2, Play, Trash2, X } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog, DialogContent, Checkbox } from "@/components/ui/overlay";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect } from "@/components/ui/input";
import { useAction } from "@/components/ui/use-action";
import { formatDate, formatDateTime, formatINR, formatIndianNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { deleteFilter, deleteScheduledReport, saveFilter, saveScheduledReport } from "@/server/actions/insights";
import type { ReportResult, ParamKind } from "@/server/reports/catalog";

type Rep = { key: string; name: string; group: string; description: string; params: ParamKind };
type Values = { from: string; to: string; asOf: string; period: string };
type Filter = { id: string; name: string; query: string; shared: boolean; mine: boolean };
type Schedule = { id: string; name: string; reportKey: string; frequency: string; dayOf: number | null; hour: number; recipients: string; nextRunAt: string | null; lastRunAt: string | null; lastStatus: string | null; createdByName: string | null; isActive: boolean };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function ReportsView({ reports, active, values, result, filters, schedules, perms }: {
  reports: Rep[]; active: (Omit<Rep, "group"> & { label: string }) | null; values: Values | null; result: ReportResult | null;
  filters: Filter[]; schedules: Schedule[]; perms: { export: boolean; schedule: boolean; owner: boolean };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const { run, busy } = useAction();
  const [v, setV] = React.useState<Values | null>(values);
  const [sched, setSched] = React.useState(false);
  const [saveView, setSaveView] = React.useState(false);
  React.useEffect(() => setV(values), [values]);
  const groups = [...new Set(reports.map((r) => r.group))];
  const open = (key: string) => router.push(`${pathname}?r=${key}`);
  const apply = () => {
    if (!active || !v) return;
    const p = new URLSearchParams({ r: active.key });
    if (active.params === "range") { p.set("from", v.from); p.set("to", v.to); }
    if (active.params === "asOf") p.set("asOf", v.asOf);
    if (active.params === "period") p.set("period", v.period);
    router.push(`${pathname}?${p.toString()}`);
  };
  const query = sp.toString();
  return (
    <>
      <PageHeader title="Reports" description="Every report respects your role: you only see reports for areas you can open, and cost or salary reports only if your role may see them." />
      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <nav aria-label="Report library" className="space-y-4">
          {filters.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-muted">Saved views</p>
              <ul className="space-y-0.5">{filters.map((f) => (
                <li key={f.id} className="group flex items-center">
                  <button type="button" onClick={() => router.push(`${pathname}?${f.query}`)} className={cn("flex-1 cursor-pointer truncate rounded px-2 py-1 text-left text-sm hover:bg-surface-2", f.query === query && "bg-selected font-medium")}>{f.name}{f.shared && <span className="ml-1 text-xs text-subtle">shared</span>}</button>
                  {(f.mine || perms.owner) && <button type="button" aria-label={`Remove saved view ${f.name}`} className="cursor-pointer rounded p-1 text-subtle opacity-0 hover:text-danger group-hover:opacity-100 focus:opacity-100" onClick={() => void run(() => deleteFilter({ id: f.id }), { success: "Saved view removed" })}><X className="size-3.5" /></button>}
                </li>
              ))}</ul>
            </div>
          )}
          {groups.map((g) => (
            <div key={g}>
              <p className="mb-1 text-xs font-medium text-muted">{g}</p>
              <ul className="space-y-0.5">{reports.filter((r) => r.group === g).map((r) => (
                <li key={r.key}><button type="button" onClick={() => open(r.key)} aria-current={active?.key === r.key ? "page" : undefined} className={cn("w-full cursor-pointer truncate rounded px-2 py-1 text-left text-sm hover:bg-surface-2", active?.key === r.key && "bg-selected font-medium")}>{r.name}</button></li>
              ))}</ul>
            </div>
          ))}
          {reports.length === 0 && <p className="text-sm text-muted">Your role has no reports.</p>}
        </nav>

        <section className="min-w-0 space-y-3">
          {!active || !v ? (
            <EmptyState icon={FileBarChart} title="Pick a report" description="Choose a report on the left. Set the dates, then export to Excel, save the view or have it e-mailed on a schedule." />
          ) : (
            <>
              <div className="rounded-lg border border-border bg-surface p-3">
                <h2 className="text-base font-semibold">{active.name}</h2>
                <p className="text-sm text-muted">{active.description}</p>
                <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); apply(); }}>
                  {active.params === "range" && <>
                    <Field label="From" htmlFor="rp-from"><Input id="rp-from" type="date" value={v.from} onChange={(e) => setV({ ...v, from: e.target.value })} /></Field>
                    <Field label="To" htmlFor="rp-to"><Input id="rp-to" type="date" value={v.to} onChange={(e) => setV({ ...v, to: e.target.value })} /></Field>
                  </>}
                  {active.params === "asOf" && <Field label="As of" htmlFor="rp-asof"><Input id="rp-asof" type="date" value={v.asOf} onChange={(e) => setV({ ...v, asOf: e.target.value })} /></Field>}
                  {active.params === "period" && <Field label="Month" htmlFor="rp-period"><Input id="rp-period" type="month" value={v.period} onChange={(e) => setV({ ...v, period: e.target.value })} /></Field>}
                  <Button type="submit" variant="primary"><Play /> Run</Button>
                  <div className="ml-auto flex flex-wrap gap-2">
                    <Button type="button" onClick={() => setSaveView(true)}><BookmarkPlus /> Save view</Button>
                    {perms.schedule && <Button type="button" onClick={() => setSched(true)}><CalendarClock /> E-mail on schedule</Button>}
                    {perms.export && <Button type="button" onClick={() => { window.location.href = `/api/insights/reports/${active.key}?${query}`; }}><Download /> Excel</Button>}
                  </div>
                </form>
              </div>
              {result && <ResultTable result={result} label={active.label} />}
            </>
          )}
          {schedules.length > 0 && (
            <div className="rounded-lg border border-border p-3">
              <h2 className="mb-2 text-sm font-semibold">Scheduled e-mails</h2>
              <ul className="divide-y divide-border text-sm">{schedules.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <span className="font-medium">{s.name}</span>
                  <span className="text-xs text-muted">{s.frequency === "DAILY" ? "Daily" : s.frequency === "WEEKLY" ? `Every ${DAYS[s.dayOf ?? 1]}` : `Monthly on day ${s.dayOf}`} at {String(s.hour).padStart(2, "0")}:00 → {s.recipients}</span>
                  {s.lastStatus && s.lastStatus !== "OK" && <Badge tone="danger" title={s.lastStatus}>Last run failed</Badge>}
                  <span className="ml-auto text-xs text-muted">{s.nextRunAt ? `Next ${formatDateTime(s.nextRunAt)}` : ""}</span>
                  <Button size="icon" variant="ghost" aria-label={`Delete schedule ${s.name}`} disabled={busy} onClick={() => void run(() => deleteScheduledReport({ id: s.id }), { success: "Schedule removed" })}><Trash2 /></Button>
                  {s.lastStatus && s.lastStatus !== "OK" && <p className="w-full text-xs text-danger">{s.lastStatus}</p>}
                </li>
              ))}</ul>
            </div>
          )}
        </section>
      </div>
      {saveView && active && <SaveViewDialog query={query} name={`${active.name} · ${active.label}`} owner={perms.owner} onClose={() => setSaveView(false)} />}
      {sched && active && v && <ScheduleDialog reportKey={active.key} name={active.name} params={active.params} values={v} onClose={() => setSched(false)} />}
    </>
  );
}

function cellText(type: string, val: string | number | null) {
  if (val === null || val === undefined || val === "") return "";
  if (type === "money") return formatINR(Number(val));
  if (type === "number") return formatIndianNumber(Number(val), Number.isInteger(Number(val)) ? 0 : 2);
  if (type === "pct") return `${val}%`;
  if (type === "date") return formatDate(String(val));
  return String(val);
}

function ResultTable({ result, label }: { result: ReportResult; label: string }) {
  const [sort, setSort] = React.useState<{ key: string; dir: 1 | -1 } | null>(null);
  const rows = React.useMemo(() => {
    if (!sort) return result.rows;
    return [...result.rows].sort((a, b) => { const x = a[sort.key], y = b[sort.key]; return (typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""))) * sort.dir; });
  }, [result.rows, sort]);
  const totals = result.columns.map((c) => (c.type === "money" ? result.rows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0) : null));
  if (result.rows.length === 0) return <EmptyState icon={FileBarChart} title="Nothing for these dates" description={result.note ?? "Try a wider date range."} />;
  return (
    <div className="rounded-lg border border-border">
      <p className="border-b border-border px-3 py-1.5 text-xs text-muted">{result.rows.length} row{result.rows.length === 1 ? "" : "s"} · {label}{result.note && ` · ${result.note}`}</p>
      <div className="max-h-[60vh] overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-surface-2">
            <tr>{result.columns.map((c) => {
              const right = ["money", "number", "pct"].includes(c.type);
              return (
                <th key={c.key} scope="col" aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined} className={cn("whitespace-nowrap px-2 py-1.5 font-medium", right ? "text-right" : "text-left")}>
                  <button type="button" className="cursor-pointer hover:underline" onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 1 ? -1 : 1 } : { key: c.key, dir: right ? -1 : 1 }))}>{c.label}{sort?.key === c.key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}</button>
                </th>
              );
            })}</tr>
          </thead>
          <tbody>
            {rows.map((r, i) => <tr key={i} className="border-t border-border">{result.columns.map((c) => <td key={c.key} className={cn("whitespace-nowrap px-2 py-1", ["money", "number", "pct"].includes(c.type) ? "text-right font-mono" : "", c.type === "money" && Number(r[c.key]) < 0 && "text-danger")}>{cellText(c.type, r[c.key] ?? null)}</td>)}</tr>)}
            {totals.some((t) => t !== null) && <tr className="border-t-2 border-border font-semibold">{result.columns.map((c, i) => <td key={c.key} className={cn("px-2 py-1.5", totals[i] !== null && "text-right font-mono")}>{i === 0 ? "Total" : totals[i] !== null ? formatINR(totals[i]!) : ""}</td>)}</tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SaveViewDialog({ query, name, owner, onClose }: { query: string; name: string; owner: boolean; onClose: () => void }) {
  const { run, busy, errors } = useAction();
  const [n, setN] = React.useState(name.slice(0, 60));
  const [shared, setShared] = React.useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Save this view" description="Keeps the report and its dates in the list on the left." className="w-[min(94vw,420px)]">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if ((await run(() => saveFilter({ path: "/insights/reports", name: n, query, shared }), { success: "View saved" })) !== false) onClose(); }}>
          <Field label="Name" htmlFor="sv-name" error={errors.name}><Input id="sv-name" value={n} onChange={(e) => setN(e.target.value)} autoFocus /></Field>
          {owner && <label className="flex items-center gap-2 text-sm"><Checkbox checked={shared} onCheckedChange={(c) => setShared(c === true)} /> Share with everyone who can run it</label>}
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy || !n.trim()}>Save</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ScheduleDialog({ reportKey, name, params, onClose }: { reportKey: string; name: string; params: ParamKind; values: Values; onClose: () => void }) {
  const { run, busy, errors } = useAction();
  const [v, setV] = React.useState({ name, frequency: params === "period" ? "MONTHLY" : "WEEKLY", dayOf: 1, hour: 8, recipients: "" });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="E-mail this report on a schedule" description={params === "range" ? "Each e-mail covers the period since the last one (monthly: the previous calendar month)." : params === "asOf" ? "Each e-mail shows the position on the day it is sent." : "Monthly e-mails cover the previous month."} className="w-[min(94vw,480px)]">
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          if ((await run(() => saveScheduledReport({ reportKey, name: v.name, frequency: v.frequency as "DAILY", dayOf: v.dayOf, hour: v.hour, recipients: v.recipients }), { success: (d) => `Scheduled — first e-mail ${d ? formatDateTime(d.nextRunAt) : ""}` })) !== false) onClose();
        }}>
          <Field label="Name" htmlFor="sc-name" error={errors.name}><Input id="sc-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label="How often" htmlFor="sc-freq"><NativeSelect id="sc-freq" value={v.frequency} onChange={(e) => setV({ ...v, frequency: e.target.value, dayOf: 1 })}><option value="DAILY">Daily</option><option value="WEEKLY">Weekly</option><option value="MONTHLY">Monthly</option></NativeSelect></Field>
            {v.frequency === "WEEKLY" && <Field label="On" htmlFor="sc-day"><NativeSelect id="sc-day" value={v.dayOf} onChange={(e) => setV({ ...v, dayOf: Number(e.target.value) })}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</NativeSelect></Field>}
            {v.frequency === "MONTHLY" && <Field label="Day" htmlFor="sc-day"><NativeSelect id="sc-day" value={v.dayOf} onChange={(e) => setV({ ...v, dayOf: Number(e.target.value) })}>{Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</NativeSelect></Field>}
            <Field label="At (IST)" htmlFor="sc-hour"><NativeSelect id="sc-hour" value={v.hour} onChange={(e) => setV({ ...v, hour: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{String(i).padStart(2, "0")}:00</option>)}</NativeSelect></Field>
          </div>
          <Field label="Send to" htmlFor="sc-to" hint="E-mail addresses, separated by commas" error={errors.recipients}><Input id="sc-to" value={v.recipients} onChange={(e) => setV({ ...v, recipients: e.target.value })} placeholder="owner@example.com, accounts@example.com" /></Field>
          <p className="text-xs text-muted">The report runs with your permissions. If your role changes so you can no longer run it, the e-mails stop.</p>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy || !v.recipients.trim()}>{busy && <Loader2 className="animate-spin" />}Schedule</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
