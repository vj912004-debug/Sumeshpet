import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { loadSimpleMaster } from "@/server/queries/simple-masters";
import { can } from "@/lib/permissions";
import { PageHeader } from "@/components/shell/split-view";
import { SimpleMasterTable } from "@/components/masters/simple-master";

export const metadata: Metadata = { title: "Approval rules" };

export default async function ApprovalRulesPage() {
  const me = await requirePagePermission("settings.approvals", "view");
  const rows = await loadSimpleMaster(me.companyId, "approvalRule");
  return (
    <>
      <PageHeader title="Approval rules" description="When a document is submitted, every active rule is checked. If any applies, the document waits for the named approver; the reason is shown in plain language." />
      <SimpleMasterTable masterKey="approvalRule" rows={rows} canEdit={can(me.permissions, "settings.approvals", "edit")} />
    </>
  );
}
