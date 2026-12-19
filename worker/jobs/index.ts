import type { PrismaClient } from "@prisma/client";
import { RENT_SERVE_JOBS } from "./rent-serve";

/**
 * Job registry. Each phase adds jobs here; the worker creates the queue,
 * registers the handler and (if `cron` is set) the schedule in Asia/Kolkata.
 *
 * Phase 2: rental monthly invoices, fleet status, AMC tasks, SLA alerts (./rent-serve.ts).
 * Planned: einvoice.retry (P3), backup.nightly (P4), ai.owner-briefing (P5).
 */
export type JobDef = {
  name: string;
  cron?: string; // evaluated in Asia/Kolkata
  description: string;
  run: (ctx: { prisma: PrismaClient; data: unknown }) => Promise<unknown>;
};

export const JOBS: JobDef[] = [
  {
    name: "system-heartbeat",
    cron: "*/15 * * * *",
    description: "Proves the scheduler is alive; visible in worker logs.",
    run: async () => ({ at: new Date().toISOString() }),
  },
  {
    name: "system-cleanup-sessions",
    cron: "15 3 * * *",
    description: "Delete expired sessions and verification tokens.",
    run: async ({ prisma }) => {
      const now = new Date();
      const [s, v] = await Promise.all([
        prisma.session.deleteMany({ where: { expiresAt: { lt: now } } }),
        prisma.verification.deleteMany({ where: { expiresAt: { lt: now } } }),
      ]);
      return { sessions: s.count, verifications: v.count };
    },
  },
  ...RENT_SERVE_JOBS,
];
