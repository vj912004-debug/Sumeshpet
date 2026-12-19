"use client";
import * as React from "react";
import { CheckCircle2, Loader2, Plus, Sparkles, Trash2, AlertTriangle } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Combobox } from "@/components/ui/combobox";
import { useAction } from "@/components/ui/use-action";
import { useForm } from "./common";
import { CALL_KIND_LABEL, CALL_SOURCE_LABEL } from "@/lib/rent-serve";
import { PRIORITY_LABEL } from "@/lib/sla";
import { suggestTechnicians, type Busy, type TechInput } from "@/lib/tech-suggest";
import { addDays, todayIst } from "@/lib/dates";
import { formatDate } from "@/lib/format";
import { saveCallAction, scheduleVisitAction } from "@/server/actions/serve";
import type { CustomerPick, EquipmentPick, OnHirePick } from "@/server/queries/serve";
import { cn } from "@/lib/utils";

export type CallPrefill = { customerId?: string; equipmentId?: string; rentalMachineId?: string; kind?: string };

// ── New service call ──────────────────────────────────────────

export function NewCallDialog({ open, onOpenChange, customers, equipment, onHire, prefill, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; customers: CustomerPick; equipment: EquipmentPick; onHire: OnHirePick; prefill?: CallPrefill; onSaved?: (id: string) => void;
}) {
  const { run, busy, errors } = useAction();
  const blank = React.useCallback(() => {
    const rm = prefill?.rentalMachineId ? onHire.find((m) => m.id === prefill.rentalMachineId) : undefined;
    const eq = prefill?.equipmentId ? equipment.find((e) => e.id === prefill.equipmentId) : undefined;
    const customerId = prefill?.customerId ?? rm?.customerId ?? eq?.customerId ?? "";
    return {
      customerId, equipmentId: eq?.id ?? "", rentalMachineId: rm?.id ?? "", siteAddressId: rm?.siteAddressId ?? eq?.siteAddressId ?? "",
      contactId: customers.find((c) => c.id === customerId)?.contacts.find((p) => p.isPrimary)?.id ?? "", contactPhone: "",
      kind: prefill?.kind ?? (rm ? "BREAKDOWN" : "FILTRATION"), priority: rm ? "HIGH" : "NORMAL", source: rm ? "RENTAL" : "PHONE", description: "", reportedBy: "",
    };
  }, [prefill, onHire, equipment, customers]);
  const { v, setV, set } = useForm(blank());
  React.useEffect(() => { if (open) setV(blank()); }, [open, blank, setV]);
  const cust = customers.find((c) => c.id === v.customerId);
  const eqs = equipment.filter((e) => e.customerId === v.customerId);
  const rms = onHire.filter((m) => m.customerId === v.customerId);
  const sites = cust?.addresses ?? [];
  const pickCustomer = (id: string) => {
    const c = customers.find((x) => x.id === id);
    setV((p) => ({ ...p, customerId: id, equipmentId: "", rentalMachineId: "", siteAddressId: c?.addresses.find((a) => a.isDefaultShipping)?.id ?? c?.addresses[0]?.id ?? "", contactId: c?.contacts.find((x) => x.isPrimary)?.id ?? "" }));
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await run(() => saveCallAction({ ...v, kind: v.kind as "BREAKDOWN", priority: v.priority as "NORMAL", source: v.source as "PHONE", equipmentId: v.equipmentId || null, rentalMachineId: v.rentalMachineId || null, siteAddressId: v.siteAddressId || null, contactId: v.contactId || null }), { success: "Service call logged" });
    if (r) { onSaved?.(r.id); onOpenChange(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Log a service call" description="Coverage (warranty, AMC, rental or chargeable) and SLA due times are worked out automatically." className="w-[min(94vw,680px)]">
        <form onSubmit={submit} className="grid grid-cols-2 gap-3" noValidate>
          <Field label="Customer" required error={errors.customerId} className="col-span-2">
            <Combobox value={v.customerId} onChange={pickCustomer} options={customers.map((c) => ({ value: c.id, label: c.name, hint: c.code }))} placeholder="Search customer…" aria-label="Customer" invalid={!!errors.customerId} />
          </Field>
          <Field label="Equipment" hint={eqs.length ? undefined : "No registered equipment for this customer."}>
            <NativeSelect value={v.equipmentId} onChange={(e) => { const eq = eqs.find((x) => x.id === e.target.value); setV((p) => ({ ...p, equipmentId: e.target.value, rentalMachineId: "", siteAddressId: eq?.siteAddressId ?? p.siteAddressId })); }} disabled={!v.customerId}>
              <option value="">— Not specific —</option>
              {eqs.map((e) => <option key={e.id} value={e.id}>{e.name}{e.serialNo ? ` · ${e.serialNo}` : ""}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Our rental machine" hint={rms.length ? "Breakdown of a machine on hire" : undefined}>
            <NativeSelect value={v.rentalMachineId} onChange={(e) => { const m = rms.find((x) => x.id === e.target.value); setV((p) => ({ ...p, rentalMachineId: e.target.value, equipmentId: "", siteAddressId: m?.siteAddressId ?? p.siteAddressId, ...(m ? { kind: "BREAKDOWN", source: "RENTAL" } : {}) })); }} disabled={!rms.length}>
              <option value="">—</option>
              {rms.map((m) => <option key={m.id} value={m.id}>{m.code} · {m.contractNo}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Site" error={errors.siteAddressId}>
            <NativeSelect value={v.siteAddressId} onChange={set("siteAddressId")} disabled={!v.customerId}>
              <option value="">—</option>
              {sites.map((a) => <option key={a.id} value={a.id}>{a.label} · {a.city}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Contact">
            <NativeSelect value={v.contactId} onChange={set("contactId")} disabled={!v.customerId}>
              <option value="">—</option>
              {cust?.contacts.map((p) => <option key={p.id} value={p.id}>{p.name}{p.phone ? ` · ${p.phone}` : ""}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Kind of work" required>
            <NativeSelect value={v.kind} onChange={set("kind")}>{Object.entries(CALL_KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect>
          </Field>
          <Field label="Priority" hint="Sets the response and resolution SLA.">
            <NativeSelect value={v.priority} onChange={set("priority")}>{Object.entries(PRIORITY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect>
          </Field>
          <Field label="Received by">
            <NativeSelect value={v.source} onChange={set("source")}>{Object.entries(CALL_SOURCE_LABEL).filter(([k]) => !["QR", "PORTAL", "AMC"].includes(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect>
          </Field>
          <Field label="Reported by"><Input value={v.reportedBy} onChange={set("reportedBy")} placeholder="Name of the caller" /></Field>
          <Field label="Problem / work requested" required error={errors.description} className="col-span-2">
            <Textarea value={v.description} onChange={set("description")} rows={3} placeholder="e.g. BDV dropped to 38 kV on T2; customer wants filtration before monsoon shutdown" />
          </Field>
          <div className="col-span-2 flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Log call</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Schedule a visit (job card) ───────────────────────────────

type KitLine = { description: string; qty: string };

export function ScheduleVisitDialog({ open, onOpenChange, callId, callNo, kind, city, techs, busy: busyWindows }: {
  open: boolean; onOpenChange: (o: boolean) => void; callId: string; callNo: string; kind: string; city: string; techs: TechInput[]; busy: Busy[];
}) {
  const { run, busy, errors } = useAction();
  const [date, setDate] = React.useState(todayIst());
  const [days, setDays] = React.useState("1");
  const [lead, setLead] = React.useState("");
  const [crew, setCrew] = React.useState<string[]>([]);
  const [instructions, setInstructions] = React.useState("");
  const [kit, setKit] = React.useState<KitLine[]>([]);
  const [overlap, setOverlap] = React.useState(false);
  React.useEffect(() => { if (open) { setDate(todayIst()); setDays("1"); setLead(""); setCrew([]); setInstructions(""); setKit([]); setOverlap(false); } }, [open]);
  const to = addDays(date, Math.max(1, Number(days) || 1) - 1);
  const suggestions = React.useMemo(() => suggestTechnicians(techs, busyWindows, { kind, city, from: date, to }), [techs, busyWindows, kind, city, date, to]);
  const leadS = suggestions.find((x) => x.id === lead);
  const crewClash = crew.map((id) => suggestions.find((x) => x.id === id)).filter((x) => x && !x.available);
  const anyClash = (leadS && !leadS.available) || crewClash.length > 0;
  React.useEffect(() => { if (!lead && suggestions[0]?.available) setLead(suggestions[0].id); }, [suggestions, lead]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await run(() => scheduleVisitAction(callId, { plannedDate: date, plannedDays: Number(days) || 1, leadTechnicianId: lead, technicianIds: crew.filter((c) => c !== lead), instructions, kit: kit.filter((k) => k.description.trim()).map((k) => ({ ...k, qty: k.qty || "1" })), allowOverlap: overlap }), { success: "Visit scheduled — the technician sees it in the app" });
    if (r) onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Schedule a visit for ${callNo}`} description="Suggestions rank free technicians with the right skill and base city first." className="w-[min(96vw,760px)]">
        <form onSubmit={submit} className="grid gap-4 md:grid-cols-[1fr_1.1fr]" noValidate>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Visit date" required error={errors.plannedDate}><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} min={addDays(todayIst(), -7)} /></Field>
              <Field label="Days on site" error={errors.plannedDays}><Input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} /></Field>
            </div>
            <Field label="Lead technician" required error={errors.leadTechnicianId}>
              <NativeSelect value={lead} onChange={(e) => setLead(e.target.value)}>
                <option value="">— Pick —</option>
                {suggestions.map((x) => <option key={x.id} value={x.id}>{x.name}{x.available ? "" : " (busy)"}</option>)}
              </NativeSelect>
            </Field>
            <fieldset>
              <legend className="mb-1 text-xs font-medium text-muted">Crew</legend>
              <div className="flex flex-wrap gap-1.5">
                {techs.filter((x) => x.id !== lead).map((x) => {
                  const on = crew.includes(x.id);
                  const sx = suggestions.find((y) => y.id === x.id);
                  return <button key={x.id} type="button" aria-pressed={on} onClick={() => setCrew((c) => (on ? c.filter((y) => y !== x.id) : [...c, x.id]))} className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs", on ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted hover:bg-surface-2", sx && !sx.available && "line-through decoration-danger/60")}>{x.name}</button>;
                })}
              </div>
            </fieldset>
            <Field label="Instructions for the crew"><Textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={2} placeholder="Shutdown window, gate pass, safety notes…" /></Field>
            <div>
              <div className="mb-1 flex items-center justify-between"><span className="text-xs font-medium text-muted">Returnable kit</span><Button type="button" variant="ghost" size="sm" onClick={() => setKit((k) => [...k, { description: "", qty: "1" }])}><Plus /> Add</Button></div>
              {kit.length === 0 && <p className="text-xs text-subtle">Hoses, BDV kit, sample bottles… (optional)</p>}
              {kit.map((k, i) => (
                <div key={i} className="mb-1 flex gap-1.5">
                  <Input value={k.description} onChange={(e) => setKit((all) => all.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} placeholder="Item" aria-label={`Kit item ${i + 1}`} className="h-8 text-xs" />
                  <Input value={k.qty} onChange={(e) => setKit((all) => all.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} inputMode="decimal" aria-label={`Kit quantity ${i + 1}`} className="h-8 w-16 font-mono text-xs" />
                  <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove kit line" onClick={() => setKit((all) => all.filter((_, j) => j !== i))}><Trash2 /></Button>
                </div>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted"><Sparkles className="size-3.5 text-accent" /> Suggested for {formatDate(date)}{to !== date ? ` – ${formatDate(to)}` : ""}</p>
            <ul className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
              {suggestions.map((x, i) => (
                <li key={x.id}>
                  <button type="button" onClick={() => setLead(x.id)} className={cn("w-full cursor-pointer rounded-lg border p-2.5 text-left text-sm transition-colors", lead === x.id ? "border-accent bg-accent-soft/40" : "border-border hover:bg-surface-2")}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-medium">{x.name}{i === 0 && x.available && <span className="ml-1.5 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase text-accent-text">Best fit</span>}</span>
                      {x.available ? <CheckCircle2 className="size-4 text-success" aria-label="Free" /> : <AlertTriangle className="size-4 text-danger" aria-label="Busy" />}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted">{x.available ? x.reasons.join(" · ") : `Busy: ${x.clash}`}</span>
                  </button>
                </li>
              ))}
              {suggestions.length === 0 && <li className="text-sm text-muted">No active technicians. Add them on the schedule screen.</li>}
            </ul>
            {anyClash && (
              <label className="flex items-start gap-2 rounded-md bg-danger-soft px-3 py-2 text-xs text-danger">
                <input type="checkbox" checked={overlap} onChange={(e) => setOverlap(e.target.checked)} className="mt-0.5" />
                <span>Some of the crew are already booked on these dates. Tick to double-book anyway.</span>
              </label>
            )}
          </div>
          <div className="flex justify-end gap-2 md:col-span-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy || !lead || (anyClash && !overlap)}>{busy && <Loader2 className="animate-spin" />}Schedule visit</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
