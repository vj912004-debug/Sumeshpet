import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { can } from "@/lib/permissions";
import { BRIEFING_KEY, buildBriefing } from "@/server/ai/briefing";
import { aiConfig } from "@/server/ai/config";
import { BriefingView } from "@/components/insights/briefing-view";

export const metadata: Metadata = { title: "Owner briefing" };

export default async function Page() {
  const me = await requirePagePermission("insights.cockpit", "view");
  const [b, schedule] = await Promise.all([
    buildBriefing(me.companyId, undefined, false),
    prisma.scheduledReport.findFirst({ where: { companyId: me.companyId, reportKey: BRIEFING_KEY } }),
  ]);
  return (
    <BriefingView
      text={b.text}
      facts={b.facts}
      aiReady={aiConfig().mode === "claude"}
      canEdit={can(me.permissions, "insights.cockpit", "edit")}
      schedule={schedule ? { isActive: schedule.isActive, hour: schedule.hour, recipients: schedule.recipients, lastRunAt: schedule.lastRunAt?.toISOString() ?? null, lastStatus: schedule.lastStatus, nextRunAt: schedule.nextRunAt?.toISOString() ?? null } : null}
    />
  );
}
