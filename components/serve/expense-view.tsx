"use client";
import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Check, IndianRupee, Loader2, Plus, ReceiptIndianRupee, Trash2, X } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { EmptyState } from "@/components/ui/empty-state";
import { NextBestActionBar, type NextAction } from "@/components/ui/next-action";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { DL, SectionTitle } from "@/components/records/record-extras";
import { useAction } from "@/components/ui/use-action";
import { FilterChips, ReasonDialog, useNewParam } from "./common";
import { EXPENSE_KIND_LABEL, EXPENSE_STATUS_LABEL } from "@/lib/rent-serve";
import { todayIst } from "@/lib/dates";
import { formatDate, formatINR } from "@/lib/format";
import { decideExpenseAction, submitExpenseAction } from "@/server/actions/serve";
import type { ExpenseData, ExpenseRow } from "@/server/queries/serve";

const FILTERS: { key: string; label: string; match: (r: ExpenseRow) => boolean }[] = [
  { key: "pending", label: "To approve", match: (r) => r.status === "SUBMITTED" },
  { key: "approved", label: "To pay", match: (r) => r.status === "APPROVED" },
  { key: "paid", label: "Paid", match: (r) => r.status === "PAID" },
  { key: "rejected", label: "Rejected", match: (r) => r.status === "REJECTED" },
  { key: "all", label: "All", match: () => true },
];

export function ExpenseList({ data, canCreate }: { data: ExpenseData; canCreate: boolean }) {
  const { selectedId, select } = useSplitSelection();
  const [filter, setFilter] = React.useState(data.approver ? "pending" : "all");
  const [create, setCreate] = useNewParam(canCreate);
  const f = FILTERS.find((x) => x.key === filter)!;
  const rows = React.useMemo(() => data.rows.filter(f.match), [data.rows, f]);
  const selected = data.rows.find((r) => r.id === selectedId) ?? null;
  const columns = React.useMemo<ColumnDef<ExpenseRow, unknown>[]>(() => [
    { accessorKey: "docNo", header: "Claim", size: 130, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "technician", header: "Technician", cell: ({ row }) => <span className="block truncate"><span className="font-medium">{row.original.technician}</span><span className="block text-xs text-muted">{row.original.visitNo ? `${row.original.visitNo} · ${row.original.callNo}` : row.original.note || "—"}</span></span> },
    { accessorKey: "claimDate", header: "Date", size: 100, cell: ({ getValue }) => <span className="font-mono text-xs">{formatDate(String(getValue()))}</span> },
    { accessorKey: "total", header: "Amount", size: 110, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={String(getValue())} /> },
    { accessorKey: "status", header: "Status", size: 100, cell: ({ getValue }) => <StatusPill status={EXPENSE_STATUS_LABEL[String(getValue())]!} /> },
  ], []);
  return (
    <>
      <PageHeader title="Expense claims" description={data.approver ? "Travel, stay and daily allowance claimed by technicians — approve, then mark paid." : "Your travel, stay and daily allowance claims."}
        actions={canCreate && data.techs.length > 0 ? <Button variant="primary" onClick={() => setCreate(true)}><Plus /> New claim</Button> : undefined} />
      <SplitView
        list={<DataTable data={rows} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} searchPlaceholder="Filter by claim, technician, job…" exportFileName="expense-claims"
          toolbar={<FilterChips filters={FILTERS} rows={data.rows} value={filter} onChange={setFilter} />}
          emptyState={<EmptyState icon={ReceiptIndianRupee} title="No claims here" description="Technicians add expenses at the end of the site report in the app, or file a claim here." />} />}
        detailTitle={selected && <span className="font-mono">{selected.docNo}</span>}
        detail={selected ? <ExpenseDetail key={selected.id} row={selected} approver={data.approver} /> : null}
      />
      {create && <ExpenseDialog data={data} onClose={() => setCreate(false)} />}
    </>
  );
}

function ExpenseDetail({ row, approver }: { row: ExpenseRow; approver: boolean }) {
  const { run, busy } = useAction();
  const [reject, setReject] = React.useState(false);
  const actions: NextAction[] = [];
  if (approver && row.status === "SUBMITTED") {
    actions.push({ label: "Approve", icon: Check, primary: true, onClick: () => void run(() => decideExpenseAction(row.id, "APPROVED"), { success: "Claim approved" }) });
    actions.push({ label: "Reject", icon: X, onClick: () => setReject(true) });
  }
  if (approver && row.status === "APPROVED") actions.push({ label: "Mark paid", icon: IndianRupee, primary: true, onClick: () => void run(() => decideExpenseAction(row.id, "PAID"), { success: "Marked paid" }) });
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2"><StatusPill status={EXPENSE_STATUS_LABEL[row.status]!} /><span className="ml-auto font-mono text-lg font-semibold">{formatINR(row.total)}</span></div>
      <NextBestActionBar actions={busy ? [] : actions} hint={row.decidedBy ? `${EXPENSE_STATUS_LABEL[row.status]} by ${row.decidedBy}${row.comment ? ` — “${row.comment}”` : ""}` : row.status === "SUBMITTED" && !approver ? "Waiting for the service manager" : undefined} />
      <DL items={[["Technician", row.technician], ["Date", formatDate(row.claimDate)], ["Job", row.visitNo ? <span key="j">{row.visitNo}{row.callId && <> · <Link className="font-mono text-xs text-info hover:underline" href={`/serve/calls?id=${row.callId}`}>{row.callNo}</Link></>}</span> : "—"], ["Note", row.note || "—"]]} />
      <div>
        <SectionTitle>Expenses</SectionTitle>
        <table className="w-full text-sm"><tbody>
          {row.lines.map((l, i) => <tr key={i} className="border-b border-border"><td className="py-1.5 text-xs text-muted">{EXPENSE_KIND_LABEL[l.kind]}</td><td className="py-1.5">{l.description}</td><td className="py-1.5 text-right"><Amount value={l.amount} /></td></tr>)}
          <tr><td colSpan={2} className="py-1.5 font-medium">Total</td><td className="py-1.5 text-right font-semibold"><Amount value={row.total} /></td></tr>
        </tbody></table>
      </div>
      <ReasonDialog open={reject} onOpenChange={setReject} title={`Reject ${row.docNo}`} label="Why is it rejected?" confirmLabel="Reject claim" danger busy={busy} onConfirm={async (t) => (await run(() => decideExpenseAction(row.id, "REJECTED", t), { success: "Claim rejected" })) !== false} />
    </div>
  );
}

function ExpenseDialog({ data, onClose }: { data: ExpenseData; onClose: () => void }) {
  const { run, busy, errors } = useAction();
  const [technicianId, setTech] = React.useState(data.myTechId ?? data.techs[0]?.id ?? "");
  const [claimDate, setDate] = React.useState(todayIst());
  const [visitId, setVisit] = React.useState("");
  const [note, setNote] = React.useState("");
  const [lines, setLines] = React.useState([{ kind: "TRAVEL" as const as string, description: "", amount: "" }]);
  const total = lines.reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await run(() => submitExpenseAction({ technicianId, claimDate, visitId: visitId || null, note, lines: lines.filter((l) => l.description || l.amount).map((l) => ({ ...l, kind: l.kind as "TRAVEL" })) }), { success: "Claim submitted" });
    if (r) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="New expense claim" className="w-[min(94vw,640px)]">
        <form onSubmit={submit} className="space-y-3" noValidate>
          <div className="grid grid-cols-2 gap-3">
            {data.approver && <Field label="Technician"><NativeSelect value={technicianId} onChange={(e) => setTech(e.target.value)}>{data.techs.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</NativeSelect></Field>}
            <Field label="Date" htmlFor="x-date" error={errors.claimDate}><Input id="x-date" type="date" value={claimDate} onChange={(e) => setDate(e.target.value)} /></Field>
            <Field label="Job" className={data.approver ? "col-span-2" : ""}><NativeSelect value={visitId} onChange={(e) => setVisit(e.target.value)}><option value="">— Not for a specific job —</option>{data.visits.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</NativeSelect></Field>
          </div>
          <div className="space-y-1.5">
            {lines.map((l, i) => (
              <div key={i} className="flex gap-1.5">
                <NativeSelect value={l.kind} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, kind: e.target.value } : y)))} className="w-40" aria-label={`Kind ${i + 1}`}>{Object.entries(EXPENSE_KIND_LABEL).map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}</NativeSelect>
                <Input value={l.description} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, description: e.target.value } : y)))} placeholder="e.g. Bus Vadodara–Bharuch" aria-label={`Description ${i + 1}`} />
                <Input value={l.amount} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)))} inputMode="decimal" placeholder="₹" className="w-28 text-right font-mono" aria-label={`Amount ${i + 1}`} />
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button>
              </div>
            ))}
            <div className="flex items-center justify-between"><Button type="button" variant="ghost" size="sm" onClick={() => setLines((x) => [...x, { kind: "LOCAL", description: "", amount: "" }])}><Plus /> Add line</Button><span className="text-sm">Total <span className="font-mono font-semibold">{formatINR(total)}</span></span></div>
            {(errors.lines || errors["lines.0.amount"]) && <p className="text-xs text-danger">{errors.lines ?? errors["lines.0.amount"]}</p>}
          </div>
          <Field label="Note" htmlFor="x-note"><Textarea id="x-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Submit claim</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
