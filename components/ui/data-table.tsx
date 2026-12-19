"use client";
import * as React from "react";
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, Columns3, Download, Search } from "lucide-react";
import { Button } from "./button";
import { Input } from "./input";
import { Checkbox, DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger } from "./overlay";
import { cn } from "@/lib/utils";

export type DataTableProps<T> = {
  data: T[];
  columns: ColumnDef<T, unknown>[];
  getRowId: (row: T) => string;
  selectedId?: string | null;
  onSelect?: (row: T) => void;
  searchPlaceholder?: string;
  toolbar?: React.ReactNode;
  emptyState?: React.ReactNode;
  /** Export current (filtered, visible) rows as CSV (Excel-compatible). */
  exportFileName?: string;
  className?: string;
};

const ROW_ESTIMATE = 44;

/**
 * List grid: search, sort, column chooser, CSV export, ↑/↓ keyboard
 * navigation driving the split-view detail panel, virtualised rows.
 */
export function DataTable<T>({ data, columns, getRowId, selectedId, onSelect, searchPlaceholder = "Filter…", toolbar, emptyState, exportFileName, className }: DataTableProps<T>) {
  const [sorting, setSorting] = React.useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = React.useState("");
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({});
  const scrollRef = React.useRef<HTMLDivElement>(null);

  const table = useReactTable({
    data,
    columns,
    getRowId,
    state: { sorting, globalFilter, columnVisibility },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  const rows = table.getRowModel().rows;
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_ESTIMATE,
    overscan: 12,
  });

  const selectedIndex = rows.findIndex((r) => r.id === selectedId);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!onSelect || rows.length === 0) return;
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const next = e.key === "ArrowDown" ? Math.min(rows.length - 1, selectedIndex + 1) : Math.max(0, selectedIndex - 1);
    const row = rows[next];
    if (row) {
      onSelect(row.original);
      virtualizer.scrollToIndex(next, { align: "auto" });
    }
  };

  const exportCsv = () => {
    const cols = table.getVisibleLeafColumns().filter((c) => c.id !== "select");
    const esc = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
    const header = cols.map((c) => esc(typeof c.columnDef.header === "string" ? c.columnDef.header : c.id)).join(",");
    const body = rows.map((r) => cols.map((c) => esc(r.getValue(c.id))).join(",")).join("\n");
    const blob = new Blob(["\uFEFF" + header + "\n" + body], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${exportFileName ?? "export"}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const gridTemplate = table
    .getVisibleLeafColumns()
    .map((c) => (c.columnDef.size && c.columnDef.size !== 150 ? `${c.columnDef.size}px` : "minmax(120px,1fr)"))
    .join(" ");

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div className="flex flex-wrap items-center gap-2 pb-3">
        <div className="relative w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <Input value={globalFilter} onChange={(e) => setGlobalFilter(e.target.value)} placeholder={searchPlaceholder} className="pl-8" aria-label="Filter rows" />
        </div>
        {toolbar}
        <div className="ml-auto flex gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm"><Columns3 /> Columns</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>Show columns</DropdownMenuLabel>
              {table.getAllLeafColumns().filter((c) => c.getCanHide()).map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-surface-2">
                  <Checkbox checked={c.getIsVisible()} onCheckedChange={(v) => c.toggleVisibility(Boolean(v))} />
                  {typeof c.columnDef.header === "string" ? c.columnDef.header : c.id}
                </label>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {exportFileName && (
            <Button variant="outline" size="sm" onClick={exportCsv}><Download /> Export</Button>
          )}
        </div>
      </div>

      <div
        ref={scrollRef}
        role="grid"
        aria-rowcount={rows.length}
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="relative min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-surface focus-visible:outline-2"
      >
        <div role="row" className="sticky top-0 z-10 grid border-b border-border bg-surface-2 text-xs font-medium text-muted" style={{ gridTemplateColumns: gridTemplate }}>
          {table.getFlatHeaders().map((h) => (
            <div
              key={h.id}
              role="columnheader"
              className={cn("flex h-9 items-center gap-1 px-cell select-none", h.column.getCanSort() && "cursor-pointer hover:text-foreground", (h.column.columnDef.meta as { align?: string } | undefined)?.align === "right" && "justify-end")}
              onClick={h.column.getToggleSortingHandler()}
            >
              {flexRender(h.column.columnDef.header, h.getContext())}
              {h.column.getIsSorted() === "asc" && <ArrowUp className="size-3" />}
              {h.column.getIsSorted() === "desc" && <ArrowDown className="size-3" />}
            </div>
          ))}
        </div>

        {rows.length === 0 ? (
          <div className="p-6">{emptyState ?? <p className="text-center text-sm text-muted">No matching records.</p>}</div>
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
            {virtualizer.getVirtualItems().map((vi) => {
              const row = rows[vi.index]!;
              const selected = row.id === selectedId;
              return (
                <div
                  key={row.id}
                  role="row"
                  aria-selected={selected}
                  data-index={vi.index}
                  ref={virtualizer.measureElement}
                  onClick={() => onSelect?.(row.original)}
                  className={cn(
                    "absolute left-0 grid w-full cursor-pointer items-center border-b border-border text-sm transition-colors",
                    selected ? "bg-accent-soft shadow-[inset_2px_0_0_var(--accent)]" : "hover:bg-surface-2",
                  )}
                  style={{ transform: `translateY(${vi.start}px)`, gridTemplateColumns: gridTemplate, minHeight: "var(--density-row)" }}
                >
                  {row.getVisibleCells().map((cell) => (
                    <div
                      key={cell.id}
                      role="gridcell"
                      className={cn("truncate px-cell py-1", (cell.column.columnDef.meta as { align?: string } | undefined)?.align === "right" && "text-right")}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <p className="pt-2 text-xs text-subtle">
        {rows.length} of {data.length} records{onSelect && " · ↑/↓ to move through records"}
      </p>
    </div>
  );
}
