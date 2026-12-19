import type { PrismaClient } from "@prisma/client";
import type { ServiceCtx } from "@/server/services/types";
import { addMonths, monthEnd, monthStart, todayIst } from "@/lib/dates";
import type { JobDef } from "./index";

/** One context per active company, acting as "System" in the current financial year. */
export async function systemContexts(prisma: PrismaClient): Promise<ServiceCtx[]> {
  const companies = await prisma.company.findMany({ select: { id: true } });
  const today = new Date(`${todayIst()}T00:00:00Z`);
  const out: ServiceCtx[] = [];
  for (const c of companies) {
    const fy = await prisma.financialYear.findFirst({ where: { companyId: c.id, startDate: { lte: today }, endDate: { gte: today } } });
    if (fy) out.push({ companyId: c.id, user: null, branchId: null, fyId: fy.id });
  }
  return out;
}

export const RENT_SERVE_JOBS: JobDef[] = [
  {
    name: "rental-monthly-invoices",
    cron: "0 6 1 * *",
    description: "On the 1st, draft rental invoices for last month (arrears, pro-rata) for every running contract.",
    run: async ({ prisma }) => {
      const { generateRun } = await import("@/server/services/rental-billing");
      const prev = addMonths(monthStart(todayIst()), -1);
      const results = [];
      for (const ctx of await systemContexts(prisma)) results.push(await generateRun(ctx, { periodFrom: prev, periodTo: monthEnd(prev), trigger: "SCHEDULED" }));
      return results;
    },
  },
  {
    name: "rental-daily-fleet",
    cron: "10 6 * * *",
    description: "Refresh fleet machine status (on rent, reserved, maintenance) and remind about returns that are due.",
    run: async ({ prisma }) => {
      const { refreshAllMachineStatuses } = await import("@/server/services/fleet");
      const { returnReminders } = await import("@/server/services/rentals");
      const out: Record<string, unknown> = {};
      for (const ctx of await systemContexts(prisma)) {
        await refreshAllMachineStatuses(ctx.companyId);
        out[ctx.companyId] = await returnReminders(ctx.companyId);
      }
      return out;
    },
  },
  {
    name: "amc-daily",
    cron: "20 6 * * *",
    description: "Raise service calls for AMC visits due within 7 days, draft renewal quotes 30 days before expiry, expire ended AMCs and draft due AMC invoices.",
    run: async ({ prisma }) => {
      const { amcDailyTasks } = await import("@/server/services/amc");
      const out: Record<string, unknown> = {};
      for (const ctx of await systemContexts(prisma)) out[ctx.companyId] = await amcDailyTasks(ctx);
      return out;
    },
  },
  {
    name: "service-sla-alerts",
    cron: "5 * * * *",
    description: "Hourly: alert the service team about calls past their response or resolution time.",
    run: async ({ prisma }) => {
      const { slaAlerts } = await import("@/server/services/service-calls");
      let n = 0;
      for (const ctx of await systemContexts(prisma)) n += await slaAlerts(ctx.companyId);
      return { alerts: n };
    },
  },
];
