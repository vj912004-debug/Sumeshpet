import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/session";
import { can } from "@/lib/permissions";
import { loadTechJobs } from "@/server/queries/tech";

export const dynamic = "force-dynamic";

/** The technician app's job list (cached on the phone for offline use). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!can(user.permissions, "serve.site-report", "create")) return NextResponse.json({ error: "Your role cannot file site reports." }, { status: 403 });
  return NextResponse.json(await loadTechJobs(user), { headers: { "Cache-Control": "no-store" } });
}
