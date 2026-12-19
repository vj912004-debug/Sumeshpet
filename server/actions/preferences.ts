"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "../db";
import { requireUser } from "../session";
import { CTX_COOKIE } from "../context";

const prefSchema = z.object({
  theme: z.enum(["light", "dark", "system"]).optional(),
  density: z.enum(["comfortable", "compact"]).optional(),
});

export async function savePreferences(input: z.input<typeof prefSchema>) {
  const user = await requireUser();
  const data = prefSchema.parse(input);
  await prisma.user.update({ where: { id: user.id }, data });
  return { ok: true as const };
}

const ctxSchema = z.object({ branchId: z.string().min(1), fyId: z.string().min(1) });

export async function setWorkingContext(input: z.input<typeof ctxSchema>) {
  const user = await requireUser();
  const { branchId, fyId } = ctxSchema.parse(input);
  // ensure both belong to the user's company
  const [b, f] = await Promise.all([
    prisma.branch.findFirst({ where: { id: branchId, companyId: user.companyId } }),
    prisma.financialYear.findFirst({ where: { id: fyId, companyId: user.companyId } }),
  ]);
  if (!b || !f) throw new Error("Branch or financial year not found.");
  (await cookies()).set(CTX_COOKIE, JSON.stringify({ branchId, fyId }), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
  return { ok: true as const };
}

export async function markNotificationsRead(ids?: string[]) {
  const user = await requireUser();
  await prisma.notification.updateMany({
    where: { userId: user.id, readAt: null, ...(ids ? { id: { in: ids } } : {}) },
    data: { readAt: new Date() },
  });
  revalidatePath("/", "layout");
  return { ok: true as const };
}
