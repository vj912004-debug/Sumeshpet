"use client";
import { useNewParam } from "@/components/serve/common";
import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Ban, BookCheck, CheckCircle2, Download, FileText, Landmark, Loader2, Play, Wallet } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { Amount } from "@/components/ui/amount";
import { EmptyState } from "@/components/ui/empty-state";
import { NextBestActionBar, type NextAction } from "@/components/ui/next-action";
import { Dialog, DialogContent, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect } from "@/components/ui/input";
import { Attachments, HistoryList } from "@/components/records/record-extras";
import { ReasonDialog } from "@/components/serve/common";
import { useAction } from "@/components/ui/use-action";
import { periodLabel } from "@/lib/people";
import { formatINR } from "@/lib/format";
import { todayIst } from "@/lib/dates";
import { approvePayrollAction, cancelPayrollAction, generatePayrollAction, markPayrollPaidAction, postPayrollAction, setOtherDeductionAction } from "@/server/actions/people";
import type { listPayrollRuns, PayrollRunView } from "@/server/queries/people";
import type { LogRow, AttachmentRow } from "@/server/queries/record";

type Run = Awaited<ReturnType<typeof listPayrollRuns>>[number];
type Perms = { create: boolean; edit: boolean; approve: boolean; cancel: boolean; export: boolean };
const STATUS: Record<string, string> = { DRAFT: "Draft", APPROVED: "Approved", POSTED: "Posted", CANCELLED: "Cancelled" };
const lastMonth = () => { const [y, m] = todayIst().split("-").map(Number); return new Date(Date.UTC(y!, m! - 2, 1)).toISOString().slice(0, 7); };

export function PayrollView({ runs, run, extras, banks, perms }: { runs: Run[]; run: PayrollRunView | null; extras: { logs: LogRow[]; attachments: AttachmentRow[] } | null; banks: { value: string; label: string }[]; perms: Perms }) {
  const { selectedId, select } = useSplitSelection();
  const { run: act, busy } = useAction();
  const [gen, setGen] = useNewParam(perms.create);
  const [period, setPeriod] = React.useState(lastMonth());
  const [warnings, setWarnings] = React.useState<string[]>([]);
  const columns = React.useMemo<ColumnDef<Run, unknown>[]>(() => [
    { accessorKey: "period", header: "Month", size: 140, cell: ({ getValue }) => <span className="font-medium">{periodLabel(String(getValue()))}</span> },
    { accessorKey: "docNo", header: "Run", size: 120, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "employees", header: "Staff", size: 70, meta: { align: "right" } },
    { accessorKey: "gross", header: "Gross", size: 120, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={String(getValue())} /> },
    { accessorKey: "net", header: "Net pay", size: 120, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={String(getValue())} /> },
    { accessorKey: "employerCost", header: "Cost to company", size: 130, meta: { align: "right" }, cell: ({ getValue }) => <Amount value={String(getValue())} /> },
    { id: "status", header: "Status", size: 120, accessorFn: (r) => r.status, cell: ({ row }) => <StatusPill status={row.original.status === "POSTED" && row.original.paidAt ? "Paid" : STATUS[row.original.status]!} /> },
  ], []);
  const generate = async () => {
    const r = await act(() => generatePayrollAction({ period }), { success: `Payroll for ${periodLabel(period)} calculated` });
    if (r) { setGen(false); setWarnings(r.warnings); select(r.id); }
  };
  return (
    <>
      <PageHeader title="Payroll" description="Monthly salary from attendance: PF, ESI, Gujarat PT and TDS. Approve to lock attendance, post the salary journal, then record the bank payment."
        actions={perms.create ? <Button variant="primary" onClick={() => setGen(true)}><Play /> Run payroll</Button> : undefined} />
      {warnings.length > 0 && <div role="status" className="mb-3 rounded-md bg-accent-soft px-3 py-2 text-sm text-accent-text"><p className="font-medium">Check before approving:</p><ul className="list-disc pl-5">{warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>}
      <SplitView
        list={<DataTable data={runs} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} searchPlaceholder="Filter by month or run…" exportFileName="payroll-runs"
          emptyState={<EmptyState icon={Wallet} title="No payroll runs yet" description="Mark attendance for the month, then run payroll." actions={perms.create ? <Button variant="primary" onClick={() => setGen(true)}><Play /> Run payroll</Button> : undefined} />} />}
        detailTitle={run && <span>{periodLabel(run.period)} <span className="font-mono text-xs text-muted">{run.docNo}</span></span>}
        detail={run && run.id === selectedId ? <RunDetail key={run.id} run={run} extras={extras} banks={banks} perms={perms} /> : null}
      />
      <Dialog open={gen} onOpenChange={setGen}>
        <DialogContent title="Run payroll" description="Calculates every active employee from the month's attendance. You can re-run a draft after fixing attendance." className="w-[min(94vw,420px)]">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void generate(); }}>
            <Field label="Month" htmlFor="pr-period" required><Input id="pr-period" type="month" value={period} max={todayIst().slice(0, 7)} onChange={(e) => setPeriod(e.target.value)} /></Field>
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setGen(false)}>Cancel</Button><Button type="submit" variant="primary" disabled={busy || !period}>{busy && <Loader2 className="animate-spin" />}Calculate</Button></div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function RunDetail({ run, extras, banks, perms }: { run: PayrollRunView; extras: { logs: LogRow[]; attachments: AttachmentRow[] } | null; banks: { value: string; label: string }[]; perms: Perms }) {
  const { run: act, busy } = useAction();
  const [cancel, setCancel] = React.useState(false);
  const [pay, setPay] = React.useState(false);
  const [ded, setDed] = React.useState<PayrollRunView["lines"][number] | null>(null);
  const t = run.totals;
  const actions: NextAction[] = [];
  let hint: string | undefined;
  if (run.status === "DRAFT" && perms.approve) actions.push({ label: "Approve payroll", icon: CheckCircle2, primary: true, onClick: () => void act(() => approvePayrollAction(run.id), { success: "Approved — attendance for the month is locked" }) });
  if (run.status === "DRAFT" && !perms.approve) hint = "Waiting for approval by accounts or the owner";
  if (run.status === "APPROVED" && perms.approve) actions.push({ label: "Post salary journal", icon: BookCheck, primary: true, onClick: () => void act(() => postPayrollAction(run.id), { success: "Salary journal posted" }) });
  if (run.status === "POSTED" && !run.paidAt && perms.approve) actions.push({ label: `Record bank payment (${formatINR(t.net, 0)})`, icon: Landmark, primary: true, onClick: () => setPay(true) });
  if (["APPROVED", "POSTED"].includes(run.status) && perms.export) actions.push({ label: "Bank file + PF/ESI", icon: Download, onClick: () => { window.location.href = `/api/people/payroll/${run.id}/bank`; } });
  if (run.paidAt) hint = `Paid on ${run.paidAt.toString().slice(0, 10)}`;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={run.paidAt ? "Paid" : STATUS[run.status]!} />
        {run.journal && <Link className="font-mono text-xs text-info hover:underline" href={`/money/ledgers?voucher=${run.journal.id}`}>{run.journal.docNo}</Link>}
        {run.payment && <Link className="font-mono text-xs text-info hover:underline" href={`/money/ledgers?voucher=${run.payment.id}`}>{run.payment.docNo}</Link>}
        {run.status !== "CANCELLED" && !run.paidAt && perms.cancel && <Button size="sm" variant="ghost" className="ml-auto text-danger" onClick={() => setCancel(true)}><Ban /> Cancel run</Button>}
      </div>
      <NextBestActionBar actions={busy ? [] : actions} hint={hint} />
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[["Gross", t.gross], ["Deductions", t.totalDeductions], ["Net pay", t.net], ["Employer PF + ESI", t.pfEmployer + t.esiEmployer]].map(([l, v]) => (
          <div key={String(l)} className="rounded-md border border-border px-3 py-2"><dt className="text-xs text-muted">{l}</dt><dd className="num font-mono text-sm font-semibold">{formatINR(Number(v), 0)}</dd></div>
        ))}
      </dl>
      <Tabs defaultValue="lines">
        <TabsList><TabsTrigger value="lines">Employees <span className="ml-1 font-mono text-subtle">{run.lines.length}</span></TabsTrigger><TabsTrigger value="statutory">Statutory</TabsTrigger><TabsTrigger value="activity">Activity</TabsTrigger></TabsList>
        <TabsContent value="lines" className="pt-3">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-muted"><tr className="border-b border-border">{["Employee", "Paid days", "Site", "Gross", "PF", "ESI", "PT", "TDS", "Other", "Net", ""].map((h, i) => <th key={i} scope="col" className={`py-1.5 font-medium ${i === 0 ? "text-left" : "text-right"}`}>{h}</th>)}</tr></thead>
              <tbody>{run.lines.map((l) => (
                <tr key={l.id} className="border-b border-border">
                  <th scope="row" className="py-1.5 text-left font-normal"><span className="font-medium">{l.empName}</span> <span className="font-mono text-subtle">{l.empCode}</span>{l.lopDays > 0 && <span className="ml-1 text-danger">LOP {l.lopDays}</span>}</th>
                  <td className="text-right font-mono">{l.paidDays}/{l.daysInMonth}</td><td className="text-right font-mono">{l.siteDays || ""}</td>
                  <td className="text-right font-mono">{formatINR(l.gross, 0)}</td><td className="text-right font-mono">{formatINR(l.pfEmployee, 0)}</td><td className="text-right font-mono">{formatINR(l.esiEmployee, 0)}</td>
                  <td className="text-right font-mono">{formatINR(l.pt, 0)}</td><td className="text-right font-mono">{formatINR(l.tds, 0)}</td>
                  <td className="text-right font-mono">{run.status === "DRAFT" && perms.edit ? <button type="button" className="cursor-pointer text-info hover:underline" onClick={() => setDed(l)} aria-label={`Other deduction for ${l.empName}`}>{formatINR(l.otherDeduction, 0)}</button> : formatINR(l.otherDeduction, 0)}</td>
                  <td className="text-right font-mono font-semibold">{formatINR(l.net, 0)}</td>
                  <td className="pl-2 text-right"><a className="inline-flex text-info hover:underline" href={`/api/people/payroll/${run.id}/payslip/${l.id}`} target="_blank" rel="noreferrer" aria-label={`Payslip for ${l.empName}`}><FileText className="size-3.5" /></a></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </TabsContent>
        <TabsContent value="statutory" className="space-y-2 pt-3 text-sm">
          {[["Employee PF (12%)", t.pfEmployee], ["Employer PF + EPS", t.pfEmployer], ["Employee ESI (0.75%)", t.esiEmployee], ["Employer ESI (3.25%)", t.esiEmployer], ["Professional tax", t.pt], ["TDS on salary", t.tds]].map(([l, v]) => (
            <div key={String(l)} className="flex justify-between border-b border-border py-1"><span>{l}</span><span className="font-mono">{formatINR(Number(v))}</span></div>
          ))}
          <p className="text-xs text-muted">Pay PF and ESI by the 15th, PT and TDS by the 7th of the next month. The bank file includes ECR-style PF and ESI sheets.</p>
        </TabsContent>
        <TabsContent value="activity" className="space-y-4 pt-3">
          {extras && <><Attachments entity="PayrollRun" entityId={run.id} items={extras.attachments} canEdit={perms.edit} /><HistoryList logs={extras.logs} /></>}
        </TabsContent>
      </Tabs>
      <ReasonDialog open={cancel} onOpenChange={setCancel} title={`Cancel ${run.docNo}`} description="Reverses the salary journal (if posted) and unlocks attendance for the month." confirmLabel="Cancel payroll" danger busy={busy}
        onConfirm={async (r) => (await act(() => cancelPayrollAction({ id: run.id, reason: r }), { success: "Payroll cancelled" })) !== false} />
      {pay && <PayDialog run={run} banks={banks} onClose={() => setPay(false)} />}
      {ded && <DeductionDialog line={ded} onClose={() => setDed(null)} />}
    </div>
  );
}

function PayDialog({ run, banks, onClose }: { run: PayrollRunView; banks: { value: string; label: string }[]; onClose: () => void }) {
  const { run: act, busy, errors } = useAction();
  const [v, setV] = React.useState({ bankAccountId: banks.find((b) => !/cash/i.test(b.label))?.value ?? "", date: todayIst(), reference: "" });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Record salary payment" description={`Net pay ${formatINR(run.totals.net)} — Dr Salary payable, Cr bank.`} className="w-[min(94vw,440px)]">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if ((await act(() => markPayrollPaidAction({ id: run.id, ...v }), { success: "Salary payment recorded" })) !== false) onClose(); }}>
          <Field label="Paid from" htmlFor="pay-bank" required error={errors.bankAccountId}><NativeSelect id="pay-bank" value={v.bankAccountId} onChange={(e) => setV((p) => ({ ...p, bankAccountId: e.target.value }))}><option value="">Pick…</option>{banks.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}</NativeSelect></Field>
          <Field label="Date" htmlFor="pay-date" required error={errors.date}><Input id="pay-date" type="date" value={v.date} onChange={(e) => setV((p) => ({ ...p, date: e.target.value }))} /></Field>
          <Field label="Bank reference" htmlFor="pay-ref"><Input id="pay-ref" value={v.reference} onChange={(e) => setV((p) => ({ ...p, reference: e.target.value }))} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy || !v.bankAccountId}>{busy && <Loader2 className="animate-spin" />}Record payment</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeductionDialog({ line, onClose }: { line: PayrollRunView["lines"][number]; onClose: () => void }) {
  const { run: act, busy, errors } = useAction();
  const [amount, setAmount] = React.useState(String(line.otherDeduction || ""));
  const [note, setNote] = React.useState(line.note ?? "");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Other deduction · ${line.empName}`} description="Advance recovery, canteen, loan EMI… Net pay is recalculated." className="w-[min(94vw,420px)]">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if ((await act(() => setOtherDeductionAction({ lineId: line.id, amount: amount || "0", note }), { success: "Deduction saved" })) !== false) onClose(); }}>
          <Field label="Amount (₹)" htmlFor="ded-amt" error={errors.amount ?? errors.otherDeduction}><Input id="ded-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
          <Field label="Note (shown on the payslip)" htmlFor="ded-note"><Input id="ded-note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>Save</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
