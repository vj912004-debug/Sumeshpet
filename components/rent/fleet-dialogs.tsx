"use client";
import * as React from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Dialog, DialogContent, SheetContent, Switch } from "@/components/ui/overlay";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { useAction } from "@/components/ui/use-action";
import { todayIst } from "@/lib/dates";
import { MAINT_KIND_LABEL } from "@/lib/rent-serve";
import { saveMachineAction, saveRateCardAction, openMaintenanceAction, closeMaintenanceAction } from "@/server/actions/rent";
import type { FleetRow } from "@/server/queries/rent";

type RentalItem = { id: string; code: string; name: string; rateCard: null | { dayRate: string; weekRate: string; monthRate: string; floorMonthRate: string; minDays: number; depositAmount: string; operatorDayRate: string; defaultBasis: string } };

function useForm<T extends Record<string, unknown>>(initial: T) {
  const [v, setV] = React.useState<T>(initial);
  const set = <K extends keyof T>(k: K) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((p) => ({ ...p, [k]: e.target.value }));
  return { v, setV, set };
}

// ── Machine (create / edit) ──────────────────────────────────

export function MachineDialog({ open, onOpenChange, machine, items, canSeeCost, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; machine: FleetRow | null; items: RentalItem[]; canSeeCost: boolean; onSaved?: (id: string) => void }) {
  const { run, busy, errors } = useAction();
  const { v, set, setV } = useForm({
    code: machine?.code ?? "", serialNo: machine?.serialNo ?? "", name: machine?.name ?? "", itemId: machine?.itemId ?? items[0]?.id ?? "", capacityLph: String(machine?.capacityLph ?? ""),
    stages: String(machine?.stages ?? ""), mounting: machine?.mounting ?? "TROLLEY", yearOfMfg: String(machine?.yearOfMfg ?? ""), purchaseDate: machine?.purchaseDate ?? "",
    purchaseCost: machine?.purchaseCost ?? "0", location: machine?.location ?? "Rental yard", hourMeter: machine?.hourMeter ?? "0", notes: machine?.notes ?? "",
  });
  React.useEffect(() => { if (!open) return; setV((p) => ({ ...p })); }, [open, setV]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await run(() => saveMachineAction({ id: machine?.id, ...v, capacityLph: v.capacityLph, stages: v.stages, yearOfMfg: v.yearOfMfg }), { success: machine ? "Machine updated" : "Machine added to the fleet" });
    if (r) { onOpenChange(false); onSaved?.(r.id); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={machine ? `Edit ${machine.code}` : "Add a fleet machine"} description="Each physical machine gets an asset tag and its own QR sticker." className="w-[min(94vw,640px)]">
        <form onSubmit={submit} className="grid grid-cols-2 gap-3" noValidate>
          <Field label="Asset tag" required error={errors.code}><Input value={v.code} onChange={set("code")} placeholder="SP-RF-2111" className="font-mono uppercase" autoFocus /></Field>
          <Field label="Serial no." required error={errors.serialNo}><Input value={v.serialNo} onChange={set("serialNo")} className="font-mono" /></Field>
          <Field label="Name" required error={errors.name} className="col-span-2"><Input value={v.name} onChange={set("name")} placeholder="4,000 LPH double stage trolley plant" /></Field>
          <Field label="Rental item (rate card)" error={errors.itemId} className="col-span-2" hint="The rental item decides the rate card and what quotes it can fill.">
            <NativeSelect value={v.itemId} onChange={set("itemId")}>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</NativeSelect>
          </Field>
          <Field label="Capacity (LPH)" error={errors.capacityLph}><Input inputMode="numeric" value={v.capacityLph} onChange={set("capacityLph")} /></Field>
          <Field label="Stages"><NativeSelect value={v.stages} onChange={set("stages")}><option value="">—</option><option value="1">Single</option><option value="2">Double</option></NativeSelect></Field>
          <Field label="Mounting"><NativeSelect value={v.mounting} onChange={set("mounting")}><option value="TROLLEY">Trolley</option><option value="SKID">Skid</option><option value="VEHICLE">Vehicle mounted</option></NativeSelect></Field>
          <Field label="Year of manufacture" error={errors.yearOfMfg}><Input inputMode="numeric" value={v.yearOfMfg} onChange={set("yearOfMfg")} /></Field>
          <Field label="Purchase date"><Input type="date" value={v.purchaseDate} onChange={set("purchaseDate")} /></Field>
          {canSeeCost && <Field label="Purchase cost (₹)" error={errors.purchaseCost} hint="Visible only to roles that see cost."><Input inputMode="decimal" value={v.purchaseCost} onChange={set("purchaseCost")} className="font-mono" /></Field>}
          <Field label="Hour meter" error={errors.hourMeter}><Input inputMode="decimal" value={v.hourMeter} onChange={set("hourMeter")} className="font-mono" /></Field>
          <Field label="Notes" className="col-span-2"><Textarea value={v.notes} onChange={set("notes")} rows={2} /></Field>
          <div className="col-span-2 flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{machine ? "Save changes" : "Add machine"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Rate cards ───────────────────────────────────────────────

function RateCardRow({ item, canEdit }: { item: RentalItem; canEdit: boolean }) {
  const { run, busy, errors } = useAction();
  const rc = item.rateCard;
  const { v, set } = useForm({ dayRate: rc?.dayRate ?? "0", weekRate: rc?.weekRate ?? "0", monthRate: rc?.monthRate ?? "0", floorMonthRate: rc?.floorMonthRate ?? "0", minDays: String(rc?.minDays ?? 30), depositAmount: rc?.depositAmount ?? "0", operatorDayRate: rc?.operatorDayRate ?? "0", defaultBasis: rc?.defaultBasis ?? "MONTH" });
  const f = (k: keyof typeof v, label: string) => (
    <Field label={label} error={errors[k]}><Input value={v[k]} onChange={set(k)} disabled={!canEdit} inputMode="decimal" className="h-8 font-mono text-xs" /></Field>
  );
  return (
    <form className="space-y-2 border-b border-border p-4" onSubmit={(e) => { e.preventDefault(); void run(() => saveRateCardAction({ itemId: item.id, ...v, defaultBasis: v.defaultBasis as "MONTH" }), { success: `Rate card saved for ${item.code}` }); }}>
      <div className="flex items-center justify-between gap-2"><p className="text-sm font-medium">{item.name}</p><span className="font-mono text-xs text-subtle">{item.code}</span></div>
      <div className="grid grid-cols-4 gap-2">
        {f("dayRate", "Per day")}{f("weekRate", "Per week")}{f("monthRate", "Per month")}{f("floorMonthRate", "Floor / month")}
        {f("minDays", "Min. days")}{f("depositAmount", "Deposit")}{f("operatorDayRate", "Operator / day")}
        <Field label="Default basis"><NativeSelect value={v.defaultBasis} onChange={set("defaultBasis")} disabled={!canEdit} className="h-8 text-xs"><option value="MONTH">Month</option><option value="WEEK">Week</option><option value="DAY">Day</option></NativeSelect></Field>
      </div>
      {canEdit && <div className="flex justify-end"><Button size="sm" type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Save</Button></div>}
    </form>
  );
}

export function RateCardsSheet({ items, canEdit }: { items: RentalItem[]; canEdit: boolean }) {
  return (
    <SheetContent title="Rental rate cards" className="w-[min(100vw,620px)]">
      <p className="border-b border-border px-4 py-3 text-xs text-muted">Rates per rental item. Contracts copy the rate when they are made; changing a card never changes running contracts. Part months bill pro-rata by days.</p>
      {items.length === 0 && <p className="p-4 text-sm text-muted">Create an item of type “Rental” first (Buy → Items).</p>}
      {items.map((i) => <RateCardRow key={i.id} item={i} canEdit={canEdit} />)}
    </SheetContent>
  );
}

// ── Maintenance ──────────────────────────────────────────────

export function MaintenanceDialog({ open, onOpenChange, machine }: { open: boolean; onOpenChange: (o: boolean) => void; machine: { id: string; code: string; state: string } }) {
  const { run, busy, errors } = useAction();
  const today = todayIst();
  const { v, set, setV } = useForm({ kind: "PREVENTIVE", fromDate: today, toDate: today, description: "", atSite: machine.state === "ON_RENT" });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Maintenance · ${machine.code}`} description="Workshop maintenance blocks the machine on the timeline; no booking can overlap it.">
        <form className="grid grid-cols-2 gap-3" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => openMaintenanceAction({ machineId: machine.id, ...v, kind: v.kind as "PREVENTIVE" }), { success: "Maintenance job opened" }); if (r) onOpenChange(false); }}>
          <Field label="Kind" className="col-span-2"><NativeSelect value={v.kind} onChange={set("kind")}>{Object.entries(MAINT_KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect></Field>
          <Field label="From" error={errors.fromDate}><Input type="date" value={v.fromDate} onChange={set("fromDate")} /></Field>
          <Field label="To" error={errors.toDate}><Input type="date" value={v.toDate} onChange={set("toDate")} /></Field>
          <Field label="What needs doing" required error={errors.description} className="col-span-2"><Textarea value={v.description} onChange={set("description")} rows={3} autoFocus /></Field>
          <label className="col-span-2 flex items-center gap-2 text-sm"><Switch checked={v.atSite} onCheckedChange={(c) => setV((p) => ({ ...p, atSite: c }))} /> Work at the customer site (machine stays on rent, no block)</label>
          <div className="col-span-2 flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Open job</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CloseJobDialog({ open, onOpenChange, job, canSeeCost }: { open: boolean; onOpenChange: (o: boolean) => void; job: { id: string; docNo: string }; canSeeCost: boolean }) {
  const { run, busy, errors } = useAction();
  const { v, set } = useForm({ closedOn: todayIst(), workDone: "", labourCost: "0", otherCost: "0" });
  const [spares, setSpares] = React.useState<{ description: string; qty: string; unitCost: string }[]>([]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Close ${job.docNo}`} description="Closing frees the machine from the day after." className="w-[min(94vw,600px)]">
        <form className="grid grid-cols-2 gap-3" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => closeMaintenanceAction(job.id, { ...v, spares }), { success: `${job.docNo} closed` }); if (r !== false) onOpenChange(false); }}>
          <Field label="Closed on" error={errors.closedOn}><Input type="date" value={v.closedOn} onChange={set("closedOn")} /></Field>
          <div />
          <Field label="Work done" required error={errors.workDone} className="col-span-2"><Textarea value={v.workDone} onChange={set("workDone")} rows={3} autoFocus /></Field>
          {canSeeCost && <>
            <Field label="Labour cost (₹)" error={errors.labourCost}><Input inputMode="decimal" value={v.labourCost} onChange={set("labourCost")} className="font-mono" /></Field>
            <Field label="Other cost (₹)" error={errors.otherCost}><Input inputMode="decimal" value={v.otherCost} onChange={set("otherCost")} className="font-mono" /></Field>
            <div className="col-span-2 space-y-2">
              <div className="flex items-center justify-between"><span className="text-xs font-medium text-muted">Spares used</span><Button type="button" size="sm" variant="ghost" onClick={() => setSpares((p) => [...p, { description: "", qty: "1", unitCost: "0" }])}><Plus /> Add spare</Button></div>
              {spares.map((sp, i) => (
                <div key={i} className="grid grid-cols-[1fr_70px_110px_28px] gap-2">
                  <Input aria-label="Spare" value={sp.description} onChange={(e) => setSpares((p) => p.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} placeholder="Description" className="h-8" />
                  <Input aria-label="Qty" value={sp.qty} onChange={(e) => setSpares((p) => p.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} className="h-8 font-mono" />
                  <Input aria-label="Unit cost" value={sp.unitCost} onChange={(e) => setSpares((p) => p.map((x, j) => (j === i ? { ...x, unitCost: e.target.value } : x)))} className="h-8 font-mono" />
                  <Button type="button" size="icon-sm" variant="ghost" aria-label="Remove" onClick={() => setSpares((p) => p.filter((_, j) => j !== i))}><Trash2 /></Button>
                </div>
              ))}
            </div>
          </>}
          <div className="col-span-2 flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Close job</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
