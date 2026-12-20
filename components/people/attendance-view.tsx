"use client";
import { useNewParam } from "@/components/serve/common";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarCheck2, CalendarPlus, Check, ChevronLeft, ChevronRight, HardHat, Loader2, Lock, Trash2, X } from "lucide-react";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { Badge, StatusPill } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog, DialogContent, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, Tabs, TabsContent, TabsList, TabsTrigger, Checkbox } from "@/components/ui/overlay";
import { Field } from "@/components/ui/field";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Combobox, type ComboOption } from "@/components/ui/combobox";
import { ReasonDialog } from "@/components/serve/common";
import { useAction } from "@/components/ui/use-action";
import { ATTENDANCE_STATUS, DEPARTMENTS, LEAVE_TYPES, periodLabel } from "@/lib/people";
import { formatDate } from "@/lib/format";
import { todayIst } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { applyLeaveAction, cancelLeaveAction, decideLeaveAction, deleteHolidayAction, markAllPresentAction, saveHolidayAction, setAttendanceAction, syncSiteDaysAction } from "@/server/actions/people";
import type { attendanceMonth, listLeaves } from "@/server/queries/people";

type Month = Awaited<ReturnType<typeof attendanceMonth>>;
type Leaves = Awaited<ReturnType<typeof listLeaves>>;
type Perms = { edit: boolean; create: boolean; approve: boolean };

const TONE: Record<string, string> = {
  P: "bg-success-soft text-success", A: "bg-danger-soft text-danger", H: "bg-accent-soft text-accent-text", L: "bg-info-soft text-info", W: "text-subtle", O: "text-subtle",
};
const DOW = ["S", "M", "T", "W", "T", "F", "S"];
const shift = (period: string, by: number) => { const [y, m] = period.split("-").map(Number); return new Date(Date.UTC(y!, m! - 1 + by, 1)).toISOString().slice(0, 7); };

export function AttendanceView({ month, leaves, employees, dept, tab, perms }: { month: Month; leaves: Leaves; employees: ComboOption[]; dept: string; tab: string; perms: Perms }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const go = (patch: Record<string, string>) => { const p = new URLSearchParams(params.toString()); for (const [k, v] of Object.entries(patch)) { if (v) p.set(k, v); else p.delete(k); } router.replace(`${pathname}?${p.toString()}`); };
  const pending = leaves.rows.filter((l) => l.status === "PENDING").length;
  const [apply, setApply] = useNewParam(!!leaves.own || perms.create);
  return (
    <>
      <PageHeader title="Attendance & leave" description="Mark the month, approve leave and keep the holiday list. Payroll reads this; an approved payroll locks its month."
        actions={<Button variant="primary" onClick={() => setApply(true)} disabled={!leaves.own && !perms.create}><CalendarPlus /> Apply for leave</Button>} />
      <Tabs value={tab} onValueChange={(t) => go({ tab: t === "month" ? "" : t })}>
        <TabsList>
          <TabsTrigger value="month">Month</TabsTrigger>
          <TabsTrigger value="leave">Leave {pending > 0 && <Badge tone="attention" className="ml-1">{pending}</Badge>}</TabsTrigger>
          <TabsTrigger value="holidays">Holidays</TabsTrigger>
        </TabsList>
        <TabsContent value="month" className="pt-3"><MonthGrid month={month} dept={dept} perms={perms} go={go} /></TabsContent>
        <TabsContent value="leave" className="pt-3"><LeaveList leaves={leaves} perms={perms} /></TabsContent>
        <TabsContent value="holidays" className="pt-3"><Holidays month={month} perms={perms} /></TabsContent>
      </Tabs>
      {apply && <ApplyLeaveDialog own={leaves.own} employees={perms.create ? employees : []} balances={leaves.balances} onClose={() => setApply(false)} />}
    </>
  );
}

function MonthGrid({ month, dept, perms, go }: { month: Month; dept: string; perms: Perms; go: (p: Record<string, string>) => void }) {
  const { run, busy } = useAction();
  const today = month.today;
  const editable = perms.edit && !month.locked;
  const holidayName = new Map(month.holidays.map((h) => [h.date, h.name]));
  const totals = month.rows.reduce((t, r) => ({ unmarked: t.unmarked + r.summary.unmarked, site: t.site + r.summary.siteDays, lop: t.lop + r.summary.lopDays }), { unmarked: 0, site: 0, lop: 0 });
  const set = (employeeId: string, date: string, status: string | null, atSite?: boolean) => void run(() => setAttendanceAction({ employeeId, date, status, atSite }), {});
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" aria-label="Previous month" onClick={() => go({ period: shift(month.period, -1) })}><ChevronLeft /></Button>
          <span className="min-w-36 text-center text-sm font-semibold">{periodLabel(month.period)}</span>
          <Button size="icon" variant="ghost" aria-label="Next month" disabled={month.period >= today.slice(0, 7)} onClick={() => go({ period: shift(month.period, 1) })}><ChevronRight /></Button>
        </div>
        <NativeSelect aria-label="Department" value={dept} onChange={(e) => go({ dept: e.target.value })} className="w-40">
          <option value="">All departments</option>{Object.entries(DEPARTMENTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </NativeSelect>
        {month.locked && <Badge><Lock className="size-3" /> Locked by payroll {month.run?.docNo}</Badge>}
        <span className="text-xs text-muted">{totals.unmarked > 0 ? `${totals.unmarked} unmarked day(s) count as present` : "All working days marked"} · {totals.site} site days · {totals.lop} LOP days</span>
        <div className="ml-auto flex gap-2">
          {editable && <Button size="sm" disabled={busy} onClick={() => void run(() => syncSiteDaysAction({ period: month.period }), { success: (d) => `${d?.updated ?? 0} site day(s) filled from service visits` })}><HardHat /> Fill site days</Button>}
          {editable && month.period === today.slice(0, 7) && <Button size="sm" variant="primary" disabled={busy} onClick={() => void run(() => markAllPresentAction({ date: today, department: dept || undefined }), { success: (d) => `${d?.marked ?? 0} marked present for today` })}><CalendarCheck2 /> Everyone else present today</Button>}
        </div>
      </div>
      {month.rows.length === 0 ? (
        <EmptyState icon={CalendarCheck2} title="No employees for this month" description="Add employees first (People → Employees)." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 bg-surface-2">
              <tr>
                <th scope="col" className="sticky left-0 z-10 min-w-48 bg-surface-2 px-2 py-1.5 text-left font-medium">Employee</th>
                {month.dates.map((d) => { const dow = new Date(`${d}T00:00:00Z`).getUTCDay(); const h = holidayName.get(d); return (
                  <th key={d} scope="col" title={h ?? undefined} className={cn("w-7 px-0 py-1 text-center font-mono font-normal", (dow === 0 || h) && "text-subtle", d === today && "bg-selected font-semibold")}>
                    <div>{DOW[dow]}</div><div>{Number(d.slice(8))}</div>
                  </th>
                ); })}
                <th scope="col" className="px-2 text-right font-medium">Paid</th><th scope="col" className="px-2 text-right font-medium">LOP</th><th scope="col" className="px-2 text-right font-medium">Site</th>
              </tr>
            </thead>
            <tbody>
              {month.rows.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <th scope="row" className="sticky left-0 z-10 bg-surface px-2 py-1 text-left font-normal">
                    <span className="font-medium">{r.name}</span> <span className="font-mono text-subtle">{r.code}</span>{r.isTech && <HardHat className="ml-1 inline size-3 text-muted" aria-label="Field technician" />}
                  </th>
                  {month.dates.map((d) => {
                    const c = r.cells[d];
                    const out = d < r.joinDate || (r.exitDate && d > r.exitDate);
                    const future = d > today;
                    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
                    const def = holidayName.has(d) ? "O" : dow === 0 ? "W" : null;
                    const st = c?.status ?? def;
                    const label = out ? "Not employed" : st ? `${ATTENDANCE_STATUS[st]?.label}${c?.atSite ? " · at site" : ""}` : "Not marked";
                    const cell = (
                      <span className={cn("mx-auto flex size-6 items-center justify-center rounded font-mono", out ? "text-subtle" : st ? TONE[st] : "text-subtle", !c && st && "opacity-60", c?.atSite && "ring-1 ring-info")}>
                        {out ? "·" : st ? ATTENDANCE_STATUS[st]!.short : future ? "" : "–"}
                      </span>
                    );
                    if (!editable || out || future || c?.source === "LEAVE") return <td key={d} className="px-0 py-0.5" title={`${formatDate(d)}: ${label}${c?.source === "LEAVE" ? " (from approved leave)" : ""}`}>{cell}</td>;
                    return (
                      <td key={d} className="px-0 py-0.5">
                        <DropdownMenu>
                          <DropdownMenuTrigger className="block w-full cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-ring" aria-label={`${r.name}, ${formatDate(d)}: ${label}`} disabled={busy}>{cell}</DropdownMenuTrigger>
                          <DropdownMenuContent align="start">
                            <DropdownMenuLabel>{r.name} · {formatDate(d)}</DropdownMenuLabel>
                            {(["P", "H", "A"] as const).map((s) => <DropdownMenuItem key={s} onSelect={() => set(r.id, d, s, c?.atSite)}>{c?.status === s && <Check className="size-3.5" />}{ATTENDANCE_STATUS[s]!.label}</DropdownMenuItem>)}
                            <DropdownMenuItem onSelect={() => set(r.id, d, c?.status === "H" ? "H" : "P", !c?.atSite)}><HardHat className="size-3.5" />{c?.atSite ? "Not at site" : "Present at site"}</DropdownMenuItem>
                            {c && <><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => set(r.id, d, null)}><X className="size-3.5" />Clear</DropdownMenuItem></>}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    );
                  })}
                  <td className="px-2 text-right font-mono">{r.summary.paidDays}</td>
                  <td className={cn("px-2 text-right font-mono", r.summary.lopDays > 0 && "text-danger")}>{r.summary.lopDays}</td>
                  <td className="px-2 text-right font-mono">{r.summary.siteDays}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap gap-3 text-xs text-muted" aria-label="Legend">
        {Object.entries(ATTENDANCE_STATUS).map(([k, s]) => <span key={k} className="flex items-center gap-1"><span className={cn("flex size-5 items-center justify-center rounded font-mono", TONE[k])}>{s.short}</span>{s.label}</span>)}
        <span className="flex items-center gap-1"><span className="size-5 rounded ring-1 ring-info" />At site (site allowance)</span>
        <span>Faded = default (Sunday / holiday), not yet marked</span>
      </div>
    </div>
  );
}

function LeaveList({ leaves, perms }: { leaves: Leaves; perms: Perms }) {
  const { run, busy } = useAction();
  const [reject, setReject] = React.useState<string | null>(null);
  const [show, setShow] = React.useState<"PENDING" | "ALL">(leaves.rows.some((l) => l.status === "PENDING") ? "PENDING" : "ALL");
  const rows = leaves.rows.filter((l) => show === "ALL" || l.status === "PENDING");
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
      <div className="space-y-2">
        <div className="flex gap-1" role="radiogroup" aria-label="Show">
          {(["PENDING", "ALL"] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={show === k} onClick={() => setShow(k)} className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-xs", show === k ? "border-foreground/60 bg-selected font-medium" : "border-border text-muted")}>{k === "PENDING" ? "Waiting for decision" : "All requests"}</button>)}
        </div>
        {rows.length === 0 ? <EmptyState icon={CalendarCheck2} title={show === "PENDING" ? "No leave waiting" : "No leave requests"} description="Requests appear here when staff apply." /> : (
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">
            {rows.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <span className="font-medium">{l.empName}</span><span className="font-mono text-xs text-subtle">{l.empCode}</span>
                <Badge tone={l.leaveType === "LOP" ? "attention" : "info"}>{l.typeLabel}</Badge>
                <span className="font-mono text-xs">{formatDate(l.fromDate)}{l.toDate !== l.fromDate && ` – ${formatDate(l.toDate)}`} · {l.days} day{l.days === 1 ? "" : "s"}{l.halfDay && " (half)"}</span>
                <StatusPill status={{ PENDING: "Pending approval", APPROVED: "Approved", REJECTED: "Rejected", CANCELLED: "Cancelled" }[l.status] ?? l.status} />
                <span className="w-full text-xs text-muted">{l.reason}{l.decisionNote && ` — ${l.decidedByName}: ${l.decisionNote}`}</span>
                <span className="ml-auto flex gap-1">
                  {l.status === "PENDING" && perms.approve && !l.isMine && <>
                    <Button size="sm" variant="primary" disabled={busy} onClick={() => void run(() => decideLeaveAction({ id: l.id, approve: true }), { success: `Leave approved for ${l.empName}` })}><Check /> Approve</Button>
                    <Button size="sm" disabled={busy} onClick={() => setReject(l.id)}><X /> Reject</Button>
                  </>}
                  {(l.status === "PENDING" || (l.status === "APPROVED" && l.fromDate > todayIst())) && (l.isMine || perms.approve) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => cancelLeaveAction(l.id), { success: "Leave cancelled" })}>Cancel</Button>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {leaves.balances && (
        <aside className="h-fit rounded-lg border border-border p-3 text-sm">
          <p className="mb-2 text-xs font-medium text-muted">My leave balance</p>
          <ul className="space-y-1">{leaves.balances.filter((b) => b.available !== null).map((b) => <li key={b.type} className="flex justify-between"><span>{b.label}</span><span className="font-mono">{b.available}<span className="text-subtle"> / {b.entitled}</span></span></li>)}</ul>
        </aside>
      )}
      <ReasonDialog open={!!reject} onOpenChange={(o) => !o && setReject(null)} title="Reject leave" label="Reason (the employee sees this)" confirmLabel="Reject" danger busy={busy}
        onConfirm={async (t) => (await run(() => decideLeaveAction({ id: reject!, approve: false, note: t }), { success: "Leave rejected" })) !== false} />
    </div>
  );
}

function ApplyLeaveDialog({ own, employees, balances, onClose }: { own: Leaves["own"]; employees: ComboOption[]; balances: Leaves["balances"]; onClose: () => void }) {
  const { run, busy, errors } = useAction();
  const [v, setV] = React.useState({ employeeId: own?.id ?? "", leaveType: "CL", fromDate: todayIst(), toDate: todayIst(), halfDay: false, reason: "" });
  const bal = own && v.employeeId === own.id ? balances?.find((b) => b.type === v.leaveType) : null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Apply for leave" description="Your approver is notified. Sundays and holidays in the range are not counted." className="w-[min(94vw,520px)]">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if ((await run(() => applyLeaveAction(v), { success: "Leave request sent" })) !== false) onClose(); }}>
          {employees.length > 0 && <Field label="Employee" htmlFor="lv-emp" required error={errors.employeeId}><Combobox id="lv-emp" value={v.employeeId} onChange={(x) => setV((p) => ({ ...p, employeeId: x }))} options={employees} placeholder="Pick an employee" /></Field>}
          <Field label="Type" htmlFor="lv-type" required error={errors.leaveType} hint={bal && bal.available !== null ? `${bal.available} day(s) available` : undefined}>
            <NativeSelect id="lv-type" value={v.leaveType} onChange={(e) => setV((p) => ({ ...p, leaveType: e.target.value }))}>{Object.entries(LEAVE_TYPES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</NativeSelect>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="From" htmlFor="lv-from" required error={errors.fromDate}><Input id="lv-from" type="date" value={v.fromDate} onChange={(e) => setV((p) => ({ ...p, fromDate: e.target.value, toDate: p.toDate < e.target.value ? e.target.value : p.toDate }))} /></Field>
            <Field label="To" htmlFor="lv-to" required error={errors.toDate}><Input id="lv-to" type="date" value={v.toDate} min={v.fromDate} onChange={(e) => setV((p) => ({ ...p, toDate: e.target.value }))} /></Field>
          </div>
          {v.fromDate === v.toDate && <label className="flex items-center gap-2 text-sm"><Checkbox checked={v.halfDay} onCheckedChange={(c) => setV((p) => ({ ...p, halfDay: c === true }))} /> Half day</label>}
          <Field label="Reason" htmlFor="lv-reason" required error={errors.reason}><Textarea id="lv-reason" rows={2} value={v.reason} onChange={(e) => setV((p) => ({ ...p, reason: e.target.value }))} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy || !v.employeeId || !v.reason.trim()}>{busy && <Loader2 className="animate-spin" />}Send request</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Holidays({ month, perms }: { month: Month; perms: Perms }) {
  const { run, busy } = useAction();
  const [v, setV] = React.useState({ date: "", name: "" });
  return (
    <div className="max-w-xl space-y-3">
      {perms.create && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); if ((await run(() => saveHolidayAction(v), { success: "Holiday added" })) !== false) setV({ date: "", name: "" }); }}>
          <Field label="Date" htmlFor="hol-date"><Input id="hol-date" type="date" value={v.date} onChange={(e) => setV((p) => ({ ...p, date: e.target.value }))} /></Field>
          <Field label="Holiday" htmlFor="hol-name" className="flex-1"><Input id="hol-name" value={v.name} placeholder="e.g. Diwali" onChange={(e) => setV((p) => ({ ...p, name: e.target.value }))} /></Field>
          <Button type="submit" variant="primary" disabled={busy || !v.date || !v.name.trim()}>Add</Button>
        </form>
      )}
      <p className="text-xs text-muted">Holidays in {periodLabel(month.period)}. Switch months on the Month tab to see others.</p>
      {month.holidays.length === 0 ? <p className="text-sm text-muted">No holidays this month.</p> : (
        <ul className="divide-y divide-border rounded-lg border border-border text-sm">
          {month.holidays.map((h) => <li key={h.id} className="flex items-center gap-3 px-3 py-2"><span className="font-mono text-xs">{formatDate(h.date)}</span><span>{h.name}</span>{perms.edit && !month.locked && <Button size="icon" variant="ghost" className="ml-auto" aria-label={`Remove ${h.name}`} disabled={busy} onClick={() => void run(() => deleteHolidayAction(h.id), { success: "Holiday removed" })}><Trash2 /></Button>}</li>)}
        </ul>
      )}
    </div>
  );
}
