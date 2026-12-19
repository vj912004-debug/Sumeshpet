"use client";
import * as React from "react";
import Link from "next/link";
import { AlertTriangle, CalendarPlus, ExternalLink, FileSignature, Gauge, Pencil, Plus, Power, Printer, QrCode, Search, Tags, Truck, Wrench } from "lucide-react";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { Input } from "@/components/ui/input";
import { DocNo } from "@/components/ui/misc";
import { EmptyState } from "@/components/ui/empty-state";
import { NextBestActionBar, type NextAction } from "@/components/ui/next-action";
import { Dialog, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { Attachments, DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { useAction } from "@/components/ui/use-action";
import { MachineDialog, RateCardsSheet, MaintenanceDialog, CloseJobDialog } from "./fleet-dialogs";
import { MACHINE_STATE_LABEL, type MachineState } from "@/lib/availability";
import { MAINT_KIND_LABEL, CONTRACT_LINE_LABEL } from "@/lib/rent-serve";
import { formatDate, formatINR } from "@/lib/format";
import { setMachineActiveAction } from "@/server/actions/rent";
import type { FleetRow, loadMachine, loadFleet } from "@/server/queries/rent";
import { cn } from "@/lib/utils";

type Detail = NonNullable<Awaited<ReturnType<typeof loadMachine>>> & { qrSvg: string; qrUrl: string };
type Props = Awaited<ReturnType<typeof loadFleet>> & { detail: Detail | null; perms: { create: boolean; edit: boolean; contract: boolean } };

const FILTERS: { key: string; label: string; match: (m: FleetRow) => boolean; tone?: string }[] = [
  { key: "all", label: "All", match: (m) => m.isActive },
  { key: "AVAILABLE", label: "Available", match: (m) => m.state === "AVAILABLE" },
  { key: "RESERVED", label: "Reserved", match: (m) => m.state === "RESERVED" },
  { key: "ON_RENT", label: "On rent", match: (m) => m.state === "ON_RENT" || m.state === "IN_TRANSIT" },
  { key: "MAINTENANCE", label: "Maintenance", match: (m) => m.state === "MAINTENANCE" },
  { key: "idle", label: "Idle 30+ days", match: (m) => m.idle, tone: "attention" },
  { key: "overdue", label: "Return overdue", match: (m) => !!m.current?.overdue, tone: "danger" },
  { key: "retired", label: "Retired", match: (m) => !m.isActive },
];

const STATE_BAR: Record<MachineState, string> = { AVAILABLE: "bg-success", RESERVED: "bg-info", ON_RENT: "bg-accent", IN_TRANSIT: "bg-info", MAINTENANCE: "bg-danger", RETIRED: "bg-border-strong" };

function UtilBar({ pct }: { pct: number }) {
  return (
    <div className="flex items-center gap-2" title={`${pct}% of the last 90 days on rent`}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3"><div className={cn("h-full rounded-full", pct >= 70 ? "bg-success" : pct >= 40 ? "bg-accent" : "bg-danger")} style={{ width: `${pct}%` }} /></div>
      <span className="w-9 text-right font-mono text-[11px] text-muted">{pct}%</span>
    </div>
  );
}

function MachineCard({ m, selected, onSelect }: { m: FleetRow; selected: boolean; onSelect: () => void }) {
  return (
    <button type="button" onClick={onSelect} aria-pressed={selected} data-testid={`machine-${m.code}`}
      className={cn("relative flex flex-col gap-2 overflow-hidden rounded-lg border bg-surface p-3 pl-4 text-left transition-colors hover:border-border-strong focus-visible:outline-2", selected ? "border-foreground/60 bg-selected" : "border-border")}>
      <span className={cn("absolute inset-y-0 left-0 w-1", STATE_BAR[m.state])} aria-hidden />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0"><DocNo className="text-sm font-semibold">{m.code}</DocNo><p className="truncate text-xs text-muted">{m.name}</p></div>
        <StatusPill status={MACHINE_STATE_LABEL[m.state]} />
      </div>
      <div className="min-h-9 text-xs">
        {m.current ? (
          <p className="truncate"><span className="font-medium">{m.current.customerName}</span><span className="text-muted"> · {m.current.city}</span><br /><span className={cn("text-muted", m.current.overdue && "font-medium text-danger")}>{m.current.overdue ? "Return overdue since " : "Until "}{formatDate(m.current.until)}</span></p>
        ) : m.openJob ? (
          <p className="text-muted"><Wrench className="mr-1 inline size-3" />{MAINT_KIND_LABEL[m.openJob.kind]} till {formatDate(m.openJob.to)}</p>
        ) : m.next ? (
          <p className="truncate text-muted">Next: {m.next.kind === "MAINTENANCE" ? "maintenance" : m.next.label.split(" · ")[1] ?? m.next.label} from {formatDate(m.next.from)}</p>
        ) : (
          <p className={cn("text-muted", m.idle && "font-medium text-accent-text")}>{m.idle ? <><AlertTriangle className="mr-1 inline size-3" />Idle {m.idleDays} days</> : m.isActive ? "Free — no bookings" : "Retired"}</p>
        )}
      </div>
      <UtilBar pct={m.util90} />
    </button>
  );
}

export function FleetView({ rows, items, detail, perms }: Props) {
  const { selectedId, select } = useSplitSelection();
  const [filter, setFilter] = React.useState("all");
  const [q, setQ] = React.useState("");
  const [editing, setEditing] = React.useState<FleetRow | "new" | null>(null);
  const [rates, setRates] = React.useState(false);
  const f = FILTERS.find((x) => x.key === filter)!;
  const ql = q.trim().toLowerCase();
  const shown = rows.filter((m) => f.match(m) && (!ql || `${m.code} ${m.name} ${m.serialNo} ${m.current?.customerName ?? ""} ${m.location}`.toLowerCase().includes(ql)));
  const onRent = rows.filter((m) => m.state === "ON_RENT" || m.state === "IN_TRANSIT").length;
  const active = rows.filter((m) => m.isActive).length;

  return (
    <>
      <PageHeader title="Fleet board" description={`${onRent} of ${active} machines on rent. Status updates live from bookings, challans and maintenance.`}
        actions={<>
          <Dialog open={rates} onOpenChange={setRates}><Button variant="outline" onClick={() => setRates(true)}><Tags /> Rate cards</Button><RateCardsSheet items={items} canEdit={perms.edit} /></Dialog>
          {perms.create && <Button variant="primary" onClick={() => setEditing("new")}><Plus /> Add machine</Button>}
        </>} />
      <SplitView
        list={
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center gap-2 pb-3">
              <div className="relative w-56"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tag, serial, customer…" className="pl-8" aria-label="Filter machines" /></div>
              <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Machine status">
                {FILTERS.map((x) => {
                  const n = rows.filter(x.match).length;
                  if (!n && !["all", "AVAILABLE", "ON_RENT"].includes(x.key)) return null;
                  return <button key={x.key} type="button" role="radio" aria-checked={filter === x.key} onClick={() => setFilter(x.key)}
                    className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs", filter === x.key ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted hover:bg-surface-2", x.tone === "danger" && n && "text-danger", x.tone === "attention" && n && "text-accent-text")}>{x.label} <span className="font-mono text-subtle">{n}</span></button>;
                })}
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {rows.length === 0 ? (
                <EmptyState icon={Truck} title="No fleet machines yet" description="Add each rental plant with its asset tag and serial number. Every machine gets a QR sticker and appears on the bookings timeline." actions={perms.create ? <Button variant="primary" onClick={() => setEditing("new")}><Plus /> Add machine</Button> : undefined} />
              ) : shown.length === 0 ? (
                <p className="p-6 text-center text-sm text-muted">No machines match this filter.</p>
              ) : (
                <div className={cn("grid gap-3 pb-2", selectedId ? "grid-cols-[repeat(auto-fill,minmax(220px,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(250px,1fr))]")}>
                  {shown.map((m) => <MachineCard key={m.id} m={m} selected={m.id === selectedId} onSelect={() => select(m.id)} />)}
                </div>
              )}
            </div>
          </div>
        }
        detailTitle={detail && <span className="flex items-center gap-2"><DocNo>{detail.machine.code}</DocNo><span className="truncate font-normal text-muted">{detail.machine.name}</span></span>}
        detail={detail && detail.machine.id === selectedId ? <MachineDetail key={detail.machine.id} d={detail} perms={perms} onEdit={() => setEditing(detail.machine)} /> : null}
      />
      {editing && <MachineDialog open onOpenChange={(o) => !o && setEditing(null)} machine={editing === "new" ? null : editing} items={items} canSeeCost={detail?.canSeeCost ?? rows.some((r) => r.purchaseCost !== null) ?? false} onSaved={(id) => select(id)} />}
    </>
  );
}

function MachineDetail({ d, perms, onEdit }: { d: Detail; perms: Props["perms"]; onEdit: () => void }) {
  const m = d.machine;
  const [maint, setMaint] = React.useState(false);
  const [closing, setClosing] = React.useState<{ id: string; docNo: string } | null>(null);
  const { run, busy } = useAction();
  const openJob = d.jobs.find((j) => j.status === "OPEN");

  const actions: NextAction[] = [];
  if (m.current) actions.push({ label: `Open ${m.current.docNo}`, icon: FileSignature, primary: true, onClick: () => { window.location.href = `/rent/contracts/${m.current!.contractId}`; } });
  if (openJob && perms.edit) actions.push({ label: `Close ${openJob.docNo}`, icon: Wrench, primary: !m.current, onClick: () => setClosing(openJob) });
  if (m.state === "AVAILABLE" && perms.contract) actions.push({ label: "Book on a new contract", icon: CalendarPlus, primary: true, onClick: () => { window.location.href = `/rent/contracts/new?machine=${m.id}`; } });
  if (!openJob && perms.edit && m.isActive) actions.push({ label: "Maintenance", icon: Wrench, onClick: () => setMaint(true) });
  const hint = m.current?.overdue ? "Return is overdue — call the customer or extend the contract" : m.idle ? `Idle for ${m.idleDays} days — offer it to open rental enquiries` : m.state === "RESERVED" && m.next ? `Booked from ${formatDate(m.next.from)}` : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={MACHINE_STATE_LABEL[m.state]} />
        <span className="text-xs text-muted">{m.location}</span>
        {m.idle && <Badge tone="attention">Idle {m.idleDays} days</Badge>}
        <div className="ml-auto flex gap-1">
          {perms.edit && <Button size="sm" variant="ghost" onClick={onEdit}><Pencil /> Edit</Button>}
          {perms.edit && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => setMachineActiveAction(m.id, !m.isActive), { success: m.isActive ? `${m.code} retired` : `${m.code} back in the fleet` })}><Power /> {m.isActive ? "Retire" : "Reactivate"}</Button>}
        </div>
      </div>
      <NextBestActionBar actions={actions} hint={hint} />
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="bookings">Bookings</TabsTrigger>
          <TabsTrigger value="maintenance">Maintenance <span className="ml-1 font-mono text-subtle">{d.jobs.length}</span></TabsTrigger>
          <TabsTrigger value="history">Rentals <span className="ml-1 font-mono text-subtle">{d.history.length}</span></TabsTrigger>
          <TabsTrigger value="qr"><QrCode className="mr-1 inline size-3.5" />QR</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="space-y-4 pt-4">
          {m.current && (
            <div className="rounded-lg border border-border bg-surface-2 p-3 text-sm">
              <p className="text-xs text-muted">On rent with</p>
              <p className="font-medium">{m.current.customerName} · {m.current.city}</p>
              <p className={cn("text-xs", m.current.overdue ? "font-medium text-danger" : "text-muted")}>Contract <Link href={`/rent/contracts/${m.current.contractId}`} className="font-mono text-info hover:underline">{m.current.docNo}</Link> · {m.current.overdue ? "overdue since" : "until"} {formatDate(m.current.until)}</p>
            </div>
          )}
          <DL items={[
            ["Serial no.", <DocNo key="s">{m.serialNo}</DocNo>],
            ["Rental item", m.itemName ?? "—"],
            ["Capacity", m.capacityLph ? `${m.capacityLph.toLocaleString("en-IN")} LPH · ${m.stages === 2 ? "double" : "single"} stage` : "—"],
            ["Mounting", m.mounting ? m.mounting.charAt(0) + m.mounting.slice(1).toLowerCase() : "—"],
            ["Year", m.yearOfMfg ?? "—"],
            ["Hour meter", <span key="h" className="font-mono">{Number(m.hourMeter).toLocaleString("en-IN")} h</span>],
            ["Rate (month)", m.monthRate ? formatINR(m.monthRate, 0) : "No rate card"],
            ["Billed revenue", formatINR(d.revenue, 0)],
            ...(d.canSeeCost && m.purchaseCost !== null ? [["Purchase cost", formatINR(m.purchaseCost, 0)] as [string, React.ReactNode], ["Payback so far", Number(m.purchaseCost) > 0 ? `${Math.round((Number(d.revenue) / Number(m.purchaseCost)) * 100)}%` : "—"] as [string, React.ReactNode]] : []),
          ]} />
          <div><SectionTitle><Gauge className="mr-1 inline size-3.5" />Utilisation, last 90 days</SectionTitle><UtilBar pct={m.util90} /></div>
          {m.notes && <p className="whitespace-pre-line text-sm text-muted">{m.notes}</p>}
        </TabsContent>
        <TabsContent value="bookings" className="pt-4">
          {d.bookings.length === 0 ? <p className="text-sm text-muted">No bookings in the last 4 months or ahead.</p> : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {d.bookings.map((b) => (
                <li key={b.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className={cn("size-2 shrink-0 rounded-full", b.kind === "MAINTENANCE" ? "bg-danger" : "bg-accent")} aria-hidden />
                  <span className="w-44 shrink-0 font-mono text-xs">{formatDate(b.from)} → {formatDate(b.to)}</span>
                  <span className="min-w-0 flex-1 truncate">{b.contractId ? <Link className="hover:underline" href={`/rent/contracts/${b.contractId}`}>{b.label}</Link> : b.label}</span>
                </li>
              ))}
            </ul>
          )}
          <Link href="/rent/timeline" className="mt-2 inline-flex items-center gap-1 text-xs text-info hover:underline">See the timeline <ExternalLink className="size-3" /></Link>
        </TabsContent>
        <TabsContent value="maintenance" className="space-y-2 pt-4">
          {perms.edit && !openJob && m.isActive && <Button size="sm" onClick={() => setMaint(true)}><Wrench /> Open maintenance job</Button>}
          {d.jobs.length === 0 ? <p className="text-sm text-muted">No maintenance recorded.</p> : d.jobs.map((j) => (
            <div key={j.id} className="rounded-lg border border-border p-3 text-sm">
              <div className="flex items-center gap-2"><DocNo className="font-semibold">{j.docNo}</DocNo><span className="text-muted">{MAINT_KIND_LABEL[j.kind]}{j.atSite ? " · at site" : ""}</span><StatusPill className="ml-auto" status={j.status === "OPEN" ? "Open" : j.status === "DONE" ? "Done" : "Cancelled"} /></div>
              <p className="mt-1 font-mono text-xs text-muted">{formatDate(j.from)} → {formatDate(j.to)}{j.cost !== null && Number(j.cost) > 0 ? ` · cost ${formatINR(j.cost, 0)}` : ""}</p>
              <p className="mt-1">{j.description}</p>
              {j.workDone && <p className="mt-1 text-muted">Done: {j.workDone}</p>}
              {j.status === "OPEN" && perms.edit && <Button size="sm" className="mt-2" onClick={() => setClosing(j)}>Close job</Button>}
            </div>
          ))}
        </TabsContent>
        <TabsContent value="history" className="pt-4">
          {d.history.length === 0 ? <p className="text-sm text-muted">Never rented yet.</p> : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {d.history.map((h) => (
                <li key={h.lineId} className="grid grid-cols-[1fr_auto] gap-x-3 px-3 py-2 text-sm">
                  <span className="truncate"><Link href={`/rent/contracts/${h.contractId}`} className="font-mono text-xs text-info hover:underline">{h.docNo}</Link> · {h.customerName} <span className="text-muted">· {h.city}</span></span>
                  <span className="text-xs text-muted">{CONTRACT_LINE_LABEL[h.status]}</span>
                  <span className="font-mono text-xs text-muted">{formatDate(h.from)} → {formatDate(h.to)}</span>
                  <Amount value={h.rate} className="text-xs" />
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
        <TabsContent value="qr" className="pt-4">
          <div className="flex flex-col items-center gap-3 rounded-lg border border-border p-4" id="qr-sticker">
            <div className="w-44 [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: d.qrSvg }} />
            <div className="text-center"><DocNo className="text-base font-semibold">{m.code}</DocNo><p className="text-xs text-muted">Sumesh Petroleum · scan to report a problem</p></div>
            <p className="break-all text-center font-mono text-[10px] text-subtle">{d.qrUrl}</p>
            <Button size="sm" variant="outline" onClick={() => { const w = window.open("", "_blank", "width=420,height=560"); if (!w) return; w.document.write(`<html><head><title>${m.code}</title></head><body style="font-family:sans-serif;text-align:center;padding:24px">${document.getElementById("qr-sticker")!.innerHTML.replace(/<button[\s\S]*<\/button>/, "")}</body></html>`); w.document.close(); w.print(); }}><Printer /> Print sticker</Button>
          </div>
        </TabsContent>
        <TabsContent value="activity" className="space-y-4 pt-4">
          <SectionTitle>Attachments</SectionTitle>
          <Attachments entity="RentalMachine" entityId={m.id} items={d.attachments} canEdit={perms.edit} />
          <SectionTitle>History</SectionTitle>
          <HistoryList logs={d.logs} />
        </TabsContent>
      </Tabs>
      {maint && <MaintenanceDialog open onOpenChange={setMaint} machine={m} />}
      {closing && <CloseJobDialog open onOpenChange={(o) => !o && setClosing(null)} job={closing} canSeeCost={d.jobs.some((j) => j.cost !== null) || d.canSeeCost} />}
    </div>
  );
}
