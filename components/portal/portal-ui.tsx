import * as React from "react";
import { Download } from "lucide-react";
import { cn } from "@/lib/utils";

export function PortalTitle({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-lg font-semibold tracking-tight">{title}</h1>{sub && <p className="mt-0.5 text-sm text-muted">{sub}</p>}</div>
      {action}
    </div>
  );
}

export function PdfLink({ kind, id, label }: { kind: "doc" | "tc" | "lab" | "site"; id: string; label: string }) {
  return (
    <a href={`/api/portal/pdf/${kind}/${id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-info hover:underline" aria-label={`Download ${label} as PDF`}>
      <Download className="size-3.5" aria-hidden /> PDF
    </a>
  );
}

export function Card({ title, children, className }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-lg border border-border bg-surface p-4", className)} aria-label={title}>
      {title && <h2 className="mb-2 text-sm font-semibold">{title}</h2>}
      {children}
    </section>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted">{children}</p>;
}
