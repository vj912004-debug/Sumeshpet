import "server-only";
import { cookies } from "next/headers";
import { prisma } from "./db";
import type { CurrentUser } from "./session";

export const CTX_COOKIE = "erp.ctx";

/** Working context: the branch and financial year the user is operating in. */
export async function getWorkingContext(user: CurrentUser) {
  const [branches, fys] = await Promise.all([
    prisma.branch.findMany({ where: { companyId: user.companyId, isActive: true }, orderBy: [{ isHeadOffice: "desc" }, { name: "asc" }] }),
    prisma.financialYear.findMany({ where: { companyId: user.companyId }, orderBy: { startDate: "desc" } }),
  ]);
  let saved: { branchId?: string; fyId?: string } = {};
  try {
    saved = JSON.parse((await cookies()).get(CTX_COOKIE)?.value ?? "{}");
  } catch {}
  const branch = branches.find((b) => b.id === saved.branchId) ?? branches.find((b) => b.id === user.branchId) ?? branches[0] ?? null;
  const fy = fys.find((f) => f.id === saved.fyId) ?? fys.find((f) => f.isCurrent) ?? fys[0] ?? null;
  return { branches, fys, branch, fy };
}
