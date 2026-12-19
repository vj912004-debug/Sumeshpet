import "server-only";
import { prisma } from "../db";
import { getWorkingContext } from "../context";
import { ForbiddenError, type CurrentUser } from "../session";
import { BusinessError, type ServiceCtx } from "../services/types";
import { ZodError } from "zod";

export type ActionResult<T = undefined> =
  | { ok: true; data?: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string>; warnings?: string[] };

export async function serviceCtx(user: CurrentUser): Promise<ServiceCtx> {
  const ctx = await getWorkingContext(user);
  if (!ctx.fy) throw new BusinessError("No financial year is set up. Open one in Settings first.");
  return { companyId: user.companyId, user: { id: user.id, name: user.name }, branchId: ctx.branch?.id ?? null, fyId: ctx.fy.id };
}

/** Run a service call and translate errors into plain-language results. */
export async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof BusinessError) return { ok: false, error: e.message, fieldErrors: e.fieldErrors, warnings: e.warnings };
    if (e instanceof ForbiddenError) return { ok: false, error: e.message };
    if (e instanceof ZodError) {
      const fieldErrors: Record<string, string> = {};
      for (const i of e.issues) fieldErrors[i.path.join(".")] = i.message;
      return { ok: false, error: "Please fix the highlighted fields.", fieldErrors };
    }
    console.error("[action]", e);
    return { ok: false, error: "Something went wrong while saving. Nothing was changed; please try again." };
  }
}

export const tx = prisma.$transaction.bind(prisma);
