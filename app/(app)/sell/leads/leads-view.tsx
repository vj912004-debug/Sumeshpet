"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Building2, CalendarClock, FilePlus2, KanbanSquare, List, Loader2, Mail, MessageSquare, Pencil, Phone, Plus, Target, UserPlus } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Dialog, DialogContent, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { EmptyState } from "@/components/ui/empty-state";
import { Timeline } from "@/components/ui/timeline";
import { NextBestActionBar, type NextAction } from "@/components/ui/next-action";
import { DocChainStrip } from "@/components/ui/doc-chain";
import { Attachments, DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { StateSelect } from "@/components/masters/state-select";
import { leadSchema, type LeadInput } from "@/lib/schemas/sell";
import { LEAD_SOURCES, LEAD_SOURCE_LABEL, LEAD_STAGES, LEAD_STAGE_LABEL, LOST_REASONS } from "@/lib/lead-score";
import { KIND_LABEL } from "@/lib/config";
import { statusLabel } from "@/lib/doc-status";
import { GST_STATES } from "@/lib/gstin";
import { formatDate, formatDateTime, formatINRCompact } from "@/lib/format";
import { addLeadActivityAction, createCustomerFromLeadAction, saveLeadAction, setLeadStageAction } from "@/server/actions/leads";
import type { AttachmentRow, LogRow } from "@/server/queries/record";
import { cn } from "@/lib/utils";

export type LeadRow = {
  id: string; docNo: string; docDate: string; stage: string; source: string; kind: string; customerId: string; customerName: string;
  companyName: string; contactName: string; phone: string; email: string; city: string; stateCode: string; requirement: string;
  estimatedValue: string; ownerId: string; ownerName: string; nextFollowUpAt: string | null; lostReason: string; score: number;
};
type Activity = { id: string; kind: string; note: string; at: string; who: string };
type DocLink = { id: string; type: string; no: string; status: string; total: string; href: string };

const StageBadge = ({ stage }: { stage: string }) => <Badge tone={stage === "WON" ? "success" : stage === "LOST" ? "danger" : stage === "QUOTED" ? "attention" : stage === "QUALIFIED" ? "info" : "neutral"}>{LEAD_STAGE_LABEL[stage]}</Badge>;
const ACTIVITY_LABEL: Record<string, string> = { CALL: "logged a call", EMAIL: "sent an email", MEETING: "had a meeting", WHATSAPP: "sent a WhatsApp", NOTE: "added a note", STAGE: "moved stage", FOLLOW_UP: "set a follow-up" };
const overdue = (iso: string | null) => !!iso && new Date(iso).getTime() < Date.now();

function ScoreDot({ score }: { score: number }) {
  const tone = score >= 70 ? "bg-success" : score >= 40 ? "bg-accent" : "bg-border-strong";
  return <span className="inline-flex items-center gap-1 font-mono text-xs text-muted" title="Lead score (0–100)"><span className={cn("size-2 rounded-full", tone)} />{score}</span>;
}

export function LeadsView(props: {
  leads: LeadRow[]; owners: { id: string; name: string }[]; customers: { id: string; name: string; code: string }[]; meId: string;
  canCreate: boolean; canEdit: boolean; canQuote: boolean; canCreateCustomer: boolean;
  activities: Activity[]; docs: DocLink[]; logs: LogRow[]; attachments: AttachmentRow[];
}) {
  const { leads, canCreate, canEdit } = props;
  const router = useRouter();
  const params = useSearchParams();
  const { selectedId, select } = useSplitSelection();
  const [mode, setMode] = React.useState<"board" | "list">("board");
  const [editing, setEditing] = React.useState<LeadRow | "new" | null>(params.get("new") === "1" && canCreate ? "new" : null);
  const [losing, setLosing] = React.useState<LeadRow | null>(null);
  const selected = leads.find((l) => l.id === selectedId) ?? null;

  const moveStage = async (lead: LeadRow, stage: string) => {
    if (lead.stage === stage) return;
    if (stage === "LOST") return setLosing(lead);
    const r = await setLeadStageAction(lead.id, stage);
    if (r.ok) toast.success(`${lead.companyName} → ${LEAD_STAGE_LABEL[stage]}`); else toast.error(r.error);
    router.refresh();
  };

  const columns = React.useMemo<ColumnDef<LeadRow, unknown>[]>(() => [
    { accessorKey: "docNo", header: "Lead", size: 140, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "companyName", header: "Company", cell: ({ row }) => <span className="truncate font-medium">{row.original.companyName}</span> },
    { accessorKey: "requirement", header: "Requirement", cell: ({ getValue }) => <span className="truncate text-muted">{String(getValue())}</span> },
    { accessorKey: "source", header: "Source", size: 110, cell: ({ getValue }) => LEAD_SOURCE_LABEL[String(getValue())] },
    { accessorKey: "estimatedValue", header: "Value", size: 130, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={String(getValue())} /> },
    { accessorKey: "score", header: "Score", size: 80, cell: ({ getValue }) => <ScoreDot score={Number(getValue())} /> },
    { accessorKey: "nextFollowUpAt", header: "Follow-up", size: 120, cell: ({ getValue }) => getValue() ? <span className={cn("font-mono text-xs", overdue(String(getValue())) && "text-danger")}>{formatDate(String(getValue()))}</span> : <span className="text-subtle">—</span> },
    { accessorKey: "stage", header: "Stage", size: 120, cell: ({ getValue }) => <StageBadge stage={String(getValue())} /> },
  ], []);

  const totals = LEAD_STAGES.map((s) => ({ s, items: leads.filter((l) => l.stage === s) }));

  return (
    <>
      <PageHeader
        title="Leads"
        description="Enquiries from IndiaMART, phone, website and referrals. Follow up, qualify, and turn them into quotations in one click."
        actions={<>
          <div className="flex rounded-md border border-border-strong p-0.5" role="radiogroup" aria-label="View">
            <Button size="sm" variant={mode === "board" ? "subtle" : "ghost"} role="radio" aria-checked={mode === "board"} onClick={() => setMode("board")}><KanbanSquare /> Board</Button>
            <Button size="sm" variant={mode === "list" ? "subtle" : "ghost"} role="radio" aria-checked={mode === "list"} onClick={() => setMode("list")}><List /> List</Button>
          </div>
          {canCreate && <Button variant="primary" onClick={() => setEditing("new")}><Plus /> New lead</Button>}
        </>}
      />
      <SplitView
        list={mode === "list" ? (
          <DataTable data={leads} columns={columns} getRowId={(l) => l.id} selectedId={selectedId} onSelect={(l) => select(l.id)} searchPlaceholder="Filter by company, requirement, lead no…" exportFileName="leads"
            emptyState={<EmptyState icon={Target} title="No leads yet" description="Log every enquiry here so nothing slips." />} />
        ) : (
          <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto pb-2" aria-label="Lead board">
            {totals.map(({ s, items }) => (
              <section key={s} aria-label={LEAD_STAGE_LABEL[s]}
                onDragOver={(e) => canEdit && e.preventDefault()}
                onDrop={(e) => { const id = e.dataTransfer.getData("text/lead"); const l = leads.find((x) => x.id === id); if (l) void moveStage(l, s); }}
                className="flex min-w-48 flex-1 flex-col rounded-lg border border-border bg-surface-2/60">
                <header className="flex items-center justify-between px-3 py-2 text-xs">
                  <span className="font-semibold uppercase tracking-wider text-muted">{LEAD_STAGE_LABEL[s]} <span className="font-mono text-subtle">{items.length}</span></span>
                  <span className="font-mono text-subtle">{formatINRCompact(items.reduce((t, l) => t + Number(l.estimatedValue), 0))}</span>
                </header>
                <ul className="flex min-h-16 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
                  {items.map((l) => (
                    <li key={l.id}>
                      <button type="button" draggable={canEdit} onDragStart={(e) => e.dataTransfer.setData("text/lead", l.id)} onClick={() => select(l.id)}
                        className={cn("w-full cursor-pointer rounded-md border bg-surface p-2.5 text-left text-sm shadow-xs transition-colors hover:border-border-strong", selectedId === l.id ? "border-foreground/60 bg-selected" : "border-border")}>
                        <div className="flex items-center justify-between gap-2"><span className="truncate font-medium">{l.companyName}</span><ScoreDot score={l.score} /></div>
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted">{l.requirement}</p>
                        <div className="mt-2 flex items-center justify-between text-xs">
                          <span className="font-mono text-subtle">{formatINRCompact(Number(l.estimatedValue))}</span>
                          {l.nextFollowUpAt && !["WON", "LOST"].includes(l.stage) && <span className={cn("flex items-center gap-1 font-mono", overdue(l.nextFollowUpAt) ? "text-danger" : "text-muted")}><CalendarClock className="size-3" />{formatDate(l.nextFollowUpAt)}</span>}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
        detailTitle={selected && <span className="flex items-center gap-2"><span className="font-mono text-xs text-muted">{selected.docNo}</span>{selected.companyName}</span>}
        detail={selected && <LeadDetail key={selected.id} lead={selected} {...props} onEdit={() => setEditing(selected)} onStage={(s) => void moveStage(selected, s)} />}
      />
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent title={editing === null || editing === "new" ? "New lead" : `Edit ${editing.docNo}`} className="max-w-2xl">
          {editing !== null && <LeadForm key={editing === "new" ? "new" : editing.id} lead={editing === "new" ? null : editing} owners={props.owners} customers={props.customers} meId={props.meId} onDone={(id) => { setEditing(null); if (id) select(id); router.refresh(); }} />}
        </DialogContent>
      </Dialog>
      <LostDialog lead={losing} onClose={() => { setLosing(null); router.refresh(); }} />
    </>
  );
}

function LeadDetail({ lead, canEdit, canQuote, canCreateCustomer, activities, docs, logs, attachments, onEdit, onStage }: {
  lead: LeadRow; canEdit: boolean; canQuote: boolean; canCreateCustomer: boolean; activities: Activity[]; docs: DocLink[]; logs: LogRow[]; attachments: AttachmentRow[];
  onEdit: () => void; onStage: (s: string) => void;
}) {
  const router = useRouter();
  const [custOpen, setCustOpen] = React.useState(false);
  const closed = lead.stage === "WON" || lead.stage === "LOST";
  const quoteHref = `/sell/quotations/new?lead=${lead.id}`;

  const actions: NextAction[] = [];
  if (!closed && canQuote && lead.customerId) actions.push({ label: "Create quotation", icon: FilePlus2, primary: true, onClick: () => router.push(quoteHref) });
  if (!closed && !lead.customerId && canCreateCustomer) actions.push({ label: "Create customer", icon: UserPlus, primary: true, onClick: () => setCustOpen(true) });
  if (!closed && lead.phone) actions.push({ label: "Call", icon: Phone, onClick: () => { window.location.href = `tel:${lead.phone}`; } });
  if (!closed && lead.phone) actions.push({ label: "WhatsApp", icon: MessageSquare, onClick: () => window.open(`https://wa.me/91${lead.phone.replace(/\D/g, "").slice(-10)}`, "_blank", "noopener") });

  return (
    <div className="space-y-5">
      <DocChainStrip nodes={[
        { type: "LEAD", docNo: lead.docNo, current: true, href: `/sell/leads?id=${lead.id}` },
        ...(docs.length ? docs.map((d) => ({ type: d.type, docNo: d.no, href: d.href })) : !closed && canQuote ? [{ type: "QTN", convertLabel: "Create quotation" }] : []),
      ]} onConvert={() => lead.customerId ? router.push(quoteHref) : setCustOpen(true)} />
      <NextBestActionBar actions={actions} hint={lead.customerId ? "Next step" : "Link a customer to quote"} />
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{LEAD_SOURCE_LABEL[lead.source]}</Badge><Badge>{KIND_LABEL[lead.kind]}</Badge><ScoreDot score={lead.score} />
        <div className="ml-auto flex items-center gap-2">
          {canEdit && (
            <NativeSelect aria-label="Stage" className="h-7 w-36 text-xs" value={lead.stage} onChange={(e) => onStage(e.target.value)}>
              {LEAD_STAGES.map((s) => <option key={s} value={s}>{LEAD_STAGE_LABEL[s]}</option>)}
            </NativeSelect>
          )}
          {canEdit && <Button size="sm" variant="outline" onClick={onEdit}><Pencil /> Edit</Button>}
        </div>
      </div>
      {lead.stage === "LOST" && lead.lostReason && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">Lost: {lead.lostReason}</p>}
      <Tabs defaultValue="activity">
        <TabsList><TabsTrigger value="activity">Activity</TabsTrigger><TabsTrigger value="details">Details</TabsTrigger><TabsTrigger value="files">Files ({attachments.length})</TabsTrigger><TabsTrigger value="history">History</TabsTrigger></TabsList>
        <TabsContent value="activity" className="space-y-4 pt-4">
          <p className="rounded-lg border border-border bg-surface-2 p-3 text-sm whitespace-pre-wrap">{lead.requirement}</p>
          {canEdit && !closed && <ActivityForm leadId={lead.id} />}
          {activities.length === 0 ? <p className="text-sm text-muted">No activity yet. Log the first call or email.</p> : (
            <Timeline events={activities.map((a) => ({ id: a.id, at: a.at, who: a.who, what: ACTIVITY_LABEL[a.kind] ?? a.kind.toLowerCase(), detail: a.note, tone: a.kind === "STAGE" ? "attention" : "neutral" }))} />
          )}
        </TabsContent>
        <TabsContent value="details" className="space-y-4 pt-4">
          <DL items={[
            ["Contact", lead.contactName || "—"],
            ["Phone", lead.phone ? <a key="p" href={`tel:${lead.phone}`} className="flex items-center gap-1 hover:underline"><Phone className="size-3" />{lead.phone}</a> : "—"],
            ["Email", lead.email ? <a key="e" href={`mailto:${lead.email}`} className="flex items-center gap-1 hover:underline"><Mail className="size-3" />{lead.email}</a> : "—"],
            ["Location", [lead.city, GST_STATES[lead.stateCode]].filter(Boolean).join(", ") || "—"],
            ["Estimated value", <Amount key="v" value={lead.estimatedValue} />],
            ["Owner", lead.ownerName || "—"],
            ["Received", formatDate(lead.docDate)],
            ["Next follow-up", lead.nextFollowUpAt ? <span key="f" className={overdue(lead.nextFollowUpAt) ? "text-danger" : ""}>{formatDateTime(lead.nextFollowUpAt)}</span> : "—"],
            ["Customer", lead.customerId ? <Link key="c" href={`/sell/customers?id=${lead.customerId}`} className="flex items-center gap-1 hover:underline"><Building2 className="size-3" />{lead.customerName}</Link> : "Not linked yet"],
          ]} />
          {docs.length > 0 && <div><SectionTitle>Documents</SectionTitle><ul className="divide-y divide-border rounded-lg border border-border">{docs.map((d) => <li key={d.id}><Link href={d.href} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2"><span className="font-mono text-xs">{d.no}</span><StatusPill status={statusLabel(d.type, d.status)} className="ml-auto" /><Amount value={d.total} className="w-28" /></Link></li>)}</ul></div>}
        </TabsContent>
        <TabsContent value="files" className="pt-4"><Attachments entity="Lead" entityId={lead.id} items={attachments} canEdit={canEdit} /></TabsContent>
        <TabsContent value="history" className="pt-4"><HistoryList logs={logs} /></TabsContent>
      </Tabs>
      <CreateCustomerDialog lead={custOpen ? lead : null} onClose={() => setCustOpen(false)} />
    </div>
  );
}

function ActivityForm({ leadId }: { leadId: string }) {
  const router = useRouter();
  const [kind, setKind] = React.useState("CALL");
  const [note, setNote] = React.useState("");
  const [follow, setFollow] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await addLeadActivityAction(leadId, { kind, note, nextFollowUpAt: follow ? new Date(follow).toISOString() : null });
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(follow ? "Logged · reminder set" : "Activity logged");
    setNote(""); setFollow("");
    router.refresh();
  };
  return (
    <form onSubmit={submit} className="space-y-2 rounded-lg border border-border p-3">
      <div className="flex gap-2">
        <NativeSelect aria-label="Activity type" className="w-36" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="CALL">Call</option><option value="EMAIL">Email</option><option value="WHATSAPP">WhatsApp</option><option value="MEETING">Meeting / visit</option><option value="NOTE">Note</option>
        </NativeSelect>
        <Input aria-label="Next follow-up" type="datetime-local" value={follow} onChange={(e) => setFollow(e.target.value)} className="flex-1 font-mono text-xs" title="Next follow-up (optional)" />
      </div>
      <Textarea aria-label="What happened?" rows={2} placeholder="What happened? e.g. Spoke to purchase head, wants 6000 LPH double stage, budget approved" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="flex items-center justify-between"><span className="text-xs text-subtle">A follow-up date creates a reminder for the lead owner.</span><Button size="sm" type="submit" variant="ink" disabled={busy || !note.trim()}>{busy && <Loader2 className="animate-spin" />} Log activity</Button></div>
    </form>
  );
}

function LeadForm({ lead, owners, customers, meId, onDone }: { lead: LeadRow | null; owners: { id: string; name: string }[]; customers: { id: string; name: string; code: string }[]; meId: string; onDone: (id?: string) => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const { register, handleSubmit, formState, setError } = useForm<LeadInput>({
    resolver: zodResolver(leadSchema) as never,
    defaultValues: lead ? { ...lead, nextFollowUpAt: lead.nextFollowUpAt?.slice(0, 16) ?? "", kind: lead.kind as LeadInput["kind"] } : { docDate: today, source: "INDIAMART", kind: "MACHINE", companyName: "", contactName: "", phone: "", email: "", city: "", stateCode: "", requirement: "", estimatedValue: "0", ownerId: owners.some((o) => o.id === meId) ? meId : "", customerId: "", nextFollowUpAt: "" },
  });
  const e = formState.errors;
  const submit = handleSubmit(async (v) => {
    const r = await saveLeadAction({ ...v, id: lead?.id, nextFollowUpAt: v.nextFollowUpAt ? new Date(v.nextFollowUpAt).toISOString() : null });
    if (!r.ok) { for (const [k, m] of Object.entries(r.fieldErrors ?? {})) setError(k as never, { message: m }); return void toast.error(r.error); }
    toast.success(lead ? "Lead updated" : "Lead created");
    onDone(r.data!.id);
  });
  return (
    <form onSubmit={submit} onKeyDown={(ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key === "s") { ev.preventDefault(); void submit(); } }} className="grid grid-cols-2 gap-3" noValidate>
      <Field label="Company" htmlFor="l-co" required error={e.companyName?.message}><Input id="l-co" autoFocus {...register("companyName")} /></Field>
      <Field label="Existing customer" htmlFor="l-cust" hint="Link if they already buy from you"><NativeSelect id="l-cust" {...register("customerId")}><option value="">— new prospect —</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect></Field>
      <Field label="Requirement" htmlFor="l-req" required error={e.requirement?.message} className="col-span-2"><Textarea id="l-req" rows={3} placeholder="e.g. 4000 LPH double stage trolley mounted filtration plant for 220 kV substation" {...register("requirement")} /></Field>
      <Field label="Source" htmlFor="l-src"><NativeSelect id="l-src" {...register("source")}>{LEAD_SOURCES.map((s) => <option key={s} value={s}>{LEAD_SOURCE_LABEL[s]}</option>)}</NativeSelect></Field>
      <Field label="Interested in" htmlFor="l-kind"><NativeSelect id="l-kind" {...register("kind")}><option value="MACHINE">Machine purchase</option><option value="SERVICE">Filtration service</option><option value="RENTAL">Machine on rent</option></NativeSelect></Field>
      <Field label="Contact person" htmlFor="l-cn"><Input id="l-cn" {...register("contactName")} /></Field>
      <Field label="Mobile" htmlFor="l-ph"><Input id="l-ph" inputMode="tel" {...register("phone")} /></Field>
      <Field label="Email" htmlFor="l-em" error={e.email?.message}><Input id="l-em" type="email" {...register("email")} /></Field>
      <Field label="City" htmlFor="l-city"><Input id="l-city" {...register("city")} /></Field>
      <Field label="State" htmlFor="l-st"><StateSelect id="l-st" {...register("stateCode")} /></Field>
      <Field label="Estimated value (₹)" htmlFor="l-val" error={e.estimatedValue?.message}><Input id="l-val" inputMode="decimal" className="font-mono" {...register("estimatedValue")} /></Field>
      <Field label="Received on" htmlFor="l-date" error={e.docDate?.message}><Input id="l-date" type="date" className="font-mono" {...register("docDate")} /></Field>
      <Field label="Owner" htmlFor="l-own"><NativeSelect id="l-own" {...register("ownerId")}><option value="">Unassigned</option>{owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</NativeSelect></Field>
      <Field label="Next follow-up" htmlFor="l-fu" className="col-span-2" hint="Creates a reminder notification"><Input id="l-fu" type="datetime-local" className="font-mono" {...register("nextFollowUpAt")} /></Field>
      <div className="col-span-2 flex items-center justify-end gap-2 pt-1">
        <span className="mr-auto text-xs text-subtle">Ctrl+S to save</span>
        <Button type="button" variant="ghost" onClick={() => onDone()}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={formState.isSubmitting}>{formState.isSubmitting && <Loader2 className="animate-spin" />} {lead ? "Save" : "Create lead"}</Button>
      </div>
    </form>
  );
}

function LostDialog({ lead, onClose }: { lead: LeadRow | null; onClose: () => void }) {
  const [reason, setReason] = React.useState(LOST_REASONS[0]!);
  const [detail, setDetail] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open={!!lead} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Mark lead as lost" description="The reason feeds the win/loss report.">
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault(); if (!lead) return; setBusy(true);
          const r = await setLeadStageAction(lead.id, "LOST", detail ? `${reason} — ${detail}` : reason);
          setBusy(false);
          if (r.ok) toast.success("Lead marked as lost"); else toast.error(r.error);
          onClose();
        }}>
          <Field label="Reason" htmlFor="lost-r"><NativeSelect id="lost-r" value={reason} onChange={(e) => setReason(e.target.value)}>{LOST_REASONS.map((r) => <option key={r}>{r}</option>)}</NativeSelect></Field>
          <Field label="Details (optional)" htmlFor="lost-d"><Input id="lost-d" value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="e.g. competitor quoted 8% lower" /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="danger" disabled={busy}>Mark lost</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CreateCustomerDialog({ lead, onClose }: { lead: LeadRow | null; onClose: () => void }) {
  const router = useRouter();
  const [v, setV] = React.useState({ line1: "", city: "", stateCode: "", pincode: "", gstin: "" });
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (lead) setV({ line1: "", city: lead.city, stateCode: lead.stateCode, pincode: "", gstin: "" }); }, [lead]);
  return (
    <Dialog open={!!lead} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Create customer from lead" description={lead ? `${lead.companyName} — name, contact, phone and email come from the lead.` : ""}>
        <form className="grid grid-cols-2 gap-3" onSubmit={async (e) => {
          e.preventDefault(); if (!lead) return; setBusy(true);
          const r = await createCustomerFromLeadAction(lead.id, v);
          setBusy(false);
          if (!r.ok) return void toast.error(r.error);
          toast.success("Customer created and linked", { action: { label: "Create quotation", onClick: () => router.push(`/sell/quotations/new?lead=${lead.id}`) } });
          onClose(); router.refresh();
        }}>
          <Field label="GSTIN" htmlFor="cl-g" className="col-span-2" hint="Optional; state is taken from it"><Input id="cl-g" className="font-mono uppercase" maxLength={15} value={v.gstin} onChange={(e) => { const g = e.target.value.toUpperCase(); setV((s) => ({ ...s, gstin: g, stateCode: /^\d{2}/.test(g) && GST_STATES[g.slice(0, 2)] ? g.slice(0, 2) : s.stateCode })); }} /></Field>
          <Field label="Address" htmlFor="cl-a" required className="col-span-2"><Input id="cl-a" value={v.line1} onChange={(e) => setV((s) => ({ ...s, line1: e.target.value }))} /></Field>
          <Field label="City" htmlFor="cl-c" required><Input id="cl-c" value={v.city} onChange={(e) => setV((s) => ({ ...s, city: e.target.value }))} /></Field>
          <Field label="Pincode" htmlFor="cl-p" required><Input id="cl-p" className="font-mono" maxLength={6} value={v.pincode} onChange={(e) => setV((s) => ({ ...s, pincode: e.target.value }))} /></Field>
          <Field label="State" htmlFor="cl-s" required className="col-span-2"><StateSelect id="cl-s" value={v.stateCode} onChange={(e) => setV((s) => ({ ...s, stateCode: e.target.value }))} /></Field>
          <div className="col-span-2 flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Create customer</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
