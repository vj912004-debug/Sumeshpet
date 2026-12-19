import { notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { Construction, FileSpreadsheet } from "lucide-react";
import { CURRENT_PHASE, findNavItem, NAV } from "@/lib/nav";
import { requirePagePermission } from "@/server/session";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shell/split-view";

const PHASE_NOTE: Record<number, string> = {
  1: "Phase 1 — Masters, document engine and the Sell flow (Lead → Quote → PO → PI → SO).",
  2: "Phase 2 — Rental fleet, bookings and auto-invoicing; service calls, technician PWA, oil readings and AMC.",
  3: "Phase 3 — Production, purchase, dispatch with e-invoice/e-way bill, and accounts.",
  4: "Phase 4 — Owner cockpit, customer portal, HR & payroll, STERP import and Tally export.",
  5: "Phase 5 — AI assistant with read-only tools and draft-only actions.",
};

export async function generateMetadata({ params }: { params: Promise<{ slug: string[] }> }): Promise<Metadata> {
  const { slug } = await params;
  return { title: findNavItem("/" + slug.join("/"))?.label ?? "Not found" };
}

/** Placeholder for modules scheduled in later phases — a designed smart empty state. */
export default async function ComingSoon({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  const path = "/" + slug.join("/");
  const item = findNavItem(path);
  if (!item || item.phase <= CURRENT_PHASE) notFound();
  await requirePagePermission(item.module, "view");
  const group = NAV.find((g) => g.items.includes(item));
  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader title={item.label} description={`${group?.label} · ${PHASE_NOTE[item.phase] ?? ""}`} />
      <EmptyState
        icon={Construction}
        title={`${item.label} arrives in Phase ${item.phase}`}
        description="This screen is already registered: it appears in navigation, in the command palette and in the permission matrix. When it ships, records here will open in the split view with the Document Chain Strip and Next Best Action bar."
        actions={
          <>
            <Button variant="outline" disabled><FileSpreadsheet /> Import from Excel</Button>
            <Button variant="primary" asChild><Link href="/today">Back to Today</Link></Button>
          </>
        }
      />
    </div>
  );
}
