"use client";
import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { ScrollText } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { SplitView, PageHeader, useSplitSelection } from "@/components/shell/split-view";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { formatDateTime } from "@/lib/format";

type Log = { id: string; at: string; who: string; action: string; entity: string; entityId: string; label: string; ip: string; userAgent: string; diff: Record<string, [unknown, unknown]> };

const TONE: Record<string, "success" | "info" | "attention" | "danger" | "neutral"> = { create: "success", update: "info", status: "attention", cancel: "danger", delete: "danger", convert: "success", login: "neutral" };

const show = (v: unknown) => (v === null || v === undefined || v === "" ? <span className="text-subtle">empty</span> : typeof v === "object" ? JSON.stringify(v) : String(v));

export function AuditView({ logs }: { logs: Log[] }) {
  const { selectedId, select } = useSplitSelection();
  const selected = logs.find((l) => l.id === selectedId) ?? null;
  const columns = React.useMemo<ColumnDef<Log, unknown>[]>(() => [
    { accessorKey: "at", header: "When", size: 150, cell: ({ getValue }) => <span className="font-mono text-xs">{formatDateTime(String(getValue()))}</span> },
    { accessorKey: "who", header: "User", size: 160 },
    { accessorKey: "action", header: "Action", size: 100, cell: ({ getValue }) => <Badge tone={TONE[String(getValue())] ?? "neutral"}>{String(getValue())}</Badge> },
    { accessorKey: "entity", header: "Record type", size: 140 },
    { accessorKey: "label", header: "Record" },
    { id: "fields", header: "Fields changed", size: 120, accessorFn: (l) => Object.keys(l.diff).length, meta: { align: "right" }, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue() || "")}</span> },
  ], []);

  return (
    <>
      <PageHeader title="Audit log" description="Every create, change, status move and sign-in, with who, when, from where and a field-by-field diff. Entries cannot be edited or deleted." />
      <SplitView
        list={<DataTable data={logs} columns={columns} getRowId={(l) => l.id} selectedId={selectedId} onSelect={(l) => select(l.id)} searchPlaceholder="Filter by user, record, action…" exportFileName="audit-log" emptyState={<EmptyState icon={ScrollText} title="Nothing recorded yet" description="Changes to any record appear here automatically." />} />}
        detailTitle={selected && <>{selected.entity} · {selected.label}</>}
        detail={selected && (
          <div className="space-y-5">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-xs text-muted">When</dt><dd className="font-mono">{formatDateTime(selected.at)}</dd></div>
              <div><dt className="text-xs text-muted">User</dt><dd>{selected.who}</dd></div>
              <div><dt className="text-xs text-muted">Action</dt><dd><Badge tone={TONE[selected.action] ?? "neutral"}>{selected.action}</Badge></dd></div>
              <div><dt className="text-xs text-muted">IP address</dt><dd className="font-mono">{selected.ip || "—"}</dd></div>
              <div className="col-span-2"><dt className="text-xs text-muted">Record id</dt><dd className="font-mono text-xs">{selected.entityId}</dd></div>
            </dl>
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-subtle">Changes</h3>
              {Object.keys(selected.diff).length === 0 ? <p className="text-sm text-muted">No field changes for this event.</p> : (
                <table className="w-full overflow-hidden rounded-md border border-border text-sm">
                  <thead className="bg-surface-2 text-left text-xs text-muted">
                    <tr><th className="px-3 py-2 font-medium">Field</th><th className="px-3 py-2 font-medium">Before</th><th className="px-3 py-2 font-medium">After</th></tr>
                  </thead>
                  <tbody>
                    {Object.entries(selected.diff).map(([k, [a, b]]) => (
                      <tr key={k} className="border-t border-border align-top">
                        <td className="px-3 py-2 font-mono text-xs">{k}</td>
                        <td className="break-all px-3 py-2 text-danger/90 line-through decoration-danger/40">{show(a)}</td>
                        <td className="break-all px-3 py-2 text-success">{show(b)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      />
    </>
  );
}
