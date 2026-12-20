"use client";
import { SendDocumentDialog } from "@/components/records/send-document-dialog";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Ban, FileDown, FlaskConical, Loader2, Pencil, Plus, Send, Mail } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { NextBestActionBar, type NextAction } from "@/components/ui/next-action";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Combobox } from "@/components/ui/combobox";
import { Attachments, DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { useAction } from "@/components/ui/use-action";
import { FilterChips, ReasonDialog, VERDICT_TONE } from "./common";
import { LAB_STATUS_LABEL } from "@/lib/rent-serve";
import { VERDICT_LABEL, evaluateReading, evaluateValue, limitText, recommendation, type OilParam, type Verdict } from "@/lib/oil";
import { todayIst } from "@/lib/dates";
import { formatDate } from "@/lib/format";
import { labAction, saveLabReportAction } from "@/server/actions/serve";
import type { CustomerPick, EquipmentPick, LabDetail, LabRow } from "@/server/queries/serve";
import { cn } from "@/lib/utils";

const FILTERS: { key: string; label: string; match: (r: LabRow) => boolean }[] = [
  { key: "draft", label: "Drafts", match: (r) => r.status === "DRAFT" },
  { key: "issued", label: "Issued", match: (r) => r.status === "ISSUED" },
  { key: "fail", label: "Action needed", match: (r) => r.status !== "CANCELLED" && r.verdict === "FAIL" },
  { key: "all", label: "All", match: () => true },
];

export type LabPrefill = { customerId?: string; equipmentId?: string; callId?: string };

export function LabList({ rows, preview, params, customers, equipment, canCreate, prefill }: { rows: LabRow[]; preview: LabDetail | null; params: OilParam[]; customers: CustomerPick; equipment: EquipmentPick; canCreate: boolean; prefill: LabPrefill | null }) {
  const router = useRouter();
  const sp = useSearchParams();
  const { selectedId, select } = useSplitSelection();
  const [filter, setFilter] = React.useState("all");
  const [editor, setEditor] = React.useState<null | { lab: LabDetail["lab"] | null }>(prefill && canCreate ? { lab: null } : null);
  const f = FILTERS.find((x) => x.key === filter)!;
  const data = React.useMemo(() => rows.filter(f.match), [rows, f]);
  const columns = React.useMemo<ColumnDef<LabRow, unknown>[]>(() => [
    { accessorKey: "docNo", header: "Report", size: 130, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "customerName", header: "Customer", cell: ({ row }) => <span className="block truncate"><span className="font-medium">{row.original.customerName}</span><span className="block truncate text-xs text-muted">{row.original.equipment || "—"}</span></span> },
    { accessorKey: "sampleNo", header: "Sample", size: 110, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "docDate", header: "Date", size: 100, cell: ({ getValue }) => <span className="font-mono text-xs">{formatDate(String(getValue()))}</span> },
    { accessorKey: "verdict", header: "Verdict", size: 120, cell: ({ getValue }) => <span className={cn("text-xs font-medium", VERDICT_TONE[String(getValue())])}>{VERDICT_LABEL[getValue() as Verdict]}</span> },
    { accessorKey: "status", header: "Status", size: 100, cell: ({ getValue }) => <StatusPill status={LAB_STATUS_LABEL[String(getValue())]!} /> },
  ], []);
  const closeEditor = () => { setEditor(null); if (sp.get("new")) router.replace("/serve/lab"); };
  return (
    <>
      <PageHeader title="Oil lab reports" description="Test results against configurable limits (Settings → Masters → Oil test parameters). The verdict and recommendation fill in as you type."
        actions={canCreate ? <Button variant="primary" onClick={() => setEditor({ lab: null })}><Plus /> New lab report</Button> : undefined} />
      <SplitView
        list={<DataTable data={data} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} searchPlaceholder="Filter by report, sample, customer…" exportFileName="lab-reports"
          toolbar={<FilterChips filters={FILTERS} rows={rows} value={filter} onChange={setFilter} dangerKeys={["fail"]} />}
          emptyState={<EmptyState icon={FlaskConical} title="No lab reports here" description="Record BDV, moisture, acidity and other results for a customer's oil sample." actions={canCreate ? <Button variant="primary" onClick={() => setEditor({ lab: null })}><Plus /> New lab report</Button> : undefined} />} />}
        detailTitle={preview && <span className="font-mono">{preview.lab.docNo}</span>}
        detail={preview && preview.lab.id === selectedId ? <LabView key={preview.lab.id} data={preview} onEdit={() => setEditor({ lab: preview.lab })} /> : null}
      />
      {editor && <LabEditor lab={editor.lab} params={params} customers={customers} equipment={equipment} prefill={prefill} onClose={closeEditor} onSaved={(id) => { setEditor(null); router.replace(`/serve/lab?id=${id}`); }} />}
    </>
  );
}

function LabView({ data, onEdit }: { data: LabDetail; onEdit: () => void }) {
  const { run, busy } = useAction();
  const [cancel, setCancel] = React.useState(false);
  const [sendOpen, setSendOpen] = React.useState(false);
  const l = data.lab;
  const actions: NextAction[] = [];
  if (l.status === "DRAFT" && data.perms.approve) actions.push({ label: "Issue report", icon: Send, primary: true, onClick: () => void run(() => labAction(l.id, { op: "issue" }), { success: "Lab report issued" }) });
  if (data.perms.edit) actions.push({ label: "Edit", icon: Pencil, onClick: onEdit });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={LAB_STATUS_LABEL[l.status]!} />
        <span className={cn("text-sm font-semibold", VERDICT_TONE[l.verdict])}>{VERDICT_LABEL[l.verdict as Verdict]}</span>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" size="sm" asChild><a href={`/api/serve/lab/${l.id}/pdf`} target="_blank" rel="noreferrer"><FileDown /> PDF</a></Button>
          {l.status === "ISSUED" && <Button variant="outline" size="sm" onClick={() => setSendOpen(true)}><Mail /> Send</Button>}
          {l.status !== "CANCELLED" && data.perms.cancel && <Button variant="ghost" size="sm" className="text-danger" onClick={() => setCancel(true)}><Ban /> Cancel</Button>}
        </div>
      </div>
      <SendDocumentDialog open={sendOpen} onOpenChange={setSendOpen} kind="lab" id={l.id} pdfHref={`/api/serve/lab/${l.id}/pdf`} />
      <NextBestActionBar actions={busy ? [] : actions} hint={l.status === "ISSUED" ? `Issued ${l.issuedAt ? formatDate(l.issuedAt) : ""}` : undefined} />
      {l.status === "CANCELLED" && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">Cancelled: {l.cancelledReason}</p>}
      <DL items={[
        ["Customer", l.customerName], ["Equipment", data.equipment ? <Link key="e" className="text-info hover:underline" href={`/serve/equipment?id=${data.equipment.id}`}>{data.equipment.name}</Link> : "—"],
        ["Sample no.", <span key="s" className="font-mono">{l.sampleNo}</span>], ["Sampling point", l.samplePoint || "—"],
        ["Sampled", `${formatDate(l.sampledAt)}${l.sampledBy ? ` by ${l.sampledBy}` : ""}`], ["Received", formatDate(l.receivedAt)],
        ["Service call", data.call ? <Link key="c" className="font-mono text-xs text-info hover:underline" href={`/serve/calls?id=${data.call.id}`}>{data.call.docNo}</Link> : "—"], ["Tested by", l.testedByName || "—"],
      ]} />
      <div>
        <SectionTitle>Results</SectionTitle>
        <table className="w-full text-sm">
          <thead className="text-xs text-muted"><tr className="border-b border-border"><th className="py-1.5 text-left font-medium">Test</th><th className="py-1.5 text-right font-medium">Result</th><th className="py-1.5 pl-3 text-left font-medium">Limit</th><th className="py-1.5 text-left font-medium">Verdict</th></tr></thead>
          <tbody>{l.results.map((r) => (
            <tr key={r.code} className="border-b border-border">
              <td className="py-1.5">{r.name}</td><td className="py-1.5 text-right font-mono">{r.value} <span className="text-xs text-muted">{r.unit}</span></td>
              <td className="py-1.5 pl-3 text-xs text-muted">{limitText(r)}</td><td className={cn("py-1.5 text-xs font-medium", VERDICT_TONE[r.verdict])}>{VERDICT_LABEL[r.verdict as Verdict]}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div><SectionTitle>Remarks</SectionTitle><p className="text-sm">{l.remarks || "—"}</p></div>
      <Attachments entity="LabReport" entityId={l.id} items={data.extras.attachments} canEdit={data.perms.edit} />
      <HistoryList logs={data.extras.logs} />
      <ReasonDialog open={cancel} onOpenChange={setCancel} title={`Cancel ${l.docNo}`} confirmLabel="Cancel report" danger busy={busy} onConfirm={async (t) => (await run(() => labAction(l.id, { op: "cancel", reason: t }), { success: "Lab report cancelled" })) !== false} />
    </div>
  );
}

function LabEditor({ lab, params, customers, equipment, prefill, onClose, onSaved }: { lab: LabDetail["lab"] | null; params: OilParam[]; customers: CustomerPick; equipment: EquipmentPick; prefill: LabPrefill | null; onClose: () => void; onSaved: (id: string) => void }) {
  const { run, busy, errors } = useAction();
  const today = todayIst();
  const [v, setV] = React.useState({
    docDate: lab?.docDate ?? today, customerId: lab?.customerId ?? prefill?.customerId ?? "", equipmentId: lab?.equipmentId ?? prefill?.equipmentId ?? "", callId: lab?.callId ?? prefill?.callId ?? "",
    sampleNo: lab?.sampleNo ?? "", sampledAt: lab?.sampledAt ?? today, receivedAt: lab?.receivedAt ?? today, sampledBy: lab?.sampledBy ?? "", samplePoint: lab?.samplePoint ?? "Bottom valve", remarks: lab?.remarks ?? "", testedByName: lab?.testedByName ?? "",
  });
  const [values, setValues] = React.useState<Record<string, string>>(() => Object.fromEntries(params.map((p) => [p.code, lab?.results.find((r) => r.code === p.code)?.value ?? ""])));
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((p) => ({ ...p, [k]: e.target.value }));
  const res = evaluateReading(params, values);
  const autoRemark = res.results.length ? recommendation(res.verdict, res.results.filter((r) => r.verdict !== "PASS").map((r) => r.code)) : "";
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await run(() => saveLabReportAction({ id: lab?.id, ...v, equipmentId: v.equipmentId || null, callId: v.callId || null, values }), { success: lab ? "Lab report saved" : "Lab report saved as draft" });
    if (r) onSaved(r.id);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={lab ? `Edit ${lab.docNo}` : "New lab report"} description="Leave a test blank if it was not done." className="w-[min(96vw,820px)]">
        <form onSubmit={submit} className="grid gap-4 md:grid-cols-2" noValidate>
          <div className="grid grid-cols-2 content-start gap-3">
            <Field label="Customer" required error={errors.customerId} className="col-span-2"><Combobox value={v.customerId} onChange={(id) => setV((p) => ({ ...p, customerId: id, equipmentId: "" }))} options={customers.map((c) => ({ value: c.id, label: c.name, hint: c.code }))} aria-label="Customer" placeholder="Search customer…" invalid={!!errors.customerId} /></Field>
            <Field label="Equipment" error={errors.equipmentId} className="col-span-2"><NativeSelect value={v.equipmentId} onChange={set("equipmentId")} disabled={!v.customerId}><option value="">— Not registered —</option>{equipment.filter((x) => x.customerId === v.customerId).map((x) => <option key={x.id} value={x.id}>{x.name}{x.serialNo ? ` · ${x.serialNo}` : ""}</option>)}</NativeSelect></Field>
            <Field label="Sample no." htmlFor="l-sample" required error={errors.sampleNo}><Input id="l-sample" value={v.sampleNo} onChange={set("sampleNo")} className="font-mono" /></Field>
            <Field label="Report date" htmlFor="l-date" required error={errors.docDate}><Input id="l-date" type="date" value={v.docDate} onChange={set("docDate")} /></Field>
            <Field label="Sampled on" htmlFor="l-sampled" required error={errors.sampledAt}><Input id="l-sampled" type="date" value={v.sampledAt} onChange={set("sampledAt")} /></Field>
            <Field label="Received on" htmlFor="l-recv" required error={errors.receivedAt}><Input id="l-recv" type="date" value={v.receivedAt} onChange={set("receivedAt")} /></Field>
            <Field label="Sampled by" htmlFor="l-by"><Input id="l-by" value={v.sampledBy} onChange={set("sampledBy")} /></Field>
            <Field label="Sampling point" htmlFor="l-point"><Input id="l-point" value={v.samplePoint} onChange={set("samplePoint")} /></Field>
            <Field label="Tested by" htmlFor="l-tester" className="col-span-2"><Input id="l-tester" value={v.testedByName} onChange={set("testedByName")} placeholder="Defaults to you" /></Field>
          </div>
          <div className="space-y-2">
            <div className="rounded-lg border border-border">
              {params.map((p) => {
                const verdict = evaluateValue(p, values[p.code]);
                return (
                  <label key={p.code} className="flex items-center gap-2 border-b border-border px-3 py-1.5 last:border-0">
                    <span className="min-w-0 flex-1"><span className="block text-sm">{p.name}</span><span className="block text-[11px] text-muted">{limitText(p)}</span></span>
                    <Input value={values[p.code] ?? ""} onChange={(e) => setValues((x) => ({ ...x, [p.code]: e.target.value }))} inputMode="decimal" className="h-8 w-24 text-right font-mono text-sm" aria-label={`${p.name} (${p.unit})`} />
                    <span className="w-10 text-[11px] text-muted">{p.unit}</span>
                    <span className={cn("w-24 text-xs font-medium", verdict && VERDICT_TONE[verdict])}>{verdict ? VERDICT_LABEL[verdict] : ""}</span>
                  </label>
                );
              })}
            </div>
            {errors.values && <p className="text-xs text-danger">{errors.values}</p>}
            {res.results.length > 0 && <p className={cn("rounded-md px-3 py-2 text-sm", res.verdict === "FAIL" ? "bg-danger-soft text-danger" : res.verdict === "WARN" ? "bg-accent-soft text-accent-text" : "bg-success-soft text-success")}><span className="font-semibold">{VERDICT_LABEL[res.verdict]}.</span> {res.flags || "All results within limits."}</p>}
            <Field label="Remarks / recommendation" htmlFor="l-remarks" hint={v.remarks ? undefined : "Left blank, the suggested recommendation is used."}><Textarea id="l-remarks" value={v.remarks} onChange={set("remarks")} rows={2} placeholder={autoRemark} /></Field>
          </div>
          <div className="flex justify-end gap-2 md:col-span-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Save draft</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
