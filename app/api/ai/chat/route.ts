import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/server/session";
import { serviceCtx } from "@/server/actions/_util";
import { chatTurn } from "@/server/ai/chat";
import { rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ conversationId: z.string().nullable().optional(), message: z.string().trim().min(1).max(4000) });

/** Assistant turn, streamed as newline-delimited JSON events (see ChatEvent). */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Type a question." }, { status: 400 });
  const rl = rateLimit(`ai:${user.id}`, 30, 60_000);
  if (!rl.ok) return NextResponse.json({ error: `Too many questions. Try again in ${rl.retryAfterSec} s.` }, { status: 429 });
  let svc;
  try { svc = await serviceCtx(user); } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 422 }); }

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const ev of chatTurn(user, svc, parsed.data.conversationId ?? null, parsed.data.message)) controller.enqueue(enc.encode(`${JSON.stringify(ev)}\n`));
      } catch (e) {
        console.error("[ai chat route]", e);
        controller.enqueue(enc.encode(`${JSON.stringify({ type: "error", message: "Something went wrong. Nothing was changed; please try again." })}\n`));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}
