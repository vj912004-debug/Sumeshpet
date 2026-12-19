/**
 * Background worker (pg-boss on the same Postgres).
 * Run: npm run worker   ·   In Docker: the `worker` service.
 */
import { PgBoss } from "pg-boss";
import { PrismaClient } from "@prisma/client";
import { JOBS } from "./jobs";

const TZ = "Asia/Kolkata";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const prisma = new PrismaClient();
  const boss = new PgBoss({ connectionString: url, schema: "pgboss" });
  boss.on("error", (e) => console.error("[worker] pg-boss error", e));
  await boss.start();

  for (const job of JOBS) {
    await boss.createQueue(job.name).catch(() => undefined); // already exists
    await boss.work(job.name, async (jobs) => {
      for (const j of jobs) {
        const started = Date.now();
        try {
          const result = await job.run({ prisma, data: j.data });
          console.log(`[worker] ${job.name} ok in ${Date.now() - started}ms`, result ?? "");
        } catch (e) {
          console.error(`[worker] ${job.name} failed`, e);
          throw e; // pg-boss retries per queue policy
        }
      }
    });
    if (job.cron) await boss.schedule(job.name, job.cron, null, { tz: TZ });
    console.log(`[worker] registered ${job.name}${job.cron ? ` (${job.cron} ${TZ})` : ""}`);
  }

  const shutdown = async () => {
    console.log("[worker] stopping…");
    await boss.stop({ graceful: true });
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  console.log("[worker] ready");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
