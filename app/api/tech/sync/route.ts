import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/session";
import { can } from "@/lib/permissions";
import { getWorkingContext } from "@/server/context";
import { canWorkOnVisit } from "@/server/queries/tech";
import { startVisit, submitSiteReport } from "@/server/services/service-calls";
import { storeFor } from "@/server/site-storage";
import { BusinessError, type ServiceCtx } from "@/server/services/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const item = z.discriminatedUnion("type", [
  z.object({ id: z.string(), type: z.literal("arrive"), visitId: z.string(), at: z.string() }),
  z.object({ id: z.string(), type: z.literal("report"), payload: z.record(z.string(), z.unknown()) }),
]);
const body = z.object({ items: z.array(item).min(1).max(20) });

/**
 * Replays the technician app's offline outbox. Each item is processed on its own and
 * reported back, so a bad item never blocks the rest. Reports are idempotent on clientId.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!can(user.permissions, "serve.site-report", "create")) return NextResponse.json({ error: "Your role cannot file site reports." }, { status: 403 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const wc = await getWorkingContext(user);
  if (!wc.fy) return NextResponse.json({ error: "No financial year is open." }, { status: 409 });
  const ctx: ServiceCtx = { companyId: user.companyId, user: { id: user.id, name: user.name }, branchId: wc.branch?.id ?? null, fyId: wc.fy.id };
  const store = storeFor(user.companyId, "SiteReport");
  const results: { id: string; ok: boolean; error?: string; docNo?: string; duplicate?: boolean; retry?: boolean }[] = [];
  for (const it of parsed.data.items) {
    try {
      const visitId = it.type === "arrive" ? it.visitId : String(it.payload.visitId ?? "");
      if (!(await canWorkOnVisit(user, visitId))) throw new BusinessError("This job is not assigned to you.");
      if (it.type === "arrive") {
        await startVisit(ctx, it.visitId, new Date(it.at));
        results.push({ id: it.id, ok: true });
      } else {
        const r = await submitSiteReport(ctx, it.payload as never, store);
        results.push({ id: it.id, ok: true, docNo: r.report.docNo, duplicate: r.duplicate });
      }
    } catch (e) {
      if (e instanceof BusinessError) results.push({ id: it.id, ok: false, error: e.message });
      else if (e instanceof z.ZodError) results.push({ id: it.id, ok: false, error: e.issues.map((i) => i.message).join("; ") });
      else { console.error("[tech-sync]", e); results.push({ id: it.id, ok: false, error: "Server error; will retry.", retry: true }); }
    }
  }
  return NextResponse.json({ results });
}
