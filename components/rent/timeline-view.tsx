"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarSearch, ChevronLeft, ChevronRight, Loader2, MoveHorizontal } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { DocNo } from "@/components/ui/misc";
import { StatusPill } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { useAction } from "@/components/ui/use-action";
import { addDays, diffDays, daysInclusive } from "@/lib/dates";
import { findClashes, nextFreeDate, MACHINE_STATE_LABEL } from "@/lib/availability";
import { formatDate } from "@/lib/format";
import { contractAction } from "@/server/actions/rent";
import type { loadTimeline, TimelineBlock } from "@/server/queries/rent";
import { cn } from "@/lib/utils";

type Props = Awaited<ReturnType<typeof loadTimeline>> & { days: number; today: string };
const DAY_W = 26;
const ROW_H = 40;
const LABEL_W = 210;

const blockTone = (b: TimelineBlock) =>
  b.kind === "MAINTENANCE" ? "bg-danger-soft text-danger border-danger/40"
    : b.lineStatus === "DISPATCHED" ? "bg-accent-soft text-accent-text border-accent/50"
    : b.lineStatus === "RETURNED" ? "bg-surface-3 text-muted border-border"
    : "bg-info-soft text-info border-info/40";

export function TimelineView({ machines, blocks, allBlocks, from, to, days, today, canExtend, canBook }: Props) {
  const router = useRouter();
  const scroller = React.useRef<HTMLDivElement>(null);
  const [drag, setDrag] = React.useState<{ block: TimelineBlock; startX: number; delta: number } | null>(null);
  const [pending, setPending] = React.useState<{ block: TimelineBlock; newTo: string } | null>(null);
  const dates = React.useMemo(() => Array.from({ length: days }, (_, i) => addDays(from, i)), [from, days]);
  const go = (n: number) => router.push(`/rent/timeline?from=${addDays(from, n)}&days=${days}`);

  React.useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = Math.max(0, (diffDays(from, today) - 3) * DAY_W);
  }, [from, today]);

  React.useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => setDrag((d) => (d ? { ...d, delta: Math.round((e.clientX - d.startX) / DAY_W) } : d));
    const up = () => {
      setDrag((d) => {
        if (d && d.delta !== 0) {
          const newTo = addDays(d.block.to, d.delta);
          if (newTo > d.block.to) setPending({ block: d.block, newTo });
        }
        return null;
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
  }, [drag]);

  const x = (iso: string) => Math.max(0, diffDays(from, iso)) * DAY_W;
  const width = (a: string, b: string) => {
    const s = a < from ? from : a;
    const e = b > to ? to : b;
    return Math.max(1, daysInclusive(s, e)) * DAY_W - 2;
  };

  return (
    <>
      <PageHeader title="Bookings timeline" description="Every machine's contracts and maintenance on one calendar. Drag the right edge of a booking to extend it; clashes are checked before anything is saved." />
      <AvailabilityChecker machines={machines} blocks={allBlocks} today={today} canBook={canBook} />
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => go(-28)} aria-label="Four weeks back"><ChevronLeft /> 4 weeks</Button>
        <Button size="sm" variant="outline" onClick={() => router.push(`/rent/timeline?days=${days}`)}>Today</Button>
        <Button size="sm" variant="outline" onClick={() => go(28)} aria-label="Four weeks ahead">4 weeks <ChevronRight /></Button>
        <span className="font-mono text-xs text-muted">{formatDate(from)} – {formatDate(to)}</span>
        <div className="ml-auto flex flex-wrap items-center gap-3 text-xs text-muted">
          <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm border border-info/40 bg-info-soft" /> Booked</span>
          <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm border border-accent/50 bg-accent-soft" /> On site</span>
          <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm border border-border bg-surface-3" /> Returned</span>
          <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm border border-danger/40 bg-danger-soft" /> Maintenance</span>
          {canExtend && <span className="flex items-center gap-1"><MoveHorizontal className="size-3" /> drag to extend</span>}
        </div>
      </div>
      <div ref={scroller} className={cn("relative min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-surface", drag && "cursor-ew-resize select-none")} role="grid" aria-label="Bookings timeline">
        <div style={{ width: LABEL_W + days * DAY_W }} className="relative">
          {/* header */}
          <div className="sticky top-0 z-20 flex border-b border-border bg-surface-2" role="row">
            <div className="sticky left-0 z-30 flex h-12 shrink-0 items-end border-r border-border bg-surface-2 px-3 pb-1 text-xs font-medium text-muted" style={{ width: LABEL_W }}>Machine</div>
            {dates.map((dt) => {
              const dow = new Date(`${dt}T00:00:00Z`).getUTCDay();
              const first = dt.endsWith("-01");
              return (
                <div key={dt} role="columnheader" className={cn("relative flex h-12 shrink-0 flex-col items-center justify-end pb-1 text-[10px] text-muted", (dow === 0) && "bg-surface-3/50", dt === today && "font-semibold text-foreground")} style={{ width: DAY_W }}>
                  {(first || dt === from) && <span className="absolute left-1 top-1 whitespace-nowrap text-[10px] font-medium text-foreground">{new Date(`${dt}T00:00:00Z`).toLocaleString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" })}</span>}
                  <span>{"SMTWTFS"[dow]}</span><span className="font-mono">{dt.slice(8)}</span>
                </div>
              );
            })}
          </div>
          {/* rows */}
          {machines.map((m) => {
            const mine = blocks.filter((b) => b.machineId === m.id);
            return (
              <div key={m.id} role="row" className="relative flex border-b border-border" style={{ height: ROW_H }}>
                <div className="sticky left-0 z-10 flex shrink-0 flex-col justify-center border-r border-border bg-surface px-3" style={{ width: LABEL_W }}>
                  <Link href={`/rent/fleet?id=${m.id}`} className="truncate text-xs hover:underline"><DocNo className="font-semibold">{m.code}</DocNo> <span className="text-muted">{m.capacityLph ? `${(m.capacityLph / 1000).toLocaleString("en-IN")}k LPH` : ""}</span></Link>
                  <span className="truncate text-[10px] text-subtle">{MACHINE_STATE_LABEL[m.state]}{m.current ? ` · ${m.current.city}` : ""}</span>
                </div>
                <div className="relative flex-1">
                  {dates.map((dt, i) => new Date(`${dt}T00:00:00Z`).getUTCDay() === 0 ? <div key={dt} className="absolute inset-y-0 bg-surface-3/40" style={{ left: i * DAY_W, width: DAY_W }} aria-hidden /> : null)}
                  {today >= from && today <= to && <div className="absolute inset-y-0 z-[5] w-px bg-accent" style={{ left: x(today) + DAY_W / 2 }} aria-hidden />}
                  {mine.map((b) => {
                    const dragging = drag?.block.id === b.id;
                    const shownTo = dragging ? addDays(b.to, Math.max(0, drag.delta)) : b.to;
                    const clash = dragging && drag.delta > 0 ? findClashes(allBlocks, m.id, addDays(b.to, 1), shownTo, [b.id]).length > 0 : false;
                    if (shownTo < from || b.from > to) return null;
                    return (
                      <div key={b.id} title={`${b.label}\n${formatDate(b.from)} → ${formatDate(b.to)}`}
                        className={cn("absolute top-1.5 z-[6] flex h-7 items-center overflow-hidden rounded border text-[11px] font-medium", blockTone(b), clash && "border-danger bg-danger-soft text-danger ring-2 ring-danger/30")}
                        style={{ left: x(b.from) + 1, width: width(b.from, shownTo) }}>
                        {b.contractId ? <Link href={`/rent/contracts/${b.contractId}`} className="min-w-0 flex-1 truncate px-1.5 hover:underline">{b.label}</Link> : <span className="min-w-0 flex-1 truncate px-1.5">{b.label}</span>}
                        {canExtend && b.editable && (
                          <span role="slider" aria-label={`Extend ${b.label}`} aria-valuenow={diffDays(from, shownTo)} tabIndex={0}
                            onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); setPending({ block: b, newTo: addDays(b.to, 7) }); } }}
                            onPointerDown={(e) => { e.preventDefault(); setDrag({ block: b, startX: e.clientX, delta: 0 }); }}
                            className="flex h-full w-2.5 shrink-0 cursor-ew-resize items-center justify-center bg-black/5 hover:bg-black/15"><span className="h-3 w-px bg-current" /></span>
                        )}
                        {dragging && drag.delta > 0 && <span className="absolute -top-0 right-3 rounded bg-ink px-1 font-mono text-[10px] text-ink-foreground">+{drag.delta}d · {formatDate(shownTo)}</span>}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {machines.length === 0 && <p className="p-6 text-center text-sm text-muted">No active fleet machines. Add them on the fleet board.</p>}
        </div>
      </div>
      {pending && <ExtendDialog block={pending.block} newTo={pending.newTo} blocks={allBlocks} onClose={() => setPending(null)} />}
    </>
  );
}

function ExtendDialog({ block, newTo, blocks, onClose }: { block: TimelineBlock; newTo: string; blocks: Props["allBlocks"]; onClose: () => void }) {
  const { run, busy, errors } = useAction();
  const [date, setDate] = React.useState(newTo);
  const [reason, setReason] = React.useState("");
  const clash = date > block.to ? findClashes(blocks, block.machineId, addDays(block.to, 1), date, [block.id]) : [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Extend the rental" description={`${block.label}. An extension is recorded as an amendment; the original contract dates stay on record. All machines on the contract move together.`}>
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => contractAction(block.contractId!, { op: "extend", input: { newEndDate: date, reason } }), { success: `Extended to ${formatDate(date)}` }); if (r !== false) onClose(); }}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Current end"><Input value={formatDate(block.to)} disabled /></Field>
            <Field label="New end date" error={errors.newEndDate}><Input type="date" value={date} min={addDays(block.to, 1)} onChange={(e) => setDate(e.target.value)} /></Field>
          </div>
          {clash.length > 0 && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-xs text-danger">Clashes with {clash[0]!.label} from {formatDate(clash[0]!.fromDate)}. The latest you can extend to is {formatDate(addDays(clash[0]!.fromDate, -1))}.</p>}
          <Field label="Reason / PO amendment" required error={errors.reason}><Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="e.g. PO amendment 2 dated …" autoFocus /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy || clash.length > 0}>{busy && <Loader2 className="animate-spin" />}Extend</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AvailabilityChecker({ machines, blocks, today, canBook }: { machines: Props["machines"]; blocks: Props["allBlocks"]; today: string; canBook: boolean }) {
  const [open, setOpen] = React.useState(false);
  const [fromD, setFrom] = React.useState(addDays(today, 3));
  const [toD, setTo] = React.useState(addDays(today, 32));
  const [cap, setCap] = React.useState("");
  const len = toD >= fromD ? daysInclusive(fromD, toD) : 0;
  const caps = [...new Set(machines.map((m) => m.capacityLph).filter((c): c is number => !!c))].sort((a, b) => a - b);
  const results = machines.filter((m) => !cap || String(m.capacityLph) === cap).map((m) => {
    const clash = len ? findClashes(blocks, m.id, fromD, toD) : [];
    return { m, free: !clash.length, clash, next: clash.length ? nextFreeDate(blocks, m.id, fromD, len) : null };
  }).sort((a, b) => Number(b.free) - Number(a.free) || (a.next ?? "").localeCompare(b.next ?? ""));
  return (
    <div className="mb-3 rounded-lg border border-border bg-surface">
      <button type="button" className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-sm font-medium" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <CalendarSearch className="size-4 text-info" /> Check availability
        <span className="text-xs font-normal text-muted">Which machine is free for a period, or when the next one frees up</span>
        <ChevronRight className={cn("ml-auto size-4 transition-transform", open && "rotate-90")} />
      </button>
      {open && (
        <div className="border-t border-border p-3">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="From"><Input type="date" value={fromD} onChange={(e) => setFrom(e.target.value)} className="w-40" /></Field>
            <Field label="To"><Input type="date" value={toD} onChange={(e) => setTo(e.target.value)} className="w-40" /></Field>
            <Field label="Capacity"><select value={cap} onChange={(e) => setCap(e.target.value)} className="h-ctl rounded-md border border-border-strong bg-surface px-2 text-sm"><option value="">Any</option>{caps.map((c) => <option key={c} value={c}>{c.toLocaleString("en-IN")} LPH</option>)}</select></Field>
            <span className="pb-2 text-xs text-muted">{len} days</span>
          </div>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3" aria-live="polite">
            {results.map(({ m, free, clash, next }) => (
              <li key={m.id} className={cn("flex items-center gap-2 rounded-md border px-3 py-2 text-sm", free ? "border-success/40" : "border-border")}>
                <DocNo className="font-semibold">{m.code}</DocNo>
                <span className="min-w-0 flex-1 truncate text-xs text-muted">{m.name}</span>
                {free ? (
                  canBook ? <Link href={`/rent/contracts/new?machine=${m.id}&from=${fromD}&to=${toD}`} className="text-xs font-medium text-success hover:underline">Free · book</Link> : <StatusPill status="Available" />
                ) : (
                  <span className="text-right text-[11px] text-muted" title={clash.map((c) => c.label).join(", ")}>Busy · free from <b className="font-mono text-foreground">{formatDate(next!)}</b></span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
