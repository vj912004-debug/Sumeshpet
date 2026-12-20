"use client";
import { SendDocumentDialog } from "@/components/records/send-document-dialog";
import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { CheckCircle2, ClipboardCheck, ClipboardList, Circle, FileDown, MapPin, Mail } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { NextBestActionBar } from "@/components/ui/next-action";
import { DocChainStrip } from "@/components/ui/doc-chain";
import { Attachments, DL, HistoryList, SectionTitle } from "@/components/records/record-extras";
import { useAction } from "@/components/ui/use-action";
import { FilterChips, VERDICT_TONE } from "./common";
import { CALL_KIND_LABEL, COVERAGE_LABEL } from "@/lib/rent-serve";
import { VERDICT_LABEL, type Verdict } from "@/lib/oil";
import { formatDate, formatDateTime } from "@/lib/format";
import { verifySiteReportAction } from "@/server/actions/serve";
import type { SiteReportDetail, SiteReportRow } from "@/server/queries/serve";
import { cn } from "@/lib/utils";

const STAGE: Record<string, string> = { BEFORE: "Before", AFTER: "After", ROUTINE: "Routine", LAB: "Lab" };
const FILTERS: { key: string; label: string; match: (r: SiteReportRow) => boolean }[] = [
  { key: "verify", label: "To verify", match: (r) => r.status === "SUBMITTED" },
  { key: "verified", label: "Verified", match: (r) => r.status === "VERIFIED" },
  { key: "fail", label: "Oil still failing", match: (r) => r.verdict === "FAIL" },
  { key: "all", label: "All", match: () => true },
];

export function SiteReportList({ rows, preview }: { rows: SiteReportRow[]; preview: SiteReportDetail | null }) {
  const { selectedId, select } = useSplitSelection();
  const [filter, setFilter] = React.useState(rows.some((r) => r.status === "SUBMITTED") ? "verify" : "all");
  const f = FILTERS.find((x) => x.key === filter)!;
  const data = React.useMemo(() => rows.filter(f.match), [rows, f]);
  const columns = React.useMemo<ColumnDef<SiteReportRow, unknown>[]>(() => [
    { accessorKey: "docNo", header: "Report", size: 130, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "customerName", header: "Customer", cell: ({ row }) => <span className="block truncate"><span className="font-medium">{row.original.customerName}</span><span className="block text-xs text-muted"><span className="font-mono">{row.original.callNo}</span> · {row.original.visitNo}</span></span> },
    { accessorKey: "technician", header: "Technician", size: 140 },
    { accessorKey: "completedAt", header: "Completed", size: 140, cell: ({ getValue }) => <span className="font-mono text-xs">{formatDateTime(String(getValue()))}</span> },
    { accessorKey: "hours", header: "Hours", size: 70, meta: { align: "right" }, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "verdict", header: "Oil after", size: 110, cell: ({ getValue }) => { const v = getValue() as string | null; return v ? <span className={cn("text-xs font-medium", VERDICT_TONE[v])}>{VERDICT_LABEL[v as Verdict]}</span> : <span className="text-xs text-subtle">—</span>; } },
    { accessorKey: "status", header: "Status", size: 100, cell: ({ getValue }) => <StatusPill status={getValue() === "VERIFIED" ? "Verified" : "Submitted"} /> },
  ], []);
  return (
    <>
      <PageHeader title="Site reports" description="Filed from the technician app with readings before and after, photos and the customer's signature. Verify before billing." />
      <SplitView
        list={<DataTable data={data} columns={columns} getRowId={(r) => r.id} selectedId={selectedId} onSelect={(r) => select(r.id)} searchPlaceholder="Filter by report, call, customer…" exportFileName="site-reports"
          toolbar={<FilterChips filters={FILTERS} rows={rows} value={filter} onChange={setFilter} dangerKeys={["fail"]} />}
          emptyState={<EmptyState icon={ClipboardList} title="No site reports here" description="Technicians file site reports from the /tech app at the end of each visit — even offline." />} />}
        detailTitle={preview && <span className="font-mono">{preview.report.docNo}</span>}
        detail={preview && preview.report.id === selectedId ? <SiteReportView key={preview.report.id} data={preview} /> : null}
      />
    </>
  );
}

export function SiteReportView({ data }: { data: SiteReportDetail }) {
  const { run, busy } = useAction();
  const [sendOpen, setSendOpen] = React.useState(false);
  const r = data.report;
  const codes = data.params.filter((p) => data.readings.some((x) => x.values[p.code] !== undefined && x.values[p.code] !== ""));
  const done = r.checklist.filter((c) => c.done).length;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={r.status === "VERIFIED" ? "Verified" : "Submitted"} />
        <span className="text-sm text-muted">{data.call.customerName} · {CALL_KIND_LABEL[data.call.kind]} · {COVERAGE_LABEL[data.call.coverage]}</span>
        <Button variant="outline" size="sm" className="ml-auto" asChild><a href={`/api/serve/site-reports/${r.id}/pdf`} target="_blank" rel="noreferrer"><FileDown /> PDF</a></Button>
        {r.status === "VERIFIED" && <Button variant="outline" size="sm" onClick={() => setSendOpen(true)}><Mail /> Send</Button>}
        <SendDocumentDialog open={sendOpen} onOpenChange={setSendOpen} kind="site" id={r.id} pdfHref={`/api/serve/site-reports/${r.id}/pdf`} />
      </div>
      <DocChainStrip nodes={[{ type: "SC", docNo: data.call.docNo, href: `/serve/calls?id=${data.call.id}` }, { type: "JC", docNo: data.visit.docNo, href: `/serve/calls?id=${data.call.id}` }, { type: "SR", docNo: r.docNo, current: true, status: r.status }]} />
      <NextBestActionBar
        actions={data.canVerify && !busy ? [{ label: "Verify report", icon: ClipboardCheck, primary: true, onClick: () => void run(() => verifySiteReportAction(r.id), { success: "Verified — the call can now be invoiced or closed" }) }] : []}
        hint={r.status === "VERIFIED" ? `Verified by ${r.verifiedBy} on ${r.verifiedAt ? formatDateTime(r.verifiedAt) : ""}` : data.canVerify ? undefined : "Waiting for the service manager to verify"} />
      <DL items={[
        ["Call", <Link key="c" className="font-mono text-xs text-info hover:underline" href={`/serve/calls?id=${data.call.id}`}>{data.call.docNo}</Link>],
        ["Job card", <span key="j" className="font-mono text-xs">{data.visit.docNo} · planned {formatDate(data.visit.plannedDate)}</span>],
        ["Crew", [data.visit.lead, ...data.visit.crew].join(", ")],
        ["Site", [data.call.siteLabel, data.call.siteCity].filter(Boolean).join(" · ") || "—"],
        ["Arrived", <span key="a">{formatDateTime(r.arrivedAt)}{r.gps && <a className="ml-2 inline-flex items-center gap-0.5 text-xs text-info hover:underline" href={`https://maps.google.com/?q=${r.gps}`} target="_blank" rel="noreferrer"><MapPin className="size-3" />GPS</a>}</span>],
        ["Completed", formatDateTime(r.completedAt)],
        ["Hours worked", `${r.hours} h`], ["Oil processed", r.oilProcessedLtr ? `${r.oilProcessedLtr.toLocaleString("en-IN")} L` : "—"],
      ]} />
      <div><SectionTitle>Work done</SectionTitle><p className="whitespace-pre-line text-sm">{r.workDone}</p></div>
      {data.readings.length > 0 && (
        <div>
          <SectionTitle>Oil readings</SectionTitle>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-xs text-muted"><tr><th className="px-2 py-1.5 text-left font-medium">Equipment</th><th className="px-2 py-1.5 text-left font-medium">Stage</th>{codes.map((p) => <th key={p.code} className="px-2 py-1.5 text-right font-medium">{p.code}<span className="block font-normal text-subtle">{p.unit}</span></th>)}<th className="px-2 py-1.5 text-left font-medium">Verdict</th></tr></thead>
              <tbody>
                {data.readings.map((x) => (
                  <tr key={x.id} className="border-t border-border">
                    <td className="px-2 py-1.5">{x.equipment}</td><td className="px-2 py-1.5">{STAGE[x.stage]}</td>
                    {codes.map((p) => <td key={p.code} className="px-2 py-1.5 text-right font-mono text-xs">{x.values[p.code] ?? "—"}</td>)}
                    <td className={cn("px-2 py-1.5 text-xs font-medium", VERDICT_TONE[x.verdict])} title={x.flags}>{VERDICT_LABEL[x.verdict as Verdict]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {r.checklist.length > 0 && (
        <div>
          <SectionTitle>Checklist · {done}/{r.checklist.length}</SectionTitle>
          <ul className="grid gap-1 text-sm sm:grid-cols-2">{r.checklist.map((c) => <li key={c.label} className="flex items-start gap-1.5">{c.done ? <CheckCircle2 className="mt-0.5 size-4 text-success" /> : <Circle className="mt-0.5 size-4 text-subtle" />}{c.label}</li>)}</ul>
        </div>
      )}
      {data.photos.length > 0 && (
        <div>
          <SectionTitle>Photos</SectionTitle>
          <div className="grid grid-cols-3 gap-2">{data.photos.map((p) => <a key={p.id} href={`/api/attachments/${p.id}`} target="_blank" rel="noreferrer"><img src={`/api/attachments/${p.id}`} alt={p.fileName} className="aspect-[4/3] w-full rounded-md border border-border object-cover" loading="lazy" /></a>)}</div>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div><SectionTitle>Customer remarks</SectionTitle><p className="text-sm">{r.customerRemarks || "—"}</p></div>
        <div>
          <SectionTitle>Signed by</SectionTitle>
          {r.signatureId ? <img src={`/api/attachments/${r.signatureId}`} alt={`Signature of ${r.signedByName || "customer"}`} className="h-16 rounded border border-border bg-white p-1" /> : <p className="text-sm text-muted">Not signed</p>}
          <p className="text-sm">{r.signedByName}</p>
        </div>
      </div>
      <Attachments entity="SiteReport" entityId={r.id} items={data.extras.attachments} canEdit={false} />
      <HistoryList logs={data.extras.logs} />
    </div>
  );
}
