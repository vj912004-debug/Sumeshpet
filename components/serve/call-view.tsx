"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Ban, CalendarPlus, CheckCheck, ClipboardCheck, FileText, FlaskConical, MoreHorizontal, Phone, ReceiptText, ShieldCheck, Timer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { DocChainStrip, type ChainNode } from "@/components/ui/doc-chain";
import { NextBestActionBar, type NextAction } from "@/components/ui/next-action";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { Attachments, DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { useAction } from "@/components/ui/use-action";
import { ReasonDialog, VERDICT_TONE } from "./common";
import { ScheduleVisitDialog } from "./call-dialogs";
import { CALL_KIND_LABEL, CALL_SOURCE_LABEL, CALL_STATUS_LABEL, COVERAGE_LABEL, VISIT_STATUS_LABEL } from "@/lib/rent-serve";
import { PRIORITY_LABEL, SLA_LABEL, durationText, type Priority, type SlaState } from "@/lib/sla";
import { VERDICT_LABEL, type Verdict } from "@/lib/oil";
import { formatDate, formatDateTime } from "@/lib/format";
import { callAction, cancelVisitAction, verifySiteReportAction } from "@/server/actions/serve";
import type { CallDetail } from "@/server/queries/serve";
import { cn } from "@/lib/utils";

const SLA_TONE: Record<SlaState, string> = { MET: "text-success", MISSED: "text-danger", ON_TRACK: "text-foreground", AT_RISK: "text-accent-text", BREACHED: "text-danger" };

function SlaCard({ label, due, done, state }: { label: string; due: string; done: string | null; state: SlaState | null }) {
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t); }, []);
  const left = now == null ? null : new Date(due).getTime() - now;
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted"><Timer className="size-3.5" /> {label}</p>
      <p className={cn("mt-0.5 text-sm font-semibold", state && SLA_TONE[state])}>{state ? SLA_LABEL[state] : "—"}</p>
      <p className="text-xs text-muted">
        {done ? <>Done {formatDateTime(done)}</> : left == null ? <>Due {formatDateTime(due)}</> : left >= 0 ? <>{durationText(left)} left · due {formatDateTime(due)}</> : <>{durationText(left)} late · was due {formatDateTime(due)}</>}
      </p>
    </div>
  );
}

export function CallView({ data, compact = false }: { data: CallDetail; compact?: boolean }) {
  const router = useRouter();
  const { run, busy } = useAction();
  const [open, setOpen] = React.useState<null | "schedule" | "close" | "cancel">(null);
  const c = data.call;
  const p = data.perms;
  const live = ["OPEN", "SCHEDULED", "IN_PROGRESS", "COMPLETED"].includes(c.status);
  const openVisits = data.visits.filter((v) => ["PLANNED", "IN_PROGRESS"].includes(v.status));
  const toVerify = data.visits.find((v) => v.report?.status === "SUBMITTED");
  const chargeable = c.coverage === "CHARGEABLE";

  const nodes: ChainNode[] = data.chain.map((x) => ({ type: x.type, docNo: x.docNo, href: x.href, current: x.current, status: x.status }));
  if (chargeable && !data.quote && !data.invoice && live) nodes.push({ type: "QTN", convertLabel: "Create service quotation" });
  if (chargeable && !data.invoice && ["COMPLETED", "CLOSED"].includes(c.status)) nodes.push({ type: "TI", convertLabel: "Create service invoice" });

  const quote = () => run(() => callAction(c.id, { op: "quote" }), { success: "Service quotation drafted" }).then((r) => { if (r && r.docId) router.push(`/sell/quotations/${r.docId}/edit`); });
  const invoice = () => run(() => callAction(c.id, { op: "invoice" }), { success: "Service invoice drafted from the site report" }).then((r) => { if (r && r.docId) router.push(`/money/invoices/${r.docId}`); });
  const verify = (id: string) => run(() => verifySiteReportAction(id), { success: "Site report verified" });

  const actions: NextAction[] = [];
  let hint: string | undefined;
  if (c.status === "OPEN" && p.schedule) actions.push({ label: "Schedule a visit", icon: CalendarPlus, primary: true, onClick: () => setOpen("schedule") });
  if (c.status === "OPEN" && chargeable && !data.quote && p.quote) actions.push({ label: "Quote first", icon: FileText, onClick: () => void quote() });
  if (["SCHEDULED", "IN_PROGRESS"].includes(c.status)) hint = openVisits.length ? `Waiting for ${openVisits[0]!.lead}'s site report (${openVisits[0]!.docNo}, ${formatDate(openVisits[0]!.plannedDate)})` : undefined;
  if (toVerify && p.verify) actions.push({ label: `Verify ${toVerify.report!.docNo}`, icon: ClipboardCheck, primary: true, onClick: () => void verify(toVerify.report!.id) });
  if (c.status === "COMPLETED" && chargeable && !data.invoice && p.invoice) actions.push({ label: "Create service invoice", icon: ReceiptText, primary: !toVerify, onClick: () => void invoice() });
  if (c.status === "COMPLETED" && p.edit) actions.push({ label: "Close call", icon: CheckCheck, primary: !chargeable || !!data.invoice, onClick: () => setOpen("close") });
  if (["SCHEDULED", "IN_PROGRESS", "COMPLETED"].includes(c.status) && p.schedule && !openVisits.length) actions.push({ label: "Another visit", icon: CalendarPlus, onClick: () => setOpen("schedule") });
  if (c.status === "CLOSED") hint = data.invoice ? `Closed and billed on ${data.invoice.docNo}` : `Closed ${c.closedAt ? formatDateTime(c.closedAt) : ""} — ${COVERAGE_LABEL[c.coverage]?.toLowerCase()}, nothing to bill`;

  return (
    <div className="space-y-4">
      {!compact && (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2"><h1 className="font-mono text-lg font-semibold">{c.docNo}</h1><StatusPill status={CALL_STATUS_LABEL[c.status]!} /><StatusPill status={COVERAGE_LABEL[c.coverage]!} /></div>
            <p className="mt-0.5 text-sm"><Link href={`/sell/customers?id=${c.customerId}`} className="font-medium hover:underline">{c.customerName}</Link><span className="text-muted"> · {c.siteCity || c.siteLabel} · {CALL_KIND_LABEL[c.kind]}</span></p>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {compact && <><StatusPill status={CALL_STATUS_LABEL[c.status]!} /><StatusPill status={COVERAGE_LABEL[c.coverage]!} /></>}
        <Badge tone={c.priority === "CRITICAL" ? "danger" : c.priority === "HIGH" ? "attention" : "neutral"}>{PRIORITY_LABEL[c.priority as Priority]} priority</Badge>
        <span className="text-xs text-muted">via {CALL_SOURCE_LABEL[c.source]} · {formatDateTime(c.reportedAt)}</span>
        <div className="ml-auto">
          {(live && (p.edit || p.cancel)) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="icon-sm" aria-label="More actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent>
                {chargeable && !data.quote && p.quote && <DropdownMenuItem onSelect={() => void quote()}><FileText /> Create service quotation</DropdownMenuItem>}
                {p.edit && c.status === "OPEN" && <DropdownMenuItem onSelect={() => setOpen("close")}><CheckCheck /> Close without visit</DropdownMenuItem>}
                {c.equipment && <DropdownMenuItem onSelect={() => router.push(`/serve/lab?new=1&customer=${c.customerId}&equipment=${c.equipment!.id}&call=${c.id}`)}><FlaskConical /> Record lab report</DropdownMenuItem>}
                {p.cancel && ["OPEN", "SCHEDULED"].includes(c.status) && <><DropdownMenuSeparator /><DropdownMenuItem className="text-danger" onSelect={() => setOpen("cancel")}><Ban /> Cancel call</DropdownMenuItem></>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {nodes.length > 1 && <DocChainStrip nodes={nodes} onConvert={(t) => void (t === "QTN" ? quote() : invoice())} />}
      <NextBestActionBar actions={busy ? [] : actions} hint={hint} />
      {c.status === "CANCELLED" && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">Cancelled: {c.cancelledReason}</p>}
      {c.equipment?.oilVerdict === "FAIL" && <p className="flex items-center gap-2 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger"><AlertTriangle className="size-4" /> Oil alert on {c.equipment.name}: {c.equipment.oilAlert}</p>}

      {c.status !== "CANCELLED" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <SlaCard label="Response" due={c.responseDueAt} done={c.respondedAt} state={c.sla.response} />
          <SlaCard label="Resolution" due={c.resolutionDueAt} done={c.resolvedAt} state={c.sla.resolution} />
        </div>
      )}

      <Tabs defaultValue="overview">
        <TabsList className="overflow-x-auto">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="visits">Visits <span className="ml-1 font-mono text-subtle">{data.visits.length}</span></TabsTrigger>
          {data.history.length > 0 && <TabsTrigger value="history">Machine history</TabsTrigger>}
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="space-y-4 pt-3">
          <p className="whitespace-pre-line rounded-lg bg-surface-2 px-3 py-2 text-sm">{c.description}</p>
          <DL items={[
            ["Customer", c.customerName], ["Site", [c.siteLabel, c.siteCity].filter(Boolean).join(" · ") || "—"],
            ["Contact", c.contactName || c.reportedBy ? <span>{c.contactName || c.reportedBy}{c.contactPhone && <a className="ml-2 inline-flex items-center gap-1 text-info hover:underline" href={`tel:${c.contactPhone}`}><Phone className="size-3" />{c.contactPhone}</a>}</span> : "—"],
            ["Coverage", <span key="cov" className="inline-flex items-center gap-1">{c.coverage !== "CHARGEABLE" && <ShieldCheck className="size-3.5 text-success" />}{COVERAGE_LABEL[c.coverage]}{c.amc && <Link className="ml-1 font-mono text-xs text-info hover:underline" href={`/serve/amc?id=${c.amc.id}`}>{c.amc.docNo}</Link>}</span>],
            ["Equipment", c.equipment ? <Link className="text-info hover:underline" href={`/serve/equipment?id=${c.equipment.id}`}>{c.equipment.name}{c.equipment.serialNo ? ` · ${c.equipment.serialNo}` : ""}</Link> : c.rentalMachine ? <Link className="text-info hover:underline" href={`/rent/fleet?id=${c.rentalMachine.id}`}>Rental {c.rentalMachine.code} · {c.rentalMachine.name}</Link> : "—"],
            ["Warranty", c.equipment?.warrantyUntil ? `Until ${formatDate(c.equipment.warrantyUntil)}` : "—"],
            ["Last oil test", data.lastReading ? <span className={VERDICT_TONE[data.lastReading.verdict]}>{VERDICT_LABEL[data.lastReading.verdict as Verdict]} · {formatDate(data.lastReading.takenAt)}{data.lastReading.flags ? ` · ${data.lastReading.flags}` : ""}</span> : "—"],
            ["Resolution", c.resolution || "—"],
          ]} />
          {data.labs.length > 0 && (
            <div><SectionTitle>Lab reports</SectionTitle>
              <ul className="space-y-1 text-sm">{data.labs.map((l) => <li key={l.id}><Link className="font-mono text-xs text-info hover:underline" href={`/serve/lab?id=${l.id}`}>{l.docNo}</Link> <span className={cn("text-xs", VERDICT_TONE[l.verdict])}>{VERDICT_LABEL[l.verdict as Verdict]}</span></li>)}</ul>
            </div>
          )}
        </TabsContent>
        <TabsContent value="visits" className="pt-3">
          {data.visits.length === 0 ? <p className="text-sm text-muted">No visit scheduled yet.</p> : (
            <ul className="space-y-2">
              {data.visits.map((v) => (
                <li key={v.id} className="rounded-lg border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs">{v.docNo}</span><StatusPill status={VISIT_STATUS_LABEL[v.status]!} />
                    <span className="text-muted">{formatDate(v.plannedDate)}{v.plannedDays > 1 ? ` · ${v.plannedDays} days` : ""}</span>
                    {v.status === "PLANNED" && p.schedule && <Button variant="ghost" size="sm" className="ml-auto text-danger" onClick={() => void run(() => cancelVisitAction(v.id), { success: "Visit cancelled" })}><X /> Cancel visit</Button>}
                  </div>
                  <p className="mt-1">Lead: <span className="font-medium">{v.lead}</span>{v.crew.length > 0 && <span className="text-muted"> · with {v.crew.join(", ")}</span>}</p>
                  {v.instructions && <p className="text-xs text-muted">{v.instructions}</p>}
                  {v.kit.length > 0 && <p className="text-xs text-muted">Kit: {v.kit.map((k) => `${k.description} × ${k.qty}`).join(", ")}</p>}
                  {v.report && (
                    <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                      <Link className="font-mono text-info hover:underline" href={`/serve/site-reports?id=${v.report.id}`}>{v.report.docNo}</Link>
                      <StatusPill status={v.report.status === "VERIFIED" ? "Verified" : "Submitted"} /><span className="text-muted">{v.report.hours} h · {formatDateTime(v.report.completedAt)}</span>
                      {v.report.status === "SUBMITTED" && p.verify && <Button size="sm" variant="outline" onClick={() => void verify(v.report!.id)}><ClipboardCheck /> Verify</Button>}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
        <TabsContent value="history" className="pt-3">
          <ul className="divide-y divide-border text-sm">{data.history.map((h) => <li key={h.id} className="flex items-center gap-3 py-1.5"><Link className="font-mono text-xs text-info hover:underline" href={`/serve/calls?id=${h.id}`}>{h.docNo}</Link><span>{CALL_KIND_LABEL[h.kind]}</span><span className="text-muted">{formatDate(h.reportedAt)}</span><span className="ml-auto"><StatusPill status={CALL_STATUS_LABEL[h.status]!} /></span></li>)}</ul>
        </TabsContent>
        <TabsContent value="activity" className="space-y-4 pt-3">
          <Attachments entity="ServiceCall" entityId={c.id} items={data.extras.attachments} canEdit={p.edit} />
          <HistoryList logs={data.extras.logs} />
        </TabsContent>
      </Tabs>

      <ScheduleVisitDialog open={open === "schedule"} onOpenChange={(o) => setOpen(o ? "schedule" : null)} callId={c.id} callNo={c.docNo} kind={c.kind} city={c.siteCity} techs={data.techs} busy={data.busy} />
      <ReasonDialog open={open === "close"} onOpenChange={(o) => setOpen(o ? "close" : null)} title={`Close ${c.docNo}`} label="Resolution" description="What fixed the problem? This shows in the machine's complaint history." confirmLabel="Close call" busy={busy}
        onConfirm={async (t) => (await run(() => callAction(c.id, { op: "close", resolution: t }), { success: "Call closed" })) !== false} />
      <ReasonDialog open={open === "cancel"} onOpenChange={(o) => setOpen(o ? "cancel" : null)} title={`Cancel ${c.docNo}`} confirmLabel="Cancel call" danger busy={busy}
        onConfirm={async (t) => (await run(() => callAction(c.id, { op: "cancel", reason: t }), { success: "Call cancelled" })) !== false} />
    </div>
  );
}
