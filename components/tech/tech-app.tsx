"use client";
import * as React from "react";
import { ArrowLeft, Camera, CheckCircle2, ChevronRight, CloudOff, Eraser, Loader2, MapPin, Phone, Plus, RefreshCw, Trash2, TriangleAlert, Wrench, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Logo } from "@/components/shell/rail";
import { kv } from "./store";
import { applyResults, fitWithin, hoursBetween, nextBatch, type OutboxItem, type SyncResult } from "@/lib/tech-outbox";
import { VERDICT_LABEL, evaluateValue, limitText, type OilParam } from "@/lib/oil";
import { SITE_CHECKS } from "@/lib/schemas/serve";
import { CALL_KIND_LABEL, COVERAGE_LABEL, EXPENSE_KIND_LABEL } from "@/lib/rent-serve";
import { formatDate, formatDateTime } from "@/lib/format";
import type { TechJob, TechPayload } from "@/server/queries/tech";
import { cn } from "@/lib/utils";

type Readings = Record<string, Record<string, string>>; // equipmentId → code → value
type Draft = {
  clientId: string; arrivedAt: string | null; lat: number | null; lng: number | null; before: Readings; after: Readings;
  workDone: string; hours: string; oilProcessedLtr: string; checks: Record<string, boolean>; photos: { name: string; dataUrl: string }[];
  signature: string | null; signedByName: string; customerRemarks: string; expenses: { kind: string; description: string; amount: string }[];
};
const STEPS = ["Arrive", "Before", "Work", "After", "Photos", "Sign", "Submit"] as const;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const newDraft = (): Draft => ({ clientId: uid(), arrivedAt: null, lat: null, lng: null, before: {}, after: {}, workDone: "", hours: "", oilProcessedLtr: "", checks: {}, photos: [], signature: null, signedByName: "", customerRemarks: "", expenses: [] });
const VERDICT_TEXT: Record<string, string> = { PASS: "text-success", WARN: "text-accent-text", FAIL: "text-danger" };

export function TechApp({ userName }: { userName: string }) {
  const [payload, setPayload] = React.useState<TechPayload | null>(null);
  const [outbox, setOutbox] = React.useState<OutboxItem[]>([]);
  const [drafts, setDrafts] = React.useState<Record<string, Draft>>({});
  const [online, setOnline] = React.useState(true);
  const [syncing, setSyncing] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [message, setMessage] = React.useState<{ tone: "ok" | "warn" | "err"; text: string } | null>(null);
  const [view, setView] = React.useState<{ job: string; step: number | null } | null>(null);
  const outboxRef = React.useRef<OutboxItem[]>([]);
  outboxRef.current = outbox;

  const saveOutbox = React.useCallback(async (items: OutboxItem[]) => { setOutbox(items); outboxRef.current = items; await kv.set("outbox", items); }, []);
  const saveDraft = React.useCallback((visitId: string, d: Draft | null) => {
    setDrafts((all) => { const next = { ...all }; if (d) next[visitId] = d; else delete next[visitId]; void kv.set("drafts", next); return next; });
  }, []);

  const refresh = React.useCallback(async () => {
    try {
      const res = await fetch("/api/tech/jobs", { cache: "no-store" });
      if (res.status === 401) { window.location.href = "/login?next=/tech"; return; }
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Could not load jobs");
      const p = (await res.json()) as TechPayload;
      setPayload(p);
      await kv.set("payload", p);
    } catch (e) {
      if (!navigator.onLine) return;
      setMessage({ tone: "warn", text: e instanceof Error ? e.message : "Could not load jobs" });
    }
  }, []);

  const sync = React.useCallback(async () => {
    if (!navigator.onLine || syncing) return;
    setSyncing(true);
    let filedAny = false;
    try {
      for (let guard = 0; guard < 20; guard++) {
        const batch = nextBatch(outboxRef.current);
        if (!batch.length) break;
        const res = await fetch("/api/tech/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: batch.map((b) => (b.type === "arrive" ? { id: b.id, type: b.type, visitId: b.visitId, at: b.at } : { id: b.id, type: b.type, payload: b.payload })) }) });
        if (res.status === 401) { setMessage({ tone: "err", text: "Your session expired. Sign in again — nothing waiting to sync is lost." }); break; }
        if (!res.ok) { setMessage({ tone: "warn", text: "Sync paused: the server did not accept the upload. It will retry." }); break; }
        const { results } = (await res.json()) as { results: SyncResult[] };
        const r = applyResults(outboxRef.current, results);
        await saveOutbox(r.items);
        if (r.filed.length) { filedAny = true; setMessage({ tone: "ok", text: `Filed ${r.filed.map((f) => f.docNo).join(", ")}` }); }
        if (r.failed.length) { setMessage({ tone: "err", text: r.failed[0]!.error ?? "A report could not be filed" }); }
        if (results.some((x) => x.retry)) break;
      }
    } catch {
      /* offline mid-sync: keep everything */
    } finally {
      setSyncing(false);
      if (filedAny) void refresh();
    }
  }, [syncing, saveOutbox, refresh]);

  React.useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
      navigator.serviceWorker.ready.then((reg) => {
        const urls = performance.getEntriesByType("resource").map((r) => r.name).filter((u) => u.includes("/_next/static/") || u.includes("/fonts/"));
        reg.active?.postMessage({ type: "precache", urls: [...urls, location.origin + "/tech"] });
      }).catch(() => undefined);
    }
    setOnline(navigator.onLine);
    (async () => {
      const [p, o, d] = await Promise.all([kv.get<TechPayload>("payload"), kv.get<OutboxItem[]>("outbox"), kv.get<Record<string, Draft>>("drafts")]);
      if (p) setPayload(p);
      if (o) { setOutbox(o); outboxRef.current = o; }
      if (d) setDrafts(d);
      if (navigator.onLine) await refresh();
      setLoading(false);
    })();
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, [refresh]);

  // sync whenever we come online or something is queued, and every minute
  React.useEffect(() => { if (online && outbox.some((i) => !i.failed)) void sync(); }, [online, outbox.length]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => { const t = setInterval(() => { if (navigator.onLine && outboxRef.current.some((i) => !i.failed)) void sync(); }, 60000); return () => clearInterval(t); }, [sync]);

  const pending = outbox.filter((i) => !i.failed);
  const failed = outbox.filter((i) => i.failed);
  const job = view && payload?.jobs.find((j) => j.id === view.job);

  const enqueue = async (item: OutboxItem) => { await saveOutbox([...outboxRef.current, item]); };

  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col bg-background">
      <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-border bg-surface/95 px-3 py-2 backdrop-blur">
        {view ? <Button variant="ghost" size="icon-sm" aria-label="Back" onClick={() => setView(view.step != null ? { job: view.job, step: null } : null)}><ArrowLeft /></Button> : <Logo className="size-7" />}
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-semibold">{job ? job.call.customerName : "My jobs"}</p>
          <p className="truncate text-[11px] text-muted">{job ? `${job.docNo} · ${CALL_KIND_LABEL[job.call.kind]}` : payload?.technician?.name ?? userName}</p>
        </div>
        {!online && <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent-text" role="status"><CloudOff className="size-3" /> Offline</span>}
        <Button variant="ghost" size="sm" onClick={() => { void sync(); void refresh(); }} disabled={!online || syncing} aria-label="Sync now">
          {syncing ? <Loader2 className="animate-spin" /> : <RefreshCw />}{pending.length > 0 && <span className="font-mono text-xs" data-testid="outbox-count">{pending.length}</span>}
        </Button>
      </header>

      {message && (
        <div role="status" className={cn("mx-3 mt-2 flex items-start gap-2 rounded-md px-3 py-2 text-sm", message.tone === "ok" ? "bg-success-soft text-success" : message.tone === "warn" ? "bg-accent-soft text-accent-text" : "bg-danger-soft text-danger")}>
          <span className="flex-1">{message.text}</span><button type="button" aria-label="Dismiss" onClick={() => setMessage(null)}><X className="size-4" /></button>
        </div>
      )}
      {pending.length > 0 && !view && <p className="mx-3 mt-2 rounded-md bg-surface-2 px-3 py-2 text-xs text-muted">{pending.length} item{pending.length > 1 ? "s" : ""} waiting to sync{online ? "…" : " — they upload automatically when you are back online."}</p>}
      {failed.map((f) => (
        <div key={f.id} className="mx-3 mt-2 rounded-md border border-danger/40 px-3 py-2 text-xs">
          <p className="font-medium text-danger">Could not file {f.type === "report" ? "a site report" : "an arrival"}: {f.error}</p>
          <div className="mt-1 flex gap-2">
            <Button size="sm" variant="outline" onClick={() => void saveOutbox(outboxRef.current.map((x) => (x.id === f.id ? ({ ...x, failed: false, error: null } as OutboxItem) : x)))}>Retry</Button>
            <Button size="sm" variant="ghost" className="text-danger" onClick={() => { if (confirm("Discard this item? It will not be sent.")) void saveOutbox(outboxRef.current.filter((x) => x.id !== f.id)); }}>Discard</Button>
          </div>
        </div>
      ))}

      <main className="flex-1 p-3">
        {loading && !payload ? <p className="flex items-center gap-2 py-10 text-sm text-muted"><Loader2 className="size-4 animate-spin" /> Loading your jobs…</p>
          : !payload ? <p className="py-10 text-center text-sm text-muted">No jobs downloaded yet. Connect to the internet once to load them.</p>
          : !view ? <JobList payload={payload} outbox={outbox} drafts={drafts} onOpen={(id) => setView({ job: id, step: null })} />
          : !job ? <p className="py-10 text-center text-sm text-muted">This job is no longer assigned to you. <button type="button" className="text-info underline" onClick={() => setView(null)}>Back to jobs</button></p>
          : view.step == null ? <JobDetail job={job} draft={drafts[job.id]} queued={outbox.some((o) => o.type === "report" && o.visitId === job.id)} onStart={() => setView({ job: job.id, step: drafts[job.id] ? firstOpenStep(drafts[job.id]!) : 0 })} />
          : <Wizard job={job} params={payload.params} step={view.step} draft={drafts[job.id] ?? newDraft()} setStep={(s) => setView({ job: job.id, step: s })}
              save={(d) => saveDraft(job.id, d)}
              onArrive={async (d) => { await enqueue({ id: uid(), type: "arrive", visitId: job.id, at: d.arrivedAt!, createdAt: new Date().toISOString() }); }}
              onSubmit={async (payloadOut) => {
                await enqueue({ id: uid(), type: "report", visitId: job.id, payload: payloadOut, createdAt: new Date().toISOString() });
                saveDraft(job.id, null);
                setView(null);
                setMessage({ tone: navigator.onLine ? "ok" : "warn", text: navigator.onLine ? "Report queued — uploading now." : "Saved on this phone. It uploads when you are back online." });
              }} />}
      </main>
    </div>
  );
}

function firstOpenStep(d: Draft) {
  if (!d.arrivedAt) return 0;
  if (!d.workDone) return 2;
  if (!d.signature) return 5;
  return 6;
}

function JobList({ payload, outbox, drafts, onOpen }: { payload: TechPayload; outbox: OutboxItem[]; drafts: Record<string, Draft>; onOpen: (id: string) => void }) {
  if (!payload.technician && payload.jobs.length === 0) return <p className="py-10 text-center text-sm text-muted">Your login is not linked to a technician profile. Ask the service manager to link it on the schedule screen.</p>;
  if (payload.jobs.length === 0) return <div className="py-12 text-center"><CheckCircle2 className="mx-auto size-8 text-success" /><p className="mt-2 font-medium">No open jobs</p><p className="text-sm text-muted">New visits appear here when the service desk schedules them.</p></div>;
  const queued = new Set(outbox.filter((o) => o.type === "report").map((o) => o.visitId));
  return (
    <ul className="space-y-2">
      {payload.jobs.map((j) => (
        <li key={j.id}>
          <button type="button" onClick={() => onOpen(j.id)} className="w-full cursor-pointer rounded-xl border border-border bg-surface p-3 text-left active:bg-surface-2">
            <span className="flex items-center justify-between gap-2"><span className="truncate font-medium">{j.call.customerName}</span><ChevronRight className="size-4 shrink-0 text-subtle" /></span>
            <span className="block text-xs text-muted">{formatDate(j.plannedDate)}{j.plannedDays > 1 ? ` · ${j.plannedDays} days` : ""} · {CALL_KIND_LABEL[j.call.kind]}{j.call.siteLabel ? ` · ${j.call.siteLabel}` : ""}</span>
            <span className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
              {queued.has(j.id) ? <span className="rounded bg-accent-soft px-1.5 py-0.5 text-accent-text">Report waiting to sync</span>
                : drafts[j.id] ? <span className="rounded bg-info-soft px-1.5 py-0.5 text-info">In progress</span>
                : j.status === "IN_PROGRESS" ? <span className="rounded bg-info-soft px-1.5 py-0.5 text-info">On site</span> : null}
              {(j.call.priority === "CRITICAL" || j.call.priority === "HIGH") && <span className="rounded bg-danger-soft px-1.5 py-0.5 text-danger">{j.call.priority === "CRITICAL" ? "Critical" : "High"} priority</span>}
              {!j.lead && <span className="rounded bg-surface-2 px-1.5 py-0.5 text-muted">Crew</span>}
            </span>
          </button>
        </li>
      ))}
      <li className="pt-2 text-center text-[11px] text-subtle">Updated {formatDateTime(payload.at)}</li>
    </ul>
  );
}

function JobDetail({ job, draft, queued, onStart }: { job: TechJob; draft?: Draft; queued: boolean; onStart: () => void }) {
  return (
    <div className="space-y-3">
      <section className="rounded-xl border border-border bg-surface p-3 text-sm">
        <p className="whitespace-pre-line">{job.call.description}</p>
        <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
          <div><dt className="text-muted">Planned</dt><dd>{formatDate(job.plannedDate)}{job.plannedDays > 1 ? ` · ${job.plannedDays} days` : ""}</dd></div>
          <div><dt className="text-muted">Cover</dt><dd>{COVERAGE_LABEL[job.call.coverage]}</dd></div>
          <div><dt className="text-muted">Site</dt><dd>{job.call.siteLabel ?? "—"}</dd></div>
          <div><dt className="text-muted">Crew</dt><dd>{job.crew.join(", ")}</dd></div>
        </dl>
        {job.call.contactPhone && <a href={`tel:${job.call.contactPhone}`} className="mt-3 flex items-center justify-center gap-2 rounded-lg border border-border py-2 font-medium text-info"><Phone className="size-4" /> Call {job.call.contactName ?? "site contact"}</a>}
      </section>
      {job.instructions && <section className="rounded-xl bg-accent-soft/60 p-3 text-sm"><p className="text-xs font-semibold uppercase tracking-wide text-accent-text">Instructions</p><p className="mt-1">{job.instructions}</p></section>}
      {job.kit.length > 0 && <section className="rounded-xl border border-border bg-surface p-3 text-sm"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Kit to carry</p><ul className="mt-1 list-inside list-disc">{job.kit.map((k, i) => <li key={i}>{k.description} × {k.qty}</li>)}</ul></section>}
      {job.equipment.length > 0 && (
        <section className="rounded-xl border border-border bg-surface p-3 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Equipment</p>
          <ul className="mt-1 space-y-1.5">{job.equipment.map((e) => (
            <li key={e.id}><span className="font-medium">{e.name}</span>{e.serial && <span className="text-xs text-muted"> · {e.serial}</span>}
              {e.oilVerdict && e.oilVerdict !== "PASS" && <span className={cn("block text-xs", VERDICT_TEXT[e.oilVerdict])}><TriangleAlert className="mr-1 inline size-3" />{e.oilAlert}</span>}
            </li>
          ))}</ul>
        </section>
      )}
      {queued ? <p className="rounded-lg bg-accent-soft px-3 py-3 text-center text-sm text-accent-text">The site report for this job is saved and waiting to sync.</p>
        : job.lead ? <Button variant="primary" size="lg" className="w-full" onClick={onStart}><Wrench /> {draft ? "Continue site report" : "Start job"}</Button>
        : <p className="text-center text-xs text-muted">The lead technician files the site report for this job.</p>}
    </div>
  );
}

// ── Wizard ────────────────────────────────────────────────────

function Wizard({ job, params, step, draft, setStep, save, onArrive, onSubmit }: {
  job: TechJob; params: OilParam[]; step: number; draft: Draft; setStep: (s: number) => void; save: (d: Draft) => void; onArrive: (d: Draft) => Promise<void>; onSubmit: (p: Record<string, unknown>) => Promise<void>;
}) {
  const [d, setD] = React.useState<Draft>(draft);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const update = (patch: Partial<Draft>) => setD((p) => { const n = { ...p, ...patch }; save(n); return n; });
  const go = (s: number) => { setErr(null); setStep(s); window.scrollTo({ top: 0 }); };

  const arrive = async () => {
    setBusy(true);
    const at = new Date().toISOString();
    const pos = await new Promise<GeolocationPosition | null>((res) => { if (!navigator.geolocation) return res(null); navigator.geolocation.getCurrentPosition(res, () => res(null), { timeout: 8000, maximumAge: 60000 }); });
    const n = { ...d, arrivedAt: at, lat: pos ? +pos.coords.latitude.toFixed(6) : null, lng: pos ? +pos.coords.longitude.toFixed(6) : null };
    setD(n); save(n);
    await onArrive(n);
    setBusy(false);
    go(1);
  };

  const submit = async () => {
    if (!d.arrivedAt) return setErr("Record your arrival first.");
    if (d.workDone.trim().length < 5) { go(2); return setErr("Describe the work done."); }
    const completedAt = new Date().toISOString();
    const readings = (["BEFORE", "AFTER"] as const).flatMap((stage) => Object.entries(stage === "BEFORE" ? d.before : d.after)
      .map(([equipmentId, vals]) => ({ equipmentId, stage, takenAt: stage === "BEFORE" ? d.arrivedAt! : completedAt, values: Object.fromEntries(Object.entries(vals).filter(([, v]) => v.trim() !== "")) }))
      .filter((r) => Object.keys(r.values).length > 0));
    const bad = readings.flatMap((r) => Object.entries(r.values)).find(([, v]) => !/^\d+(\.\d{1,4})?$/.test(v));
    if (bad) return setErr(`Reading ${bad[0]} “${bad[1]}” is not a number.`);
    const expenses = d.expenses.filter((x) => x.description.trim() && Number(x.amount) > 0);
    setBusy(true);
    await onSubmit({
      clientId: d.clientId, visitId: job.id, arrivedAt: d.arrivedAt, completedAt, arrivalLat: d.lat, arrivalLng: d.lng,
      hoursWorked: d.hours || hoursBetween(d.arrivedAt, completedAt), workDone: d.workDone.trim(), oilProcessedLtr: d.oilProcessedLtr || null,
      checklist: SITE_CHECKS.map((label) => ({ label, done: !!d.checks[label] })), readings, customerRemarks: d.customerRemarks || null, signedByName: d.signedByName || null,
      signature: d.signature, photos: d.photos, expenses,
    });
    setBusy(false);
  };

  return (
    <div className="space-y-4 pb-24">
      <ol className="flex gap-1" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className="flex-1">
            <button type="button" onClick={() => d.arrivedAt && go(i)} disabled={!d.arrivedAt && i > 0} aria-current={i === step ? "step" : undefined} className={cn("block w-full", !d.arrivedAt && i > 0 ? "cursor-not-allowed" : "cursor-pointer")}>
              <span className={cn("block h-1.5 rounded-full", i < step ? "bg-success" : i === step ? "bg-accent" : "bg-surface-3")} />
              <span className={cn("mt-1 block text-center text-[10px]", i === step ? "font-semibold" : "text-muted")}>{s}</span>
            </button>
          </li>
        ))}
      </ol>
      {err && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p>}

      {step === 0 && (
        <section className="space-y-3 text-center">
          {d.arrivedAt ? (
            <>
              <CheckCircle2 className="mx-auto size-10 text-success" />
              <p className="font-medium">Arrived {formatDateTime(d.arrivedAt)}</p>
              {d.lat != null && <p className="flex items-center justify-center gap-1 text-xs text-muted"><MapPin className="size-3" /> {d.lat}, {d.lng}</p>}
            </>
          ) : (
            <>
              <MapPin className="mx-auto size-10 text-accent" />
              <p className="text-sm text-muted">Tap when you reach the site. Time and location (if allowed) are recorded — the response SLA stops here.</p>
              <Button variant="primary" size="lg" className="w-full" onClick={() => void arrive()} disabled={busy}>{busy && <Loader2 className="animate-spin" />}I have arrived on site</Button>
            </>
          )}
        </section>
      )}
      {(step === 1 || step === 3) && <ReadingsStep job={job} params={params} stage={step === 1 ? "before" : "after"} value={step === 1 ? d.before : d.after} onChange={(v) => update(step === 1 ? { before: v } : { after: v })} />}
      {step === 2 && (
        <section className="space-y-3">
          <label className="block text-sm font-medium" htmlFor="w-done">Work done</label>
          <Textarea id="w-done" value={d.workDone} onChange={(e) => update({ workDone: e.target.value })} rows={5} placeholder="e.g. Filtration of T2 for 14 h at 60 °C; 3 passes; BDV improved from 38 to 66 kV." />
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">Hours worked<Input value={d.hours} onChange={(e) => update({ hours: e.target.value })} inputMode="decimal" placeholder={d.arrivedAt ? hoursBetween(d.arrivedAt, new Date().toISOString()) : ""} className="mt-1 font-mono" /></label>
            <label className="text-sm">Oil processed (L)<Input value={d.oilProcessedLtr} onChange={(e) => update({ oilProcessedLtr: e.target.value.replace(/\D/g, "") })} inputMode="numeric" className="mt-1 font-mono" /></label>
          </div>
          <fieldset className="space-y-1">
            <legend className="mb-1 text-sm font-medium">Checklist</legend>
            {SITE_CHECKS.map((c) => (
              <label key={c} className="flex items-start gap-3 rounded-lg border border-border bg-surface px-3 py-2.5 text-sm">
                <input type="checkbox" className="mt-0.5 size-5" checked={!!d.checks[c]} onChange={(e) => update({ checks: { ...d.checks, [c]: e.target.checked } })} />{c}
              </label>
            ))}
          </fieldset>
        </section>
      )}
      {step === 4 && <PhotosStep photos={d.photos} onChange={(photos) => update({ photos })} />}
      {step === 5 && (
        <section className="space-y-3">
          <SignaturePad value={d.signature} onChange={(signature) => update({ signature })} />
          <label className="block text-sm">Signed by (name)<Input value={d.signedByName} onChange={(e) => update({ signedByName: e.target.value })} className="mt-1" placeholder={job.call.contactName ?? ""} /></label>
          <label className="block text-sm">Customer remarks<Textarea value={d.customerRemarks} onChange={(e) => update({ customerRemarks: e.target.value })} rows={2} className="mt-1" /></label>
          <ExpensesEditor value={d.expenses} onChange={(expenses) => update({ expenses })} />
        </section>
      )}
      {step === 6 && (
        <section className="space-y-2 rounded-xl border border-border bg-surface p-3 text-sm">
          <p className="font-medium">Ready to submit</p>
          <ul className="space-y-1 text-xs">
            <li>Arrived: {d.arrivedAt ? formatDateTime(d.arrivedAt) : "—"}</li>
            <li>Readings: {Object.values(d.before).filter((v) => Object.values(v).some(Boolean)).length} before · {Object.values(d.after).filter((v) => Object.values(v).some(Boolean)).length} after</li>
            <li>Checklist: {SITE_CHECKS.filter((c) => d.checks[c]).length}/{SITE_CHECKS.length}</li>
            <li>Photos: {d.photos.length} · Signature: {d.signature ? "yes" : <span className="text-accent-text">not signed</span>}</li>
            <li>Expenses: ₹{d.expenses.reduce((s, x) => s + (Number(x.amount) || 0), 0).toLocaleString("en-IN")}</li>
          </ul>
          <p className="text-xs text-muted">The report is saved on this phone first and uploads automatically — even with no network here.</p>
        </section>
      )}

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-surface/95 p-3 backdrop-blur">
        <div className="mx-auto flex max-w-lg gap-2">
          {step > 0 && <Button variant="outline" size="lg" className="flex-1" onClick={() => go(step - 1)}>Back</Button>}
          {step === 0 && d.arrivedAt && <Button variant="primary" size="lg" className="flex-1" onClick={() => go(1)}>Next</Button>}
          {step > 0 && step < 6 && <Button variant="primary" size="lg" className="flex-1" onClick={() => go(step + 1)}>{step === 1 || step === 3 ? "Next" : step === 4 && !d.photos.length ? "Skip photos" : "Next"}</Button>}
          {step === 6 && <Button variant="primary" size="lg" className="flex-1" onClick={() => void submit()} disabled={busy}>{busy && <Loader2 className="animate-spin" />}Submit report</Button>}
        </div>
      </div>
    </div>
  );
}

function ReadingsStep({ job, params, stage, value, onChange }: { job: TechJob; params: OilParam[]; stage: "before" | "after"; value: Readings; onChange: (v: Readings) => void }) {
  if (job.equipment.length === 0) return <p className="py-6 text-center text-sm text-muted">No equipment registered for this site. Note readings in the work description instead.</p>;
  return (
    <section className="space-y-3">
      <p className="text-sm text-muted">Oil readings {stage} the work. Leave blank any test you did not do.</p>
      {job.equipment.map((e) => (
        <fieldset key={e.id} className="rounded-xl border border-border bg-surface p-3">
          <legend className="px-1 text-sm font-medium">{e.name}</legend>
          <div className="space-y-2">
            {params.map((p) => {
              const v = value[e.id]?.[p.code] ?? "";
              const verdict = evaluateValue(p, v || null);
              const last = e.last?.[p.code];
              return (
                <label key={p.code} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1"><span className="block text-sm">{p.name}</span><span className="block text-[11px] text-muted">{limitText(p)}{last != null && stage === "before" ? ` · last ${last}` : ""}</span></span>
                  <Input value={v} onChange={(ev) => onChange({ ...value, [e.id]: { ...(value[e.id] ?? {}), [p.code]: ev.target.value.replace(",", ".") } })} inputMode="decimal" className="h-11 w-24 text-right font-mono text-base" aria-label={`${e.name} ${p.name} ${stage}`} />
                  <span className={cn("w-16 text-[11px] font-medium", verdict && VERDICT_TEXT[verdict])}>{verdict ? VERDICT_LABEL[verdict] : p.unit}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
    </section>
  );
}

async function compress(file: File): Promise<{ name: string; dataUrl: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const { w, h } = fitWithin(img.naturalWidth, img.naturalHeight, 1280);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    c.getContext("2d")!.drawImage(img, 0, 0, w, h);
    let q = 0.72;
    let dataUrl = c.toDataURL("image/jpeg", q);
    while (dataUrl.length > 1_800_000 && q > 0.35) { q -= 0.12; dataUrl = c.toDataURL("image/jpeg", q); }
    return { name: file.name.replace(/\.[^.]+$/, "") + ".jpg", dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function PhotosStep({ photos, onChange }: { photos: Draft["photos"]; onChange: (p: Draft["photos"]) => void }) {
  const [busy, setBusy] = React.useState(false);
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const out = [...photos];
    for (const f of Array.from(files)) { if (out.length >= 8) break; try { out.push(await compress(f)); } catch { /* unreadable image */ } }
    onChange(out);
    setBusy(false);
  };
  return (
    <section className="space-y-3">
      <p className="text-sm text-muted">Up to 8 photos: the setup, gauges, sample bottles, anything unusual. They are shrunk on the phone before upload.</p>
      <div className="grid grid-cols-3 gap-2">
        {photos.map((p, i) => (
          <div key={i} className="relative">
            <img src={p.dataUrl} alt={`Photo ${i + 1}`} className="aspect-square w-full rounded-lg object-cover" />
            <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => onChange(photos.filter((_, j) => j !== i))} className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white"><Trash2 className="size-3.5" /></button>
          </div>
        ))}
        {photos.length < 8 && (
          <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-border text-xs text-muted">
            {busy ? <Loader2 className="size-6 animate-spin" /> : <Camera className="size-6" />}Add photo
            <input type="file" accept="image/*" capture="environment" multiple className="sr-only" onChange={(e) => { void add(e.target.files); e.target.value = ""; }} />
          </label>
        )}
      </div>
    </section>
  );
}

function SignaturePad({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const ref = React.useRef<HTMLCanvasElement>(null);
  const drawing = React.useRef(false);
  const dirty = React.useRef(false);
  React.useEffect(() => {
    const c = ref.current!;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio; c.height = c.offsetHeight * ratio;
    const ctx = c.getContext("2d")!;
    ctx.scale(ratio, ratio); ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#0E1726";
    if (value) { const img = new Image(); img.onload = () => ctx.drawImage(img, 0, 0, c.offsetWidth, c.offsetHeight); img.src = value; }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
  return (
    <div>
      <div className="mb-1 flex items-center justify-between"><span className="text-sm font-medium">Customer signature</span><Button type="button" variant="ghost" size="sm" onClick={() => { const c = ref.current!; c.getContext("2d")!.clearRect(0, 0, c.width, c.height); dirty.current = false; onChange(null); }}><Eraser /> Clear</Button></div>
      <canvas ref={ref} aria-label="Signature pad: sign with your finger" className="h-40 w-full touch-none rounded-xl border border-border bg-white"
        onPointerDown={(e) => { drawing.current = true; ref.current!.setPointerCapture(e.pointerId); const ctx = ref.current!.getContext("2d")!; const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y); }}
        onPointerMove={(e) => { if (!drawing.current) return; const ctx = ref.current!.getContext("2d")!; const [x, y] = pos(e); ctx.lineTo(x, y); ctx.stroke(); dirty.current = true; }}
        onPointerUp={() => { drawing.current = false; if (dirty.current) onChange(ref.current!.toDataURL("image/png")); }} />
      <p className="mt-1 text-[11px] text-muted">{value ? "Signed." : "Ask the site in-charge to sign with a finger."}</p>
    </div>
  );
}

function ExpensesEditor({ value, onChange }: { value: Draft["expenses"]; onChange: (v: Draft["expenses"]) => void }) {
  return (
    <fieldset className="space-y-2 rounded-xl border border-border bg-surface p-3">
      <legend className="px-1 text-sm font-medium">My expenses for this job</legend>
      {value.map((x, i) => (
        <div key={i} className="flex gap-1.5">
          <NativeSelect value={x.kind} onChange={(e) => onChange(value.map((y, j) => (j === i ? { ...y, kind: e.target.value } : y)))} className="w-28" aria-label={`Expense kind ${i + 1}`}>{Object.entries(EXPENSE_KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect>
          <Input value={x.description} onChange={(e) => onChange(value.map((y, j) => (j === i ? { ...y, description: e.target.value } : y)))} placeholder="Details" aria-label={`Expense details ${i + 1}`} />
          <Input value={x.amount} onChange={(e) => onChange(value.map((y, j) => (j === i ? { ...y, amount: e.target.value.replace(/[^\d.]/g, "") } : y)))} inputMode="decimal" placeholder="₹" className="w-20 text-right font-mono" aria-label={`Expense amount ${i + 1}`} />
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove expense" onClick={() => onChange(value.filter((_, j) => j !== i))}><Trash2 /></Button>
        </div>
      ))}
      <Button type="button" variant="ghost" size="sm" onClick={() => onChange([...value, { kind: "TRAVEL", description: "", amount: "" }])}><Plus /> Add expense</Button>
    </fieldset>
  );
}
