"use client";
import * as React from "react";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, Checkbox } from "@/components/ui/overlay";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { DocNo } from "@/components/ui/misc";
import { useAction } from "@/components/ui/use-action";
import { addDays, todayIst } from "@/lib/dates";
import { formatDate, formatINR } from "@/lib/format";
import { PRE_DISPATCH_CHECKS, RETURN_CHECKS } from "@/lib/schemas/rent";
import { contractAction } from "@/server/actions/rent";
import type { ContractDetail } from "@/server/queries/rent";
import { cn } from "@/lib/utils";

type DialogProps = { open: boolean; onOpenChange: (o: boolean) => void; data: ContractDetail };
const Footer = ({ busy, label, onCancel, disabled, danger }: { busy: boolean; label: string; onCancel: () => void; disabled?: boolean; danger?: boolean }) => (
  <div className="flex justify-end gap-2 pt-2"><Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button><Button type="submit" variant={danger ? "danger" : "primary"} disabled={busy || disabled}>{busy && <Loader2 className="animate-spin" />}{label}</Button></div>
);

function Checklist({ labels, value, onChange }: { labels: string[]; value: Record<string, boolean>; onChange: (v: Record<string, boolean>) => void }) {
  return (
    <fieldset className="space-y-1.5 rounded-md border border-border p-3">
      <legend className="px-1 text-xs font-medium text-muted">Checklist</legend>
      {labels.map((l) => (
        <label key={l} className="flex cursor-pointer items-center gap-2 text-sm"><Checkbox checked={!!value[l]} onCheckedChange={(c) => onChange({ ...value, [l]: Boolean(c) })} />{l}</label>
      ))}
      <button type="button" className="cursor-pointer text-xs text-info hover:underline" onClick={() => onChange(Object.fromEntries(labels.map((l) => [l, true])))}>Tick all</button>
    </fieldset>
  );
}

export function DispatchDialog({ open, onOpenChange, data }: DialogProps) {
  const { run, busy, errors } = useAction();
  const booked = data.lines.filter((l) => l.status === "BOOKED");
  const [sel, setSel] = React.useState<string[]>(booked.map((l) => l.id));
  const [v, setV] = React.useState({ date: todayIst(), vehicleNo: "", transporter: "", lrNo: "", driverName: "", driverPhone: "", notes: "" });
  const [checks, setChecks] = React.useState<Record<string, boolean>>({});
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((p) => ({ ...p, [k]: e.target.value }));
  const allChecked = PRE_DISPATCH_CHECKS.every((l) => checks[l]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Dispatch · ${data.contract.docNo}`} description="Creates the rental delivery challan. Rent is billed from the dispatch date." className="w-[min(94vw,640px)]">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => contractAction(data.contract.id, { op: "dispatch", input: { ...v, lineIds: sel, checklist: PRE_DISPATCH_CHECKS.map((label) => ({ label, ok: !!checks[label] })) } }), { success: "Dispatched — challan created" }); if (r !== false) onOpenChange(false); }}>
          <fieldset className="space-y-1">
            <legend className="text-xs font-medium text-muted">Machines</legend>
            {booked.map((l) => (
              <label key={l.id} className="flex cursor-pointer items-center gap-2 text-sm"><Checkbox checked={sel.includes(l.id)} onCheckedChange={(c) => setSel((p) => (c ? [...p, l.id] : p.filter((x) => x !== l.id)))} /><DocNo className="font-semibold">{l.machineCode}</DocNo><span className="text-muted">{l.machineName} · Sr. {l.serialNo}</span></label>
            ))}
            {errors.lineIds && <p className="text-xs text-danger">{errors.lineIds}</p>}
          </fieldset>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Dispatch date" error={errors.date}><Input type="date" value={v.date} max={todayIst()} onChange={set("date")} /></Field>
            <Field label="Vehicle no." required error={errors.vehicleNo}><Input value={v.vehicleNo} onChange={set("vehicleNo")} placeholder="GJ06AB1234" className="font-mono uppercase" autoFocus /></Field>
            <Field label="Transporter"><Input value={v.transporter} onChange={set("transporter")} /></Field>
            <Field label="LR no."><Input value={v.lrNo} onChange={set("lrNo")} className="font-mono" /></Field>
            <Field label="Driver"><Input value={v.driverName} onChange={set("driverName")} /></Field>
            <Field label="Driver phone"><Input value={v.driverPhone} onChange={set("driverPhone")} inputMode="tel" /></Field>
          </div>
          <Checklist labels={PRE_DISPATCH_CHECKS} value={checks} onChange={setChecks} />
          {!allChecked && <p className="text-xs text-muted">Complete the pre-dispatch checklist to dispatch.</p>}
          <Footer busy={busy} label="Dispatch & create challan" onCancel={() => onOpenChange(false)} disabled={!allChecked || !sel.length} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ReturnDialog({ open, onOpenChange, data }: DialogProps) {
  const { run, busy, errors } = useAction();
  const onSite = data.lines.filter((l) => l.status === "DISPATCHED");
  const [date, setDate] = React.useState(todayIst());
  const [vehicleNo, setVehicle] = React.useState("");
  const [rows, setRows] = React.useState(onSite.map((l) => ({ lineId: l.id, include: true, hourMeter: "", condition: "OK" as "OK" | "DAMAGED" | "PARTS_MISSING", remarks: "", repairEstimate: "", chargeAmount: "" })));
  const [checks, setChecks] = React.useState<Record<string, boolean>>({});
  const upd = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((p) => p.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Return · ${data.contract.docNo}`} description="Creates the return challan. Rent stops on the return date. Damage opens a repair job and a damage charge." className="w-[min(96vw,760px)]">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const lines = rows.filter((r) => r.include).map(({ include: _i, ...r }) => r); const r = await run(() => contractAction(data.contract.id, { op: "return", input: { date, vehicleNo, lines, checklist: RETURN_CHECKS.map((label) => ({ label, ok: !!checks[label] })) } }), { success: "Return recorded" }); if (r !== false) onOpenChange(false); }}>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Return date" error={errors.date}><Input type="date" value={date} max={todayIst()} onChange={(e) => setDate(e.target.value)} /></Field>
            <Field label="Vehicle no."><Input value={vehicleNo} onChange={(e) => setVehicle(e.target.value)} className="font-mono uppercase" /></Field>
          </div>
          <div className="space-y-2">
            {rows.map((r, i) => {
              const l = onSite.find((x) => x.id === r.lineId)!;
              return (
                <div key={r.lineId} className={cn("rounded-md border p-3", r.condition !== "OK" ? "border-danger/40" : "border-border")}>
                  <label className="flex items-center gap-2 text-sm"><Checkbox checked={r.include} onCheckedChange={(c) => upd(i, { include: Boolean(c) })} /><DocNo className="font-semibold">{l.machineCode}</DocNo><span className="text-muted">dispatched {formatDate(l.dispatchedAt)} · meter {l.hourMeter} h</span></label>
                  {r.include && (
                    <div className="mt-2 grid grid-cols-4 gap-2">
                      <Field label="Hour meter"><Input value={r.hourMeter} onChange={(e) => upd(i, { hourMeter: e.target.value })} inputMode="decimal" className="h-8 font-mono" /></Field>
                      <Field label="Condition"><NativeSelect value={r.condition} onChange={(e) => upd(i, { condition: e.target.value as "OK" })} className="h-8"><option value="OK">OK</option><option value="DAMAGED">Damaged</option><option value="PARTS_MISSING">Parts missing</option></NativeSelect></Field>
                      <Field label="Remarks" className="col-span-2"><Input value={r.remarks} onChange={(e) => upd(i, { remarks: e.target.value })} className="h-8" /></Field>
                      {r.condition !== "OK" && <>
                        <Field label="Repair estimate (₹)"><Input value={r.repairEstimate} onChange={(e) => upd(i, { repairEstimate: e.target.value })} inputMode="decimal" className="h-8 font-mono" /></Field>
                        <Field label="Charge to customer (₹)" hint="Defaults to the estimate"><Input value={r.chargeAmount} onChange={(e) => upd(i, { chargeAmount: e.target.value })} inputMode="decimal" className="h-8 font-mono" /></Field>
                      </>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <Checklist labels={RETURN_CHECKS} value={checks} onChange={setChecks} />
          <Footer busy={busy} label="Record return" onCancel={() => onOpenChange(false)} disabled={!rows.some((r) => r.include)} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ExtendContractDialog({ open, onOpenChange, data }: DialogProps) {
  const { run, busy, errors } = useAction();
  const [date, setDate] = React.useState(addDays(data.contract.currentEndDate, 30));
  const [reason, setReason] = React.useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Extend the rental" description="Recorded as an amendment. The original end date stays on the contract. The bookings move only if no other booking is in the way.">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => contractAction(data.contract.id, { op: "extend", input: { newEndDate: date, reason } }), { success: `Extended to ${formatDate(date)}` }); if (r !== false) onOpenChange(false); }}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Current end"><Input value={formatDate(data.contract.currentEndDate)} disabled /></Field>
            <Field label="New end date" error={errors.newEndDate}><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          </div>
          <Field label="Reason / PO amendment" required error={errors.reason}><Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} autoFocus /></Field>
          <Footer busy={busy} label="Extend" onCancel={() => onOpenChange(false)} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DepositDialog({ open, onOpenChange, data, mode }: DialogProps & { mode: "RECEIVE" | "REFUND" | "DEDUCT" }) {
  const { run, busy, errors } = useAction();
  const c = data.contract;
  const openDamages = data.damages.filter((d) => d.status === "ASSESSED");
  const [damageIds, setDamageIds] = React.useState<string[]>(mode === "DEDUCT" ? openDamages.map((d) => d.id) : []);
  const deductTotal = openDamages.filter((d) => damageIds.includes(d.id)).reduce((s, d) => s + Number(d.chargeAmount), 0);
  const [amount, setAmount] = React.useState(mode === "RECEIVE" ? (Number(c.depositAmount) - Number(c.depositReceived)).toFixed(2) : mode === "REFUND" ? c.depositHeld : deductTotal.toFixed(2));
  const [date, setDate] = React.useState(todayIst());
  const [ref, setRef] = React.useState("");
  const title = { RECEIVE: "Record deposit received", REFUND: "Refund deposit", DEDUCT: "Deduct damages from deposit" }[mode];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} description={`Deposit ${formatINR(c.depositAmount, 0)} · held now ${formatINR(c.depositHeld, 0)}`}>
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => contractAction(c.id, { op: "deposit", input: { action: mode, amount: mode === "DEDUCT" ? deductTotal.toFixed(2) : amount, date, ref, damageIds } }), { success: title }); if (r !== false) onOpenChange(false); }}>
          {mode === "DEDUCT" && (
            <fieldset className="space-y-1">
              <legend className="text-xs font-medium text-muted">Damages to deduct</legend>
              {openDamages.map((d) => <label key={d.id} className="flex items-center gap-2 text-sm"><Checkbox checked={damageIds.includes(d.id)} onCheckedChange={(ch) => setDamageIds((p) => (ch ? [...p, d.id] : p.filter((x) => x !== d.id)))} /><DocNo>{d.machineCode}</DocNo> {d.description} <span className="ml-auto font-mono">{formatINR(d.chargeAmount, 0)}</span></label>)}
            </fieldset>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount (₹)" error={errors.amount}><Input value={mode === "DEDUCT" ? deductTotal.toFixed(2) : amount} onChange={(e) => setAmount(e.target.value)} disabled={mode === "DEDUCT"} inputMode="decimal" className="font-mono" /></Field>
            <Field label="Date" error={errors.date}><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
            {mode !== "DEDUCT" && <Field label="Reference (UTR / cheque)" className="col-span-2"><Input value={ref} onChange={(e) => setRef(e.target.value)} className="font-mono" /></Field>}
          </div>
          <Footer busy={busy} label={title} onCancel={() => onOpenChange(false)} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CancelContractDialog({ open, onOpenChange, data }: DialogProps) {
  const { run, busy } = useAction();
  const [reason, setReason] = React.useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Cancel ${data.contract.docNo}?`} description="Bookings are released. A contract with machines on site cannot be cancelled.">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => contractAction(data.contract.id, { op: "cancel", reason }), { success: "Contract cancelled" }); if (r !== false) onOpenChange(false); }}>
          <Field label="Reason" required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} autoFocus /></Field>
          <Footer busy={busy} label="Cancel contract" danger onCancel={() => onOpenChange(false)} />
        </form>
      </DialogContent>
    </Dialog>
  );
}
