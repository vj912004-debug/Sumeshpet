import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma } from "../db";
import { deleteObject, putObject } from "../storage";
import { backupFileName, backupsToPrune } from "@/lib/platform";

/**
 * Database backups: a custom-format pg_dump of the whole database, stored in
 * object storage (S3/R2, or ./storage) under backups/. Restoring is a deliberate
 * command-line step (scripts/restore.sh), never a button.
 */
function pgDump(url: string, file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.env.PG_DUMP_PATH || "pg_dump", ["--format=custom", "--no-owner", "--file", file, url], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => { err += String(d); });
    p.on("error", (e) => reject(new Error((e as NodeJS.ErrnoException).code === "ENOENT" ? "pg_dump is not installed on this server (install postgresql-client)." : e.message)));
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(err.trim().split("\n").slice(-2).join(" ") || `pg_dump exited with ${code}`))));
  });
}

export async function runBackup(trigger: "SCHEDULED" | "MANUAL", requestedByName?: string | null) {
  const running = await prisma.backupRecord.findFirst({ where: { status: "RUNNING", createdAt: { gt: new Date(Date.now() - 30 * 60000) } } });
  if (running) throw new Error("A backup is already running.");
  const fileName = backupFileName(new Date());
  const rec = await prisma.backupRecord.create({ data: { trigger, fileName, requestedByName: requestedByName ?? null } });
  const dir = await mkdtemp(path.join(tmpdir(), "sumesh-bk-"));
  try {
    const url = (process.env.DATABASE_URL ?? "").split("?")[0]!;
    if (!url) throw new Error("DATABASE_URL is not set.");
    const file = path.join(dir, fileName);
    await pgDump(url, file);
    const size = (await stat(file)).size;
    const key = `backups/${fileName}`;
    await putObject(key, await readFile(file), "application/octet-stream");
    const done = await prisma.backupRecord.update({ where: { id: rec.id }, data: { status: "OK", storageKey: key, sizeBytes: BigInt(size), finishedAt: new Date() } });
    await pruneBackups();
    return done;
  } catch (e) {
    await prisma.backupRecord.update({ where: { id: rec.id }, data: { status: "FAILED", error: (e as Error).message.slice(0, 500), finishedAt: new Date() } });
    throw e;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Keep 14 daily, 8 weekly and 12 monthly backups; delete the rest from storage. */
export async function pruneBackups() {
  const ok = await prisma.backupRecord.findMany({ where: { status: "OK", storageKey: { not: null } }, select: { id: true, fileName: true, storageKey: true } });
  const drop = new Set(backupsToPrune(ok.map((b) => b.fileName!).filter(Boolean), new Date()));
  let n = 0;
  for (const b of ok) {
    if (!b.fileName || !drop.has(b.fileName)) continue;
    await deleteObject(b.storageKey!);
    await prisma.backupRecord.update({ where: { id: b.id }, data: { status: "PRUNED", storageKey: null } });
    n++;
  }
  return { pruned: n };
}
