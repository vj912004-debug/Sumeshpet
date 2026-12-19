import { NextResponse } from "next/server";
import { z } from "zod";
import { rateLimit } from "@/lib/rate-limit";
import { raiseCallFromQr } from "@/server/services/service-calls";
import { BusinessError } from "@/server/services/types";

const body = z.object({
  token: z.string().min(10).max(64),
  name: z.string().trim().min(2, "Enter your name").max(80),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a 10-digit mobile number"),
  description: z.string().trim().min(5, "Describe the problem").max(1000),
  website: z.string().max(0).optional(), // honeypot
});

/** Public service request from the QR sticker on a machine (no login). */
export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
  const rl = rateLimit(`qr:${ip}`, 5, 15 * 60_000);
  if (!rl.ok) return NextResponse.json({ error: "Too many requests. Please try again later or call us." }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the form." }, { status: 400 });
  try {
    const call = await raiseCallFromQr(parsed.data.token, parsed.data);
    return NextResponse.json({ ok: true, ref: call.docNo });
  } catch (e) {
    if (e instanceof BusinessError) return NextResponse.json({ error: e.message }, { status: 422 });
    console.error("[qr-call]", e);
    return NextResponse.json({ error: "Something went wrong. Please call us." }, { status: 500 });
  }
}
