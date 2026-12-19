import type { JobDef } from "./index";
import { systemContexts } from "./rent-serve";

export const MAKE_BUY_MONEY_JOBS: JobDef[] = [
  {
    name: "einvoice-retry",
    cron: "*/20 * * * *",
    description: "Every 20 minutes: retry IRN generation for posted invoices and credit notes still pending or failed.",
    run: async ({ prisma }) => {
      const { retryIrns } = await import("@/server/services/alerts-p3");
      const out: Record<string, unknown> = {};
      for (const ctx of await systemContexts(prisma)) out[ctx.companyId] = await retryIrns(ctx);
      return out;
    },
  },
  {
    name: "payment-reminders",
    cron: "40 9 * * 1-6",
    description: "Mon–Sat 9:40: remind accounts about customers with overdue invoices (1, 7, 15, 30 days, then weekly).",
    run: async ({ prisma }) => {
      const { paymentReminders } = await import("@/server/services/alerts-p3");
      const out: Record<string, unknown> = {};
      for (const ctx of await systemContexts(prisma)) out[ctx.companyId] = await paymentReminders(ctx.companyId);
      return out;
    },
  },
  {
    name: "stock-reorder-check",
    cron: "50 7 * * 1-6",
    description: "Mon–Sat 7:50: items below reorder level with nothing on order or indented.",
    run: async ({ prisma }) => {
      const { reorderCheck } = await import("@/server/services/alerts-p3");
      const out: Record<string, unknown> = {};
      for (const ctx of await systemContexts(prisma)) out[ctx.companyId] = await reorderCheck(ctx.companyId);
      return out;
    },
  },
  {
    name: "work-order-late",
    cron: "35 8 * * 1-6",
    description: "Mon–Sat 8:35: alert production about work orders past their due date.",
    run: async ({ prisma }) => {
      const { lateWorkOrders } = await import("@/server/services/alerts-p3");
      const out: Record<string, unknown> = {};
      for (const ctx of await systemContexts(prisma)) out[ctx.companyId] = await lateWorkOrders(ctx.companyId);
      return out;
    },
  },
];
