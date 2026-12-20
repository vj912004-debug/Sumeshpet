import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { prisma } from "./db";

export const auth = betterAuth({
  appName: "Sumesh ERP",
  // BETTER_AUTH_URL wins; on Vercel fall back to the production domain so links and cookies work.
  baseURL: process.env.BETTER_AUTH_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined),
  // Extra allowed origins (comma-separated), e.g. a LAN IP or a second domain.
  trustedOrigins: [
    ...(process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    // Vercel preview and production domains of this deployment
    ...[process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL].filter(Boolean).map((h) => `https://${h}`),
  ],
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    // Users are created by an admin (Settings → Users), never by self sign-up.
    disableSignUp: true,
    minPasswordLength: 8,
  },
  rateLimit: {
    // On by default in production. AUTH_RATE_LIMIT=off is for automated tests only.
    enabled: process.env.AUTH_RATE_LIMIT !== "off",
    customRules: { "/sign-in/email": { window: 60, max: 10 } },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24,
  },
  user: {
    additionalFields: {
      companyId: { type: "string", required: false, input: false },
      roleId: { type: "string", required: false, input: false },
      branchId: { type: "string", required: false, input: false },
      isActive: { type: "boolean", required: false, input: false },
      theme: { type: "string", required: false, input: false },
      density: { type: "string", required: false, input: false },
    },
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { isActive: true } });
          if (!user?.isActive) return false; // deactivated users cannot sign in
          return { data: session };
        },
        after: async (session) => {
          const user = await prisma.user.update({
            where: { id: session.userId },
            data: { lastLoginAt: new Date() },
            select: { id: true, name: true, companyId: true },
          });
          await prisma.auditLog.create({
            data: {
              companyId: user.companyId,
              userId: user.id,
              userName: user.name,
              action: "login",
              entity: "User",
              entityId: user.id,
              label: user.name,
              ip: session.ipAddress ?? null,
              userAgent: session.userAgent ?? null,
            },
          });
        },
      },
    },
  },
  plugins: [nextCookies()],
});
