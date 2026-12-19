import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { DEFAULT_PATTERN, DOC_TYPES, formatDocNo } from "@/lib/number-series";

/**
 * Atomically allocate the next document number for (company, docType, FY, branch).
 * The UPDATE … SET lastValue = lastValue + 1 is a single row-locked statement,
 * so concurrent callers never receive the same number.
 * Call inside the same transaction that inserts the document so a rollback
 * releases nothing (gaps are only possible on hard failures, as in Tally/STERP).
 */
export async function nextDocNo(
  args: { companyId: string; docType: string; fyId: string; branchId?: string | null },
  tx: Prisma.TransactionClient = prisma,
): Promise<string> {
  const where = { companyId: args.companyId, docType: args.docType, fyId: args.fyId, branchId: args.branchId ?? null, isActive: true };
  let series = await tx.numberSeries.findFirst({ where, include: { fy: true, branch: true } });
  // A document type added in a later phase gets its series on first use (default pattern).
  const known = DOC_TYPES[args.docType as keyof typeof DOC_TYPES];
  if (!series && known && !(await tx.numberSeries.findFirst({ where: { companyId: args.companyId, docType: args.docType, fyId: args.fyId } }))) {
    await tx.numberSeries.create({ data: { companyId: args.companyId, docType: args.docType, fyId: args.fyId, branchId: args.branchId ?? null, prefix: known.prefix, pattern: DEFAULT_PATTERN } });
    series = await tx.numberSeries.findFirst({ where, include: { fy: true, branch: true } });
  }
  if (!series) {
    throw new Error(`No active number series for ${args.docType} in this financial year. Set one up in Settings → Number series.`);
  }
  const updated = await tx.numberSeries.update({
    where: { id: series.id },
    data: { lastValue: { increment: 1 } },
    select: { lastValue: true },
  });
  return formatDocNo(series.pattern, {
    prefix: series.prefix,
    fy: series.fy.code,
    branch: series.branch?.code ?? null,
    seq: updated.lastValue,
    padding: series.padding,
  });
}

/** Preview the next number without consuming it. */
export async function previewDocNo(seriesId: string): Promise<string> {
  const s = await prisma.numberSeries.findUniqueOrThrow({ where: { id: seriesId }, include: { fy: true, branch: true } });
  return formatDocNo(s.pattern, { prefix: s.prefix, fy: s.fy.code, branch: s.branch?.code ?? null, seq: s.lastValue + 1, padding: s.padding });
}
