import { headers } from "next/headers";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { computeDiff } from "@/lib/audit-diff";

type AuditInput = {
  companyId: string;
  branchId?: string | null;
  user: { id: string; name: string } | null;
  action: "create" | "update" | "status" | "delete" | "convert" | "cancel" | "approve" | "reject" | "attach" | "detach" | "import" | "print" | "send" | "ai_draft";
  entity: string;
  entityId: string;
  label?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
};

const toJson = (v: unknown) => (v == null ? undefined : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));

/** Write an audit entry with before/after snapshots and a field-level diff. */
export async function writeAudit(input: AuditInput, tx: Prisma.TransactionClient = prisma) {
  let ip: string | null = null;
  let userAgent: string | null = null;
  try {
    const h = await headers();
    ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip");
    userAgent = h.get("user-agent");
  } catch {
    // called outside a request (seed / worker)
  }
  return tx.auditLog.create({
    data: {
      companyId: input.companyId,
      branchId: input.branchId ?? null,
      userId: input.user?.id ?? null,
      userName: input.user?.name ?? "System",
      action: input.action,
      entity: input.entity,
      entityId: input.entityId,
      label: input.label ?? null,
      before: toJson(input.before),
      after: toJson(input.after),
      diff: toJson(computeDiff(input.before ?? null, input.after ?? null)),
      ip,
      userAgent,
    },
  });
}
