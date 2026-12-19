"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Loader2, Pencil, Plus, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shell/split-view";
import { Dialog, DialogContent, Switch } from "@/components/ui/overlay";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { useAction } from "@/components/ui/use-action";
import { useForm } from "./common";
import { addDays, todayIst } from "@/lib/dates";
import { formatDate, formatDateTime } from "@/lib/format";
import { CALL_KIND_LABEL } from "@/lib/rent-serve";
import { PRIORITY_LABEL, type Priority } from "@/lib/sla";
import { SKILLS, SKILL_LABEL } from "@/lib/tech-suggest";
import { saveTechnicianAction, setTechnicianActiveAction } from "@/server/actions/serve";
import type { ScheduleData, TechRow } from "@/server/queries/serve";
import { cn } from "@/lib/utils";

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

export function ScheduleView({ data }: { data: ScheduleData }) {
  const router = useRouter();
  const today = todayIst();
  const [edit, setEdit] = React.useState<TechRow | "new" | null>(null);
  const days = Array.from({ length: data.days }, (_, i) => addDays(data.from, i));
  const active = data.techs.filter((t) => t.isActive);
  const go = (from: string) => router.push(`/serve/schedule?from=${from}`);
  const load = (techId: string) => days.filter((day) => data.visits.some((v) => v.techIds.includes(techId) && v.from <= day && v.to >= day)).length;

  return (
    <>
      <PageHeader title="Technician schedule" description="Who is where for the next two weeks. Open a call to schedule it — suggestions pick free technicians with the right skill."
        actions={data.canEdit ? <Button variant="outline" onClick={() => setEdit("new")}><Plus /> Add technician</Button> : undefined} />
      <div className="grid gap-4 p-4 lg:grid-cols-[1fr_300px]">
        <section className="min-w-0 rounded-lg border border-border bg-surface">
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Button variant="ghost" size="icon-sm" aria-label="Previous week" onClick={() => go(addDays(data.from, -7))}><ChevronLeft /></Button>
            <Button variant="outline" size="sm" onClick={() => go(addDays(today, -((dow(today) + 6) % 7)))}>This week</Button>
            <Button variant="ghost" size="icon-sm" aria-label="Next week" onClick={() => go(addDays(data.from, 7))}><ChevronRight /></Button>
            <span className="ml-1 text-sm font-medium">{formatDate(data.from)} – {formatDate(data.to)}</span>
          </div>
          {active.length === 0 ? (
            <EmptyState icon={UserRound} title="No technicians yet" description="Add your service technicians with their skills and base city to start scheduling." actions={data.canEdit ? <Button variant="primary" onClick={() => setEdit("new")}><Plus /> Add technician</Button> : undefined} />
          ) : (
            <div className="overflow-x-auto">
              <div className="grid min-w-[820px]" style={{ gridTemplateColumns: `180px repeat(${data.days}, minmax(40px, 1fr))` }} role="grid" aria-label="Technician schedule">
                <div className="sticky left-0 z-10 border-b border-border bg-surface px-3 py-1.5 text-xs font-medium text-muted" role="columnheader">Technician</div>
                {days.map((day) => (
                  <div key={day} role="columnheader" className={cn("border-b border-l border-border px-1 py-1.5 text-center text-[11px]", day === today && "bg-accent-soft/50 font-semibold", dow(day) === 0 && "bg-surface-2/70")}>
                    <span className="block text-muted">{DOW[dow(day)]}</span><span className="font-mono">{day.slice(8)}</span>
                  </div>
                ))}
                {active.map((t) => {
                  const mine = data.visits.filter((v) => v.techIds.includes(t.id));
                  return (
                    <React.Fragment key={t.id}>
                      <div className="sticky left-0 z-10 flex items-center justify-between gap-1 border-b border-border bg-surface px-3 py-2" role="rowheader">
                        <span className="min-w-0"><span className="block truncate text-sm font-medium">{t.name}</span><span className="block truncate text-[11px] text-muted">{t.baseCity} · {load(t.id)}/{data.days} days booked</span></span>
                        {data.canEdit && <Button variant="ghost" size="icon-sm" aria-label={`Edit ${t.name}`} onClick={() => setEdit(t)}><Pencil /></Button>}
                      </div>
                      <div className="relative border-b border-border" style={{ gridColumn: `span ${data.days}` }} role="gridcell">
                        <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${data.days}, minmax(40px, 1fr))` }} aria-hidden>
                          {days.map((day) => <div key={day} className={cn("border-l border-border", day === today && "bg-accent-soft/30", dow(day) === 0 && "bg-surface-2/60")} />)}
                        </div>
                        <div className="relative grid gap-0.5 py-1" style={{ gridTemplateColumns: `repeat(${data.days}, minmax(40px, 1fr))` }}>
                          {mine.map((v) => {
                            const start = Math.max(0, days.indexOf(v.from < data.from ? data.from : v.from));
                            const end = days.indexOf(v.to > data.to ? data.to : v.to);
                            const lead = v.leadId === t.id;
                            return (
                              <Link key={v.id} href={`/serve/calls?id=${v.call.id}`} title={`${v.docNo} · ${v.call.customerName} · ${CALL_KIND_LABEL[v.call.kind]}`}
                                style={{ gridColumn: `${start + 1} / ${end + 2}` }}
                                className={cn("mx-0.5 truncate rounded px-1.5 py-1 text-[11px] leading-tight", v.status === "IN_PROGRESS" ? "bg-info text-white" : v.status === "SUBMITTED" || v.status === "VERIFIED" ? "bg-success-soft text-success" : lead ? "bg-ink text-ink-foreground" : "border border-ink/40 bg-surface text-foreground")}>
                                {v.call.customerName.replace(/^Demo /, "")}{v.call.siteCity ? ` · ${v.call.siteCity}` : ""}
                              </Link>
                            );
                          })}
                          {mine.length === 0 && <span className="col-span-full py-1.5 text-center text-[11px] text-subtle">Free all fortnight</span>}
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          )}
          <p className="flex flex-wrap gap-3 border-t border-border px-3 py-2 text-[11px] text-muted">
            <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm bg-ink" /> Lead</span>
            <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm border border-ink/40" /> Crew</span>
            <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm bg-info" /> On site</span>
            <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm bg-success-soft" /> Report filed</span>
          </p>
        </section>
        <aside className="space-y-4">
          <section className="rounded-lg border border-border bg-surface">
            <h2 className="flex items-center justify-between border-b border-border px-3 py-2 text-sm font-semibold">To schedule <Badge>{data.unscheduled.length}</Badge></h2>
            {data.unscheduled.length === 0 ? <p className="px-3 py-4 text-sm text-muted">Every open call has a visit. Nice.</p> : (
              <ul className="max-h-[60vh] divide-y divide-border overflow-y-auto">
                {data.unscheduled.map((c) => {
                  const late = new Date(c.responseDueAt).getTime() < Date.now();
                  return (
                    <li key={c.id}>
                      <Link href={`/serve/calls?id=${c.id}`} className="block px-3 py-2 hover:bg-surface-2">
                        <span className="flex items-center justify-between gap-2 text-sm"><span className="truncate font-medium">{c.customerName}</span><span className={cn("text-[11px]", c.priority === "CRITICAL" ? "text-danger" : c.priority === "HIGH" ? "text-accent-text" : "text-muted")}>{PRIORITY_LABEL[c.priority as Priority]}</span></span>
                        <span className="block text-xs text-muted"><span className="font-mono">{c.docNo}</span> · {CALL_KIND_LABEL[c.kind]}{c.siteCity ? ` · ${c.siteCity}` : ""}</span>
                        <span className={cn("block text-[11px]", late ? "font-medium text-danger" : "text-subtle")}>{late ? "Response overdue" : "Respond by"} {formatDateTime(c.responseDueAt)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          {data.techs.some((t) => !t.isActive) && (
            <section className="rounded-lg border border-border bg-surface px-3 py-2 text-sm">
              <h2 className="mb-1 text-xs font-medium text-muted">Inactive technicians</h2>
              {data.techs.filter((t) => !t.isActive).map((t) => <button key={t.id} type="button" onClick={() => data.canEdit && setEdit(t)} className="block cursor-pointer text-left text-muted hover:underline">{t.name}</button>)}
            </section>
          )}
        </aside>
      </div>
      {edit && <TechnicianDialog tech={edit === "new" ? null : edit} users={data.users} canSeeRate={data.canSeeRate} onClose={() => setEdit(null)} />}
    </>
  );
}

function TechnicianDialog({ tech, users, canSeeRate, onClose }: { tech: TechRow | null; users: ScheduleData["users"]; canSeeRate: boolean; onClose: () => void }) {
  const { run, busy, errors } = useAction();
  const { v, set, setV } = useForm({ name: tech?.name ?? "", phone: tech?.phone ?? "", userId: tech?.userId ?? "", baseCity: tech?.baseCity ?? "Vadodara", dayRate: tech?.dayRate ?? "0", skills: tech?.skills ?? ([] as string[]) });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await run(() => saveTechnicianAction({ id: tech?.id, ...v, userId: v.userId || null }), { success: tech ? "Technician updated" : "Technician added" });
    if (r) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={tech ? `Edit ${tech.name}` : "Add a technician"} description="Skills and base city drive the scheduling suggestions. Link a login so they can use the technician app." className="w-[min(94vw,560px)]">
        <form onSubmit={submit} className="grid grid-cols-2 gap-3" noValidate>
          <Field label="Name" htmlFor="t-name" required error={errors.name}><Input id="t-name" value={v.name} onChange={set("name")} autoFocus /></Field>
          <Field label="Mobile" htmlFor="t-phone"><Input id="t-phone" value={v.phone} onChange={set("phone")} inputMode="tel" /></Field>
          <Field label="Base city" htmlFor="t-city" required error={errors.baseCity}><Input id="t-city" value={v.baseCity} onChange={set("baseCity")} /></Field>
          <Field label="App login" htmlFor="t-user" hint="The user signs in to /tech with this account.">
            <NativeSelect id="t-user" value={v.userId} onChange={set("userId")}><option value="">— None —</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}{u.roleKey === "technician" ? "" : ` (${u.roleKey})`}</option>)}</NativeSelect>
          </Field>
          {canSeeRate && <Field label="Day rate (₹)" htmlFor="t-rate" hint="Internal cost; hidden from roles without cost access." error={errors.dayRate}><Input id="t-rate" value={v.dayRate} onChange={set("dayRate")} inputMode="decimal" className="font-mono" /></Field>}
          <fieldset className="col-span-2">
            <legend className="mb-1 text-xs font-medium text-muted">Skills</legend>
            <div className="flex flex-wrap gap-1.5">
              {SKILLS.map((k) => {
                const on = v.skills.includes(k);
                return <button key={k} type="button" aria-pressed={on} onClick={() => setV((p) => ({ ...p, skills: on ? p.skills.filter((x) => x !== k) : [...p.skills, k] }))} className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs", on ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted hover:bg-surface-2")}>{SKILL_LABEL[k]}</button>;
              })}
            </div>
          </fieldset>
          <div className="col-span-2 flex items-center justify-between gap-2 pt-1">
            {tech ? (
              <label className="flex items-center gap-2 text-sm"><Switch checked={tech.isActive} onCheckedChange={(on) => void run(() => setTechnicianActiveAction(tech.id, on), { success: on ? "Technician active" : "Technician set inactive" }).then((r) => r !== false && onClose())} aria-label="Active" /> Active</label>
            ) : <span />}
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{tech ? "Save" : "Add technician"}</Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

