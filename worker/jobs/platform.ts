import type { JobDef } from "./index";

/** Phase 4: outbox, backups, scheduled reports, tender alerts. */
export const PLATFORM_JOBS: JobDef[] = [
  {
    name: "message-dispatch",
    cron: "*/2 * * * *",
    description: "Every 2 minutes: send queued e-mail and WhatsApp messages, retrying failures after 2, 10 and 30 minutes.",
    run: async () => {
      const { dispatchQueued } = await import("@/server/services/messaging");
      return dispatchQueued(100);
    },
  },
  {
    name: "backup-nightly",
    cron: "30 2 * * *",
    description: "Daily 2:30: pg_dump of the whole database to object storage; keeps 14 daily, 8 weekly and 12 monthly copies.",
    run: async ({ prisma }) => {
      const { runBackup } = await import("@/server/services/backup");
      try {
        const r = await runBackup("SCHEDULED", "Scheduler");
        return { file: r.fileName, bytes: Number(r.sizeBytes ?? 0) };
      } catch (e) {
        // tell the owners: a silent backup failure is the worst kind
        const { notifyRole } = await import("@/server/services/notify");
        for (const c of await prisma.company.findMany({ where: { isActive: true }, select: { id: true } })) {
          await notifyRole(prisma, c.id, "owner", { kind: "attention", title: "Nightly backup failed", body: (e as Error).message.slice(0, 200), href: "/settings/backups" });
        }
        throw e;
      }
    },
  },
  {
    name: "scheduled-reports",
    cron: "5 * * * *",
    description: "Hourly at :05: e-mail every scheduled report that is due, as an Excel attachment.",
    run: async () => {
      const { runDueReports } = await import("@/server/services/scheduled-reports");
      return runDueReports();
    },
  },
  {
    name: "tender-alerts",
    cron: "10 9 * * *",
    description: "Daily 9:10: tenders due within 3 days and bank guarantees expiring within 15 days.",
    run: async () => {
      const { tenderAlerts } = await import("@/server/services/tenders");
      return tenderAlerts();
    },
  },
];
