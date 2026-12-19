import Link from "next/link";
import type { Metadata } from "next";
import { ShieldOff } from "lucide-react";
import { requireUser } from "@/server/session";
import { ALL_NAV_ITEMS } from "@/lib/nav";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "No access" };

export default async function NoAccess({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const user = await requireUser();
  const { m } = await searchParams;
  const label = ALL_NAV_ITEMS.find((i) => i.module === m)?.label ?? "this screen";
  return (
    <div className="mx-auto mt-10 w-full max-w-xl">
      <EmptyState
        icon={ShieldOff}
        title={`Your role cannot open ${label}`}
        description={`You are signed in as ${user.roleName}. If you need access, ask an owner to update your role in Settings → Roles & permissions.`}
        actions={<Button variant="primary" asChild><Link href="/today">Back to Today</Link></Button>}
      />
    </div>
  );
}
