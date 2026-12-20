"use client";
import { SendDocumentDialog } from "@/components/records/send-document-dialog";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, Loader2, Plus, Trash2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Checkbox, Dialog, DialogContent, Switch } from "@/components/ui/overlay";
import { JOB_STATUS_LABEL, QC_KIND_LABEL, QC_TEMPLATES, TC_LIMITS, testCertResult } from "@/lib/make";
import { saveQcAction, saveTestCertAction, issueTestCertAction, updateJobCardAction } from "@/server/actions/make";
import { cn } from "@/lib/utils";

export type JobCardLike = {
  id: string; docNo: string; stageLabel: string; status: string; operatorName: string; plannedHours: string; actualHours: string; outsourced: boolean;
  vendorId: string | null; vendorName: string; challanNo: string; sentOn: string; receivedOn: string; jobWorkCost: string | null; remarks: string;
};

/** Update one production stage: start, hours, job-work vendor and dates, done. */
export function JobCardDialog({ card, vendors, onClose, title }: { card: JobCardLike | null; vendors: { id: string; name: string }[]; onClose: () => void; title?: string }) {
  const router = useRouter();
  const [v, setV] = React.useState(() => card ? { status: card.status, operatorName: card.operatorName, actualHours: Number(card.actualHours) ? card.actualHours : "", outsourced: card.outsourced, vendorId: card.vendorId ?? "", challanNo: card.challanNo, sentOn: card.sentOn, receivedOn: card.receivedOn, jobWorkCost: card.jobWorkCost && Number(card.jobWorkCost) ? card.jobWorkCost : "", remarks: card.remarks } : null);
  const [busy, setBusy] = React.useState(false);
  if (!card || !v) return null;
  const save = async (status?: string) => {
    setBusy(true);
    const r = await updateJobCardAction(card.id, {
      status: (status ?? v.status) as "PENDING", operatorName: v.operatorName, actualHours: v.actualHours, outsourced: v.outsourced, remarks: v.remarks,
      ...(v.outsourced ? { vendorId: v.vendorId || null, challanNo: v.challanNo, sentOn: v.sentOn || null, receivedOn: v.receivedOn || null, ...(card.jobWorkCost !== null ? { jobWorkCost: v.jobWorkCost } : {}) } : {}),
    });
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(status === "DONE" ? `Stage done — work order at ${r.data!.progressPct}%` : "Stage updated");
    onClose();
    router.refresh();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={title ?? `${card.docNo} · ${card.stageLabel}`} description={`Planned ${Number(card.plannedHours)} h · now ${JOB_STATUS_LABEL[card.status]?.toLowerCase()}`}>
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm"><Switch checked={v.outsourced} onCheckedChange={(c) => setV({ ...v, outsourced: c })} aria-label="Outsourced job work" /> Outsourced job work</label>
          {!v.outsourced ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Operator / supervisor" htmlFor="jc-op"><Input id="jc-op" value={v.operatorName} onChange={(e) => setV({ ...v, operatorName: e.target.value })} /></Field>
              <Field label="Actual hours" htmlFor="jc-h" hint="Needed to mark done"><Input id="jc-h" className="text-right font-mono" value={v.actualHours} onChange={(e) => setV({ ...v, actualHours: e.target.value })} /></Field>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Job-work vendor" htmlFor="jc-v" required className="col-span-2"><NativeSelect id="jc-v" value={v.vendorId} onChange={(e) => setV({ ...v, vendorId: e.target.value })}><option value="">—</option>{vendors.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</NativeSelect></Field>
              <Field label="Sent on" htmlFor="jc-s" hint={!card.sentOn ? "A returnable gate pass is raised" : undefined}><Input id="jc-s" type="date" value={v.sentOn} onChange={(e) => setV({ ...v, sentOn: e.target.value })} /></Field>
              <Field label="Received back" htmlFor="jc-r"><Input id="jc-r" type="date" value={v.receivedOn} onChange={(e) => setV({ ...v, receivedOn: e.target.value })} /></Field>
              <Field label="Vendor challan" htmlFor="jc-c"><Input id="jc-c" value={v.challanNo} onChange={(e) => setV({ ...v, challanNo: e.target.value })} /></Field>
              {card.jobWorkCost !== null && <Field label="Job-work cost (₹)" htmlFor="jc-cost"><Input id="jc-cost" className="text-right font-mono" value={v.jobWorkCost} onChange={(e) => setV({ ...v, jobWorkCost: e.target.value })} /></Field>}
            </div>
          )}
          <Field label="Remarks" htmlFor="jc-rm"><Textarea id="jc-rm" rows={2} value={v.remarks} onChange={(e) => setV({ ...v, remarks: e.target.value })} /></Field>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="outline" disabled={busy} onClick={() => void save()}>Save</Button>
            {card.status === "PENDING" && <Button variant="outline" disabled={busy} onClick={() => void save("IN_PROGRESS")}>Start</Button>}
            {card.status !== "DONE" && <Button variant="primary" disabled={busy} onClick={() => void save("DONE")}>{busy && <Loader2 className="animate-spin" />} Mark done</Button>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export type QcLike = { id?: string; kind: "INCOMING" | "IN_PROCESS" | "FINAL"; status?: string; itemName: string; refNo?: string; workOrderId?: string | null; jobCardId?: string | null; qtyInspected: string; qtyAccepted?: string; qtyRejected?: string; checks?: { param: string; spec: string; observed: string; ok: boolean }[]; remarks?: string };

/** Record an inspection: checklist with observed values, accepted / rejected quantity, result. */
export function QcDialog({ qc, onClose, readOnly }: { qc: QcLike | null; onClose: () => void; readOnly?: boolean }) {
  const router = useRouter();
  const [checks, setChecks] = React.useState(() => (qc?.checks?.length ? qc.checks : (QC_TEMPLATES[qc?.kind ?? "FINAL"] ?? []).map((c) => ({ ...c, observed: "", ok: true }))));
  const [qty, setQty] = React.useState({ inspected: qc?.qtyInspected ?? "1", rejected: qc?.qtyRejected && Number(qc.qtyRejected) ? qc.qtyRejected : "0" });
  const [remarks, setRemarks] = React.useState(qc?.remarks ?? "");
  const [busy, setBusy] = React.useState(false);
  if (!qc) return null;
  const done = qc.status === "DONE" || readOnly;
  const anyFail = checks.some((c) => !c.ok);
  const save = async (complete: boolean, result?: "PASS" | "FAIL" | "CONDITIONAL") => {
    setBusy(true);
    const r = await saveQcAction({ id: qc.id, kind: qc.kind, workOrderId: qc.workOrderId, jobCardId: qc.jobCardId, itemName: qc.itemName, qtyInspected: qty.inspected, qtyRejected: qty.rejected, checks, remarks, complete, result: result ?? null });
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(complete ? "Inspection recorded" : "Saved");
    onClose();
    router.refresh();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`${QC_KIND_LABEL[qc.kind]} inspection${qc.refNo ? ` · ${qc.refNo}` : ""}`} description={qc.itemName} className="max-w-2xl">
        <div className="space-y-3">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted"><tr><th className="py-1">Check</th><th className="py-1">Spec</th><th className="w-40 py-1">Observed</th><th className="w-14 py-1 text-center">OK</th>{!done && <th className="w-8" />}</tr></thead>
            <tbody>
              {checks.map((c, i) => (
                <tr key={i} className="border-t border-border">
                  <td className="py-1.5 pr-2">{done ? c.param : <Input aria-label={`Check ${i + 1}`} className="h-8" value={c.param} onChange={(e) => setChecks((s) => s.map((x, j) => (j === i ? { ...x, param: e.target.value } : x)))} />}</td>
                  <td className="py-1.5 pr-2 text-xs text-muted">{c.spec}</td>
                  <td className="py-1.5 pr-2">{done ? (c.observed || "—") : <Input aria-label={`Observed ${c.param}`} className="h-8" value={c.observed} onChange={(e) => setChecks((s) => s.map((x, j) => (j === i ? { ...x, observed: e.target.value } : x)))} />}</td>
                  <td className="py-1.5 text-center">{done ? (c.ok ? <CheckCircle2 className="mx-auto size-4 text-success" /> : <XCircle className="mx-auto size-4 text-danger" />) : <Checkbox aria-label={`${c.param} OK`} checked={c.ok} onCheckedChange={(v) => setChecks((s) => s.map((x, j) => (j === i ? { ...x, ok: !!v } : x)))} />}</td>
                  {!done && <td>{checks.length > 1 && <Button variant="ghost" size="icon-sm" aria-label={`Remove check ${i + 1}`} onClick={() => setChecks((s) => s.filter((_, j) => j !== i))}><Trash2 /></Button>}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          {!done && <Button size="sm" variant="ghost" onClick={() => setChecks((s) => [...s, { param: "", spec: "", observed: "", ok: true }])}><Plus /> Add check</Button>}
          <div className="grid grid-cols-3 gap-3">
            <Field label="Inspected" htmlFor="qc-i"><Input id="qc-i" disabled={done} className="text-right font-mono" value={qty.inspected} onChange={(e) => setQty({ ...qty, inspected: e.target.value })} /></Field>
            <Field label="Rejected" htmlFor="qc-r"><Input id="qc-r" disabled={done} className="text-right font-mono" value={qty.rejected} onChange={(e) => setQty({ ...qty, rejected: e.target.value })} /></Field>
            <Field label="Accepted"><p className="h-9 py-2 text-right font-mono">{Math.max(0, Number(qty.inspected || 0) - Number(qty.rejected || 0))}</p></Field>
          </div>
          <Field label={anyFail || Number(qty.rejected) > 0 ? "Remarks / deviation" : "Remarks"} htmlFor="qc-rm"><Textarea id="qc-rm" disabled={done} rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
          {qc.kind === "INCOMING" && !done && <p className="text-xs text-muted">Rejected quantity is taken out of stock and stays open on the purchase order for replacement.</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>{done ? "Close" : "Cancel"}</Button>
            {!done && <>
              {qc.id && <Button variant="outline" disabled={busy} onClick={() => void save(false)}>Save draft</Button>}
              <Button variant="danger" disabled={busy} onClick={() => void save(true, "FAIL")}>Fail</Button>
              {(anyFail || Number(qty.rejected) > 0) && <Button variant="outline" disabled={busy} onClick={() => void save(true, "CONDITIONAL")}>Accept with deviation</Button>}
              <Button variant="primary" disabled={busy || anyFail} onClick={() => void save(true, Number(qty.rejected) > 0 ? "CONDITIONAL" : "PASS")}>{busy && <Loader2 className="animate-spin" />} {Number(qty.rejected) > 0 ? "Record (part rejected)" : "Pass"}</Button>
            </>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export type TcLike = {
  id?: string; workOrderId: string; serialNo: string; testDate: string; status?: string; capacityLph?: number | null; flowRateLph?: string; vacuumMbar?: string; heaterKw?: string; oilTempC?: string;
  bdvBeforeKv?: string; bdvAfterKv?: string; moistureBeforePpm?: string; moistureAfterPpm?: string; tests?: { name: string; spec: string; observed: string; ok: boolean }[]; remarks?: string; witnessedBy?: string; modelName?: string;
};
const FIELDS: { k: keyof TcLike; label: string; unit: string; hint?: string }[] = [
  { k: "flowRateLph", label: "Flow rate", unit: "LPH" }, { k: "vacuumMbar", label: "Vacuum", unit: "mbar", hint: `≤ ${TC_LIMITS.maxVacuumMbar}` },
  { k: "heaterKw", label: "Heater load", unit: "kW" }, { k: "oilTempC", label: "Oil temperature", unit: "°C" },
  { k: "bdvBeforeKv", label: "BDV before", unit: "kV" }, { k: "bdvAfterKv", label: "BDV after", unit: "kV", hint: `≥ ${TC_LIMITS.minBdvAfterKv}` },
  { k: "moistureBeforePpm", label: "Moisture before", unit: "ppm" }, { k: "moistureAfterPpm", label: "Moisture after", unit: "ppm", hint: `≤ ${TC_LIMITS.maxMoistureAfterPpm}` },
];

/** Factory acceptance test of one machine (one certificate per serial number). */
export function TestCertDialog({ tc, serials, onClose, onCancelCert }: { tc: TcLike | null; serials: string[]; onClose: () => void; onCancelCert?: () => void }) {
  const [sendOpen, setSendOpen] = React.useState(false);
  const router = useRouter();
  const [v, setV] = React.useState<TcLike | null>(tc);
  const [busy, setBusy] = React.useState(false);
  if (!tc || !v) return null;
  const done = !!tc.status && tc.status !== "DRAFT";
  const n = (x?: string) => (x === undefined || x === "" ? null : Number(x));
  const live = testCertResult({ capacityLph: v.capacityLph, flowRateLph: n(v.flowRateLph), vacuumMbar: n(v.vacuumMbar), bdvAfterKv: n(v.bdvAfterKv), moistureAfterPpm: n(v.moistureAfterPpm), tests: v.tests });
  const save = async (issue: boolean) => {
    setBusy(true);
    const r = await saveTestCertAction({ id: v.id, workOrderId: v.workOrderId, serialNo: v.serialNo, testDate: v.testDate, flowRateLph: v.flowRateLph, vacuumMbar: v.vacuumMbar, heaterKw: v.heaterKw, oilTempC: v.oilTempC, bdvBeforeKv: v.bdvBeforeKv, bdvAfterKv: v.bdvAfterKv, moistureBeforePpm: v.moistureBeforePpm, moistureAfterPpm: v.moistureAfterPpm, tests: v.tests ?? [], remarks: v.remarks, witnessedBy: v.witnessedBy });
    if (!r.ok) { setBusy(false); return void toast.error(r.error); }
    if (issue) {
      const s = await issueTestCertAction(r.data!.id);
      setBusy(false);
      if (!s.ok) { router.refresh(); return void toast.error(s.error); }
      toast.success("Test certificate issued");
    } else { setBusy(false); toast.success("Test results saved"); }
    onClose();
    router.refresh();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={done ? `Test certificate · ${v.serialNo}` : "Factory acceptance test"} description={`${v.modelName ?? ""}${v.capacityLph ? ` · rated ${v.capacityLph} LPH` : ""}`} className="max-w-2xl">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Serial no." htmlFor="tc-s" required><NativeSelect id="tc-s" disabled={done || !!v.id} value={v.serialNo} onChange={(e) => setV({ ...v, serialNo: e.target.value })}>{serials.map((s) => <option key={s}>{s}</option>)}</NativeSelect></Field>
            <Field label="Test date" htmlFor="tc-d"><Input id="tc-d" type="date" disabled={done} value={v.testDate} onChange={(e) => setV({ ...v, testDate: e.target.value })} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {FIELDS.map((f) => (
              <Field key={f.k} label={`${f.label} (${f.unit})`} htmlFor={`tc-${f.k}`} hint={f.hint}>
                <Input id={`tc-${f.k}`} disabled={done} className="text-right font-mono" value={(v[f.k] as string) ?? ""} onChange={(e) => setV({ ...v, [f.k]: e.target.value })} />
              </Field>
            ))}
          </div>
          <Field label="Witnessed by (customer / inspector)" htmlFor="tc-w"><Input id="tc-w" disabled={done} value={v.witnessedBy ?? ""} onChange={(e) => setV({ ...v, witnessedBy: e.target.value })} /></Field>
          <Field label="Remarks" htmlFor="tc-rm"><Textarea id="tc-rm" disabled={done} rows={2} value={v.remarks ?? ""} onChange={(e) => setV({ ...v, remarks: e.target.value })} /></Field>
          <div className={cn("rounded-md px-3 py-2 text-sm", live.result === "PASS" ? "bg-success-soft text-success" : "bg-danger-soft text-danger")}>
            <Badge tone={live.result === "PASS" ? "success" : "danger"}>{live.result === "PASS" ? "Passes" : "Does not pass"}</Badge> {live.reasons.join(" ")}
            {live.result === "PASS" && (!v.bdvAfterKv || !v.moistureAfterPpm || !v.vacuumMbar) && <span className="text-muted"> Enter BDV, moisture and vacuum to issue.</span>}
          </div>
          <div className="flex justify-end gap-2">
            {done && tc.status === "ISSUED" && onCancelCert && <Button variant="ghost" className="mr-auto text-danger" onClick={onCancelCert}>Cancel certificate</Button>}
            {done && v.id && <Button variant="outline" asChild><a href={`/api/make/test-certs/${v.id}/pdf`} target="_blank" rel="noreferrer">Certificate PDF</a></Button>}
            {done && v.id && tc.status === "ISSUED" && <Button variant="outline" onClick={() => setSendOpen(true)}>Send</Button>}
            {v.id && <SendDocumentDialog open={sendOpen} onOpenChange={setSendOpen} kind="tc" id={v.id} pdfHref={`/api/make/test-certs/${v.id}/pdf`} />}
            <Button variant="ghost" onClick={onClose}>{done ? "Close" : "Cancel"}</Button>
            {!done && <>
              <Button variant="outline" disabled={busy} onClick={() => void save(false)}>Save results</Button>
              <Button variant="primary" disabled={busy || live.result !== "PASS"} onClick={() => void save(true)}>{busy && <Loader2 className="animate-spin" />} Save &amp; issue</Button>
            </>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
