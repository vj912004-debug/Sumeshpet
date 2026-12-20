"use client";
import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { DatabaseBackup, Download, Loader2, ShieldCheck } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { PageHeader } from "@/components/shell/split-view";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { StatTile } from "@/components/ui/stat-tile";
import { SectionTitle } from "@/components/records/record-extras";
import { useAction } from "@/components/ui/use-action";
import { formatDateTime } from "@/lib/format";
import { backupNow } from "@/server/actions/platform";

type Row = { id: string; at: string; trigger: string; status: string; fileName: string | null; sizeBytes: number | null; finishedAt: string | null; error: string | null; by: string | null; hasFile: boolean };
const STATUS: Record<string, string> = { OK: "Completed", FAILED: "Failed", RUNNING: "Running", PRUNED: "Removed (old)" };
const size = (b: number | null) => (b === null ? "—" : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export function BackupsView({ rows, isOwner }: { rows: Row[]; isOwner: boolean }) {
  const { run, busy } = useAction();
  const lastOk = rows.find((r) => r.status === "OK");
  const lastFail = rows.find((r) => r.status === "FAILED");
  const failedSinceOk = lastFail && (!lastOk || lastFail.at > lastOk.at);
  const hoursSince = lastOk ? Math.round((Date.now() - new Date(lastOk.at).getTime()) / 3600000) : null;
  const columns = React.useMemo<ColumnDef<Row, unknown>[]>(() => [
    { accessorKey: "at", header: "Started", size: 160, cell: ({ getValue }) => <span className="font-mono text-xs">{formatDateTime(String(getValue()))}</span> },
    { accessorKey: "trigger", header: "Type", size: 110, cell: ({ row }) => (row.original.trigger === "MANUAL" ? `Manual${row.original.by ? ` · ${row.original.by}` : ""}` : "Nightly") },
    { accessorKey: "status", header: "Status", size: 110, cell: ({ getValue }) => <StatusPill status={STATUS[String(getValue())] ?? String(getValue())} /> },
    { accessorKey: "sizeBytes", header: "Size", size: 90, meta: { align: "right" }, cell: ({ getValue }) => <span className="font-mono text-xs">{size(getValue() as number | null)}</span> },
    { accessorKey: "fileName", header: "File / error", cell: ({ row }) => row.original.error ? <span className="truncate text-danger">{row.original.error}</span> : <span className="truncate font-mono text-xs text-muted">{row.original.fileName ?? "—"}</span> },
    { id: "dl", header: "", size: 120, cell: ({ row }) => isOwner && row.original.status === "OK" && row.original.hasFile ? <a className="inline-flex items-center gap-1 text-sm text-accent-text hover:underline" href={`/api/settings/backups/${row.original.id}`} onClick={(e) => e.stopPropagation()}><Download className="size-4" aria-hidden /> Download</a> : null },
  ], [isOwner]);

  return (
    <>
      <PageHeader
        title="Backups"
        description="The whole database is backed up every night at 02:30 and kept for 14 days, then one a week for 8 weeks and one a month for a year. Download a copy regularly and keep it off this server."
        actions={isOwner && <Button variant="primary" disabled={busy} onClick={() => void run(() => backupNow(), { success: (d) => `Backup done: ${size(d?.sizeBytes ?? null)}` })}>{busy ? <Loader2 className="animate-spin" /> : <DatabaseBackup />} Back up now</Button>}
      />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatTile label={hoursSince !== null ? `Last good backup · ${hoursSince} h ago` : "Last good backup"} value={lastOk ? formatDateTime(lastOk.at) : "None yet"} tone={hoursSince === null || hoursSince > 30 ? "danger" : "success"} />
        <StatTile label="Latest size" value={size(lastOk?.sizeBytes ?? null)} />
        <StatTile label={failedSinceOk ? "Good in 30 days · latest attempt failed" : "Good backups in 30 days"} value={String(rows.filter((r) => r.status !== "FAILED" && r.status !== "RUNNING" && Date.now() - new Date(r.at).getTime() < 30 * 86400000).length)} tone={failedSinceOk ? "danger" : "neutral"} />
      </div>
      <DataTable data={rows} columns={columns} getRowId={(r) => r.id} exportFileName="backups"
        emptyState={<EmptyState icon={DatabaseBackup} title="No backups yet" description="The nightly job runs at 02:30. The owner can also back up now." />} />
      <section className="mt-8 max-w-3xl space-y-2 text-sm">
        <SectionTitle><span className="inline-flex items-center gap-2"><ShieldCheck className="size-4" aria-hidden /> Restoring a backup</span></SectionTitle>
        <p className="text-muted">Restoring replaces all current data, so it is done by the server administrator, never from this screen:</p>
        <ol className="list-decimal space-y-1 pl-5 text-muted">
          <li>Download the backup file (owner only) and copy it to the server.</li>
          <li>Stop the app and the worker so nobody writes while restoring.</li>
          <li>Run <code className="font-mono text-xs">DATABASE_URL=… ./scripts/restore.sh &lt;file&gt;.dump</code> and type YES to confirm.</li>
          <li>Start the app and worker again, sign in and check the latest invoices and receipts.</li>
        </ol>
        <p className="text-muted">Practise a restore on a spare database every few months so you know the backups work.</p>
      </section>
    </>
  );
}
