"use client";
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { Dialog, DialogContent, Checkbox } from "@/components/ui/overlay";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { useAction } from "@/components/ui/use-action";
import { CALL_KIND_LABEL, CALL_STATUS_LABEL } from "@/lib/rent-serve";
import { formatDate, formatDateTime } from "@/lib/format";
import { portalRaiseCall } from "@/server/actions/portal";
import { Card, Empty, PdfLink, PortalTitle } from "./portal-ui";

type Call = { id: string; docNo: string; reportedAt: string; kind: string; priority: string; status: string; description: string; resolution: string | null; equipment: string | null; resolvedAt: string | null; visits: { docNo: string; plannedDate: string; status: string; reportId: string | null; reportNo: string | null }[] };

export function ServicePortal({ calls, equipment }: { calls: Call[]; equipment: { id: string; label: string }[] }) {
  const params = useSearchParams();
  const router = useRouter();
  const [open, setOpen] = React.useState(params.get("new") === "1");
  const [done, setDone] = React.useState<string | null>(null);
  return (
    <>
      <PortalTitle title="Service" sub="Raise a breakdown or service request and follow it until it is closed." action={<Button variant="primary" onClick={() => setOpen(true)}><Wrench /> Raise a service call</Button>} />
      {done && <p role="status" className="mb-3 flex items-center gap-2 rounded-md bg-success-soft px-3 py-2 text-sm text-success"><CheckCircle2 className="size-4" /> Call {done} is registered. Our service team will contact you shortly.</p>}
      {calls.length === 0 ? <Empty>No service calls yet.</Empty> : (
        <div className="space-y-3">{calls.map((c) => (
          <Card key={c.id}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-semibold">{c.docNo}</span><StatusPill status={CALL_STATUS_LABEL[c.status] ?? c.status} />
              <span className="text-xs text-muted">{CALL_KIND_LABEL[c.kind] ?? c.kind} · reported {formatDateTime(c.reportedAt)}</span>
            </div>
            <p className="mt-1 text-sm">{c.description}</p>
            {c.equipment && <p className="text-xs text-muted">{c.equipment}</p>}
            {c.visits.length > 0 && <ul className="mt-2 space-y-0.5 text-xs">{c.visits.map((v) => <li key={v.docNo} className="flex items-center gap-2"><span className="text-muted">Visit {formatDate(v.plannedDate)}</span><span>{v.status.toLowerCase().replace("_", " ")}</span>{v.reportId && <><span className="font-mono">{v.reportNo}</span><PdfLink kind="site" id={v.reportId} label={v.reportNo ?? "report"} /></>}</li>)}</ul>}
            {c.resolution && <p className="mt-2 text-sm"><span className="text-muted">Resolution:</span> {c.resolution}</p>}
          </Card>
        ))}</div>
      )}
      {open && <RaiseDialog equipment={equipment} onClose={() => { setOpen(false); if (params.get("new")) router.replace("/portal/service"); }} onDone={(no) => { setDone(no); setOpen(false); router.replace("/portal/service"); }} />}
    </>
  );
}

function RaiseDialog({ equipment, onClose, onDone }: { equipment: { id: string; label: string }[]; onClose: () => void; onDone: (docNo: string) => void }) {
  const { run, busy, errors } = useAction();
  const [v, setV] = React.useState({ equipmentId: "", description: "", contactName: "", contactPhone: "", urgent: false });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Raise a service call" description="Tell us what happened. We reply within the response time of your contract or AMC." className="w-[min(94vw,520px)]">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => portalRaiseCall({ ...v, equipmentId: v.equipmentId || null })); if (r) onDone(r.docNo); }}>
          {equipment.length > 0 && <Field label="Machine / equipment" htmlFor="pc-eq" error={errors.equipmentId}><NativeSelect id="pc-eq" value={v.equipmentId} onChange={(e) => setV({ ...v, equipmentId: e.target.value })}><option value="">Not sure / other</option>{equipment.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</NativeSelect></Field>}
          <Field label="What is the problem?" htmlFor="pc-desc" required error={errors.description}><Textarea id="pc-desc" rows={4} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} placeholder="e.g. Vacuum not building beyond 5 mbar since this morning" /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Contact person at site" htmlFor="pc-name" required error={errors.contactName}><Input id="pc-name" value={v.contactName} onChange={(e) => setV({ ...v, contactName: e.target.value })} /></Field>
            <Field label="Phone" htmlFor="pc-phone" required error={errors.contactPhone}><Input id="pc-phone" type="tel" value={v.contactPhone} onChange={(e) => setV({ ...v, contactPhone: e.target.value })} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={v.urgent} onCheckedChange={(c) => setV({ ...v, urgent: c === true })} /> Urgent: the machine is down</label>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Send</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
