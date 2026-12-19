"use client";
import { usePathname, useRouter } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { SimpleMasterTable } from "@/components/masters/simple-master";
import type { SimpleMasterKey } from "@/lib/simple-masters";
import type { SimpleRow } from "@/server/queries/simple-masters";

export function MastersTabs({ tab, tabs, canEdit }: { tab: SimpleMasterKey; tabs: { key: SimpleMasterKey; title: string; rows: SimpleRow[] }[]; canEdit: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <Tabs value={tab} onValueChange={(v) => router.replace(`${pathname}?tab=${v}`, { scroll: false })} className="flex min-h-0 flex-1 flex-col">
      <TabsList>{tabs.map((t) => <TabsTrigger key={t.key} value={t.key}>{t.title}</TabsTrigger>)}</TabsList>
      {tabs.map((t) => <TabsContent key={t.key} value={t.key} className="flex min-h-0 flex-1 flex-col pt-4"><SimpleMasterTable masterKey={t.key} rows={t.rows} canEdit={canEdit} /></TabsContent>)}
    </Tabs>
  );
}
