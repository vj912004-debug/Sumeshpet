"use client";
import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Loader2, Pencil, Plus, UserRound, Users } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog, DialogContent, Tabs, TabsContent, TabsList, TabsTrigger, Checkbox } from "@/components/ui/overlay";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect } from "@/components/ui/input";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { Attachments, DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { FilterChips, useNewParam } from "@/components/serve/common";
import { useAction } from "@/components/ui/use-action";
import { DEPARTMENTS } from "@/lib/people";
import { formatDate, formatINR } from "@/lib/format";
import { todayIst } from "@/lib/dates";
import { saveEmployeeAction } from "@/server/actions/people";
import type { EmployeeRow } from "@/server/queries/people";
import type { LogRow, AttachmentRow } from "@/server/queries/record";

type Balance = { type: string; label: string; entitled: number; used: number; pending: number; available: number | null };
type Props = {
  rows: EmployeeRow[]; links: { users: ComboOption[]; techs: ComboOption[] }; extras: { logs: LogRow[]; attachments: AttachmentRow[] } | null;
  balances: Balance[] | null; canEdit: boolean; canCreate: boolean; showPay: boolean;
};

const FILTERS: { key: string; label: string; match: (r: EmployeeRow) => boolean }[] = [
  { key: "active", label: "Active", match: (r) => r.isActive },
  { key: "site", label: "Field technicians", match: (r) => r.isActive && !!r.technicianId },
  { key: "missing", label: "Missing bank / PAN", match: (r) => r.isActive && (!r.bankAccount || !r.ifsc || !r.pan) },
  { key: "left", label: "Left", match: (r) => !r.isActive },
  { key: "all", label: "All", match: () => true },
];

export function EmployeesView({ rows, links, extras, balances, canEdit, canCreate, showPay }: Props) {
  const { selectedId, select } = useSplitSelection();
  const [filter, setFilter] = React.useState("active");
  const [create, setCreate] = useNewParam(canCreate);
  const [edit, setEdit] = React.useState<EmployeeRow | null>(null);
  const f = FILTERS.find((x) => x.key === filter)!;
  const data = React.useMemo(() => rows.filter(f.match), [rows, f]);
  const sel = rows.find((r) => r.id === selectedId) ?? null;
  const columns = React.useMemo<ColumnDef<EmployeeRow, unknown>[]>(() => [
    { accessorKey: "code", header: "Code", size: 90, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "name", header: "Name", cell: ({ row }) => <span className="truncate"><span className="font-medium">{row.original.name}</span><span className="text-muted"> · {row.original.designation}</span></span> },
    { id: "dept", header: "Department", size: 120, accessorFn: (r) => DEPARTMENTS[r.department] ?? r.department },
    { accessorKey: "joinDate", header: "Joined", size: 100, cell: ({ getValue }) => <span className="font-mono text-xs text-muted">{formatDate(String(getValue()))}</span> },
    ...(showPay ? [{ id: "gross", header: "Monthly gross", size: 130, meta: { align: "right" }, accessorFn: (r: EmployeeRow) => r.salary?.gross ?? 0, cell: ({ row }: { row: { original: EmployeeRow } }) => <span className="num font-mono text-xs">{formatINR(row.original.salary?.gross ?? 0, 0)}</span> } as ColumnDef<EmployeeRow, unknown>] : []),
    { id: "flags", header: "", size: 110, cell: ({ row }) => <span className="flex gap-1">{row.original.technicianId && <Badge tone="info">Field</Badge>}{!row.original.isActive && <Badge>Left</Badge>}{row.original.isActive && (!row.original.bankAccount || !row.original.pan) && <Badge tone="attention">KYC</Badge>}</span> },
  ], [showPay]);
  return (
    <>
      <PageHeader title="Employees" description="Staff master for attendance and payroll. Link field staff to their technician record so site days fill attendance automatically."
        actions={canCreate ? <Button variant="primary" onClick={() => setCreate(true)}><Plus /> New employee</Button> : undefined} />
      <SplitView
        list={<DataTable data={data} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} searchPlaceholder="Filter by code, name or department…" exportFileName="employees"
          toolbar={<FilterChips filters={FILTERS} rows={rows} value={filter} onChange={setFilter} dangerKeys={["missing"]} />}
          emptyState={<EmptyState icon={Users} title="No employees here" description="Add staff one by one, or import them from Settings → Import (STERP or Excel)." actions={canCreate ? <Button variant="primary" onClick={() => setCreate(true)}><Plus /> New employee</Button> : undefined} />} />}
        detailTitle={sel && <span>{sel.name}</span>}
        detail={sel ? <EmployeeDetail key={sel.id} e={sel} extras={extras} balances={balances} canEdit={canEdit} showPay={showPay} onEdit={() => setEdit(sel)} /> : null}
      />
      {(create || edit) && <EmployeeDialog initial={edit} links={links} showPay={showPay} nextCode={nextCode(rows)} onClose={() => { setEdit(null); setCreate(false); }} onSaved={(id) => { setEdit(null); setCreate(false, `/people/employees?id=${id}`); }} />}
    </>
  );
}

function nextCode(rows: EmployeeRow[]) {
  const n = rows.map((r) => Number(r.code.replace(/\D/g, ""))).filter(Number.isFinite);
  return `EMP${String((n.length ? Math.max(...n) : 0) + 1).padStart(3, "0")}`;
}

function EmployeeDetail({ e, extras, balances, canEdit, showPay, onEdit }: { e: EmployeeRow; extras: Props["extras"]; balances: Balance[] | null; canEdit: boolean; showPay: boolean; onEdit: () => void }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={e.isActive ? "Active" : "Left"} />
        <span className="text-sm text-muted">{e.designation} · {DEPARTMENTS[e.department] ?? e.department}</span>
        {canEdit && <Button size="sm" className="ml-auto" onClick={onEdit}><Pencil /> Edit</Button>}
      </div>
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          {showPay && <TabsTrigger value="pay">Salary</TabsTrigger>}
          <TabsTrigger value="leave">Leave</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="space-y-4 pt-3">
          <DL items={[
            ["Code", <span key="c" className="font-mono">{e.code}</span>], ["Joined", formatDate(e.joinDate)],
            ["Phone", e.phone || "—"], ["E-mail", e.email || "—"],
            ["PAN", e.pan ? <span key="p" className="font-mono">{e.pan}</span> : <span key="p" className="text-accent-text">Missing</span>], ["UAN (PF)", e.uan || "—"],
            ["ESIC no.", e.esicNo || "—"], ["Bank", e.bankAccount ? `${e.bankName ?? ""} ····${e.bankAccount.slice(-4)} · ${e.ifsc ?? ""}` : <span key="b" className="text-accent-text">Missing</span>],
            ["App login", e.userEmail ?? "—"], ["Technician record", e.technicianName ?? "—"],
            ...(e.exitDate ? [["Left on", formatDate(e.exitDate)] as [string, React.ReactNode]] : []),
          ]} />
        </TabsContent>
        {showPay && e.salary && (
          <TabsContent value="pay" className="space-y-3 pt-3">
            <DL items={[
              ["Basic", formatINR(e.salary.basic)], ["HRA", formatINR(e.salary.hra)], ["Conveyance", formatINR(e.salary.conveyance)], ["Special allowance", formatINR(e.salary.specialAllowance)],
              ["Monthly gross", <strong key="g">{formatINR(e.salary.gross)}</strong>], ["Site allowance / day", formatINR(e.salary.siteAllowanceRate)],
              ["Monthly TDS", formatINR(e.salary.monthlyTds)], ["Statutory", [e.pfApplicable && "PF", e.esiApplicable && "ESI", e.ptApplicable && "PT"].filter(Boolean).join(" · ") || "None"],
            ]} />
            <p className="text-xs text-muted">PF on basic up to ₹15,000; ESI when gross is ₹21,000 or less; Gujarat PT ₹200 from ₹12,000. Payroll applies these each month.</p>
          </TabsContent>
        )}
        <TabsContent value="leave" className="pt-3">
          {balances ? (
            <table className="w-full text-sm">
              <thead className="text-xs text-muted"><tr className="border-b border-border"><th className="py-1.5 text-left font-medium">Type</th><th className="py-1.5 text-right font-medium">Earned</th><th className="py-1.5 text-right font-medium">Taken</th><th className="py-1.5 text-right font-medium">Pending</th><th className="py-1.5 text-right font-medium">Available</th></tr></thead>
              <tbody>{balances.map((b) => <tr key={b.type} className="border-b border-border"><td className="py-1.5">{b.label}</td><td className="py-1.5 text-right font-mono text-xs">{b.available === null ? "—" : b.entitled}</td><td className="py-1.5 text-right font-mono text-xs">{b.used}</td><td className="py-1.5 text-right font-mono text-xs">{b.pending}</td><td className="py-1.5 text-right font-mono text-xs font-semibold">{b.available ?? "—"}</td></tr>)}</tbody>
            </table>
          ) : <p className="text-sm text-muted">No leave data.</p>}
          <p className="mt-2 text-xs text-muted">For the financial year to date. Earned leave accrues monthly.</p>
        </TabsContent>
        <TabsContent value="activity" className="space-y-4 pt-3">
          {extras ? <><Attachments entity="Employee" entityId={e.id} items={extras.attachments} canEdit={canEdit} /><HistoryList logs={extras.logs} /></> : <p className="text-sm text-muted">Loading…</p>}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function EmployeeDialog({ initial, links, showPay, nextCode, onClose, onSaved }: { initial: EmployeeRow | null; links: Props["links"]; showPay: boolean; nextCode: string; onClose: () => void; onSaved: (id: string) => void }) {
  const { run, busy, errors } = useAction();
  const i = initial;
  const [v, setV] = React.useState({
    code: i?.code ?? nextCode, name: i?.name ?? "", designation: i?.designation ?? "", department: i?.department ?? "PRODUCTION", phone: i?.phone ?? "", email: i?.email ?? "",
    joinDate: i?.joinDate ?? todayIst(), exitDate: i?.exitDate ?? "", dob: i?.dob ?? "", gender: i?.gender ?? "", pan: i?.pan ?? "", uan: i?.uan ?? "", esicNo: i?.esicNo ?? "",
    bankName: i?.bankName ?? "", bankAccount: i?.bankAccount ?? "", ifsc: i?.ifsc ?? "", userId: i?.userId ?? "", technicianId: i?.technicianId ?? "",
    basic: i?.salary?.basic ?? "", hra: i?.salary?.hra ?? "", conveyance: i?.salary?.conveyance ?? "", specialAllowance: i?.salary?.specialAllowance ?? "", siteAllowanceRate: i?.salary?.siteAllowanceRate ?? "", monthlyTds: i?.salary?.monthlyTds ?? "",
    pfApplicable: i?.pfApplicable ?? true, esiApplicable: i?.esiApplicable ?? true, ptApplicable: i?.ptApplicable ?? true, isActive: i?.isActive ?? true,
  });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((p) => ({ ...p, [k]: e.target.value }));
  const gross = ["basic", "hra", "conveyance", "specialAllowance"].reduce((s, k) => s + (Number(v[k as keyof typeof v]) || 0), 0);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await run(() => saveEmployeeAction({ ...v, id: i?.id, userId: v.userId || null, technicianId: v.technicianId || null }), { success: i ? "Employee updated" : "Employee added" });
    if (r) onSaved(r.id);
  };
  const F = ({ k, label, required, type = "text", hint, className }: { k: keyof typeof v; label: string; required?: boolean; type?: string; hint?: string; className?: string }) => (
    <Field label={label} htmlFor={`emp-${k}`} required={required} error={errors[k]} hint={hint} className={className}>
      <Input id={`emp-${k}`} type={type} value={String(v[k] ?? "")} onChange={set(k)} aria-invalid={!!errors[k]} inputMode={type === "money" ? "decimal" : undefined} />
    </Field>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={i ? `Edit ${i.name}` : "New employee"} className="w-[min(96vw,760px)]">
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            {F({ k: "code", label: "Employee code", required: true })}
            {F({ k: "name", label: "Full name", required: true, className: "sm:col-span-2" })}
            {F({ k: "designation", label: "Designation", required: true })}
            <Field label="Department" htmlFor="emp-department" required><NativeSelect id="emp-department" value={v.department} onChange={set("department")}>{Object.entries(DEPARTMENTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect></Field>
            {F({ k: "joinDate", label: "Date of joining", required: true, type: "date" })}
            {F({ k: "phone", label: "Mobile" })}
            {F({ k: "email", label: "E-mail", type: "email" })}
            {F({ k: "dob", label: "Date of birth", type: "date" })}
          </div>
          <div><SectionTitle>Statutory and bank</SectionTitle>
            <div className="grid gap-3 sm:grid-cols-3">
              {F({ k: "pan", label: "PAN", hint: "ABCDE1234F" })}{F({ k: "uan", label: "UAN (PF)", hint: "12 digits" })}{F({ k: "esicNo", label: "ESIC no." })}
              {F({ k: "bankName", label: "Bank" })}{F({ k: "bankAccount", label: "Account no." })}{F({ k: "ifsc", label: "IFSC", hint: "SBIN0001234" })}
            </div>
          </div>
          {showPay && (
            <div><SectionTitle>Monthly salary <span className="ml-2 font-mono text-xs font-normal text-muted">gross {formatINR(gross, 0)}</span></SectionTitle>
              <div className="grid gap-3 sm:grid-cols-3">
                {F({ k: "basic", label: "Basic", type: "money" })}{F({ k: "hra", label: "HRA", type: "money" })}{F({ k: "conveyance", label: "Conveyance", type: "money" })}
                {F({ k: "specialAllowance", label: "Special allowance", type: "money" })}{F({ k: "siteAllowanceRate", label: "Site allowance per day", type: "money" })}{F({ k: "monthlyTds", label: "Monthly TDS", type: "money" })}
              </div>
              <div className="mt-3 flex flex-wrap gap-4 text-sm">
                {(["pfApplicable", "esiApplicable", "ptApplicable"] as const).map((k) => (
                  <label key={k} className="flex items-center gap-2"><Checkbox checked={v[k]} onCheckedChange={(c) => setV((p) => ({ ...p, [k]: c === true }))} />{k === "pfApplicable" ? "PF" : k === "esiApplicable" ? "ESI" : "Professional tax"}</label>
                ))}
              </div>
            </div>
          )}
          <div><SectionTitle>Links</SectionTitle>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="App login" htmlFor="emp-user" hint="Lets them apply for leave and see payslips" error={errors.userId}><Combobox id="emp-user" value={v.userId} onChange={(x) => setV((p) => ({ ...p, userId: x }))} options={[{ value: "", label: "— None —" }, ...links.users]} placeholder="None" /></Field>
              <Field label="Technician record" htmlFor="emp-tech" hint="Service visits mark site days" error={errors.technicianId}><Combobox id="emp-tech" value={v.technicianId} onChange={(x) => setV((p) => ({ ...p, technicianId: x }))} options={[{ value: "", label: "— None —" }, ...links.techs]} placeholder="None" /></Field>
            </div>
          </div>
          {i && (
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex items-center gap-2 text-sm sm:col-span-1"><Checkbox checked={v.isActive} onCheckedChange={(c) => setV((p) => ({ ...p, isActive: c === true }))} /> Active</label>
              {!v.isActive && F({ k: "exitDate", label: "Last working day", type: "date", required: true })}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <UserRound />} Save</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
