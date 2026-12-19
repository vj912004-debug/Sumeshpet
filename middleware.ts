import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic redirect only (cookie presence). Real authorisation happens
 * server-side in requireUser / requirePermission.
 */
const SESSION_COOKIES = ["better-auth.session_token", "__Secure-better-auth.session_token"];

export function middleware(req: NextRequest) {
  const hasSession = SESSION_COOKIES.some((c) => req.cookies.has(c));
  const { pathname } = req.nextUrl;
  // public: login, the QR service-request form, the technician service worker
  const isPublic = pathname === "/login" || pathname.startsWith("/q/") || pathname === "/sw.js";
  if (!hasSession && !isPublic) {
    const url = new URL("/login", req.url);
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|manifest.webmanifest|icons|.*\\.(?:svg|png|jpg|ico|webmanifest)$).*)"],
};
