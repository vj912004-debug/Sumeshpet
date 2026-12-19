import { requireUser, serialisePermissions } from "@/server/session";
import { getWorkingContext } from "@/server/context";
import { prisma } from "@/server/db";
import { Rail } from "@/components/shell/rail";
import { TopBar } from "@/components/shell/top-bar";
import { CommandPalette } from "@/components/shell/command-palette";
import { AssistantPanel } from "@/components/shell/assistant-panel";
import { PermissionsProvider } from "@/components/shell/permissions-context";
import { ThemeSync } from "@/components/theme/theme-sync";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const ctx = await getWorkingContext(user);
  const endOfDay = new Date();
  endOfDay.setHours(23, 59, 59, 999);
  const [company, notifications, dueTodayCount] = await Promise.all([
    prisma.company.findUnique({ where: { id: user.companyId }, select: { tradeName: true, legalName: true } }),
    prisma.notification.findMany({ where: { userId: user.id, readAt: null }, orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }], take: 20 }),
    prisma.notification.count({ where: { userId: user.id, readAt: null, OR: [{ dueAt: null }, { dueAt: { lte: endOfDay } }] } }),
  ]);

  return (
    <PermissionsProvider value={serialisePermissions(user.permissions)}>
      <ThemeSync saved={user.theme} />
      <div className="flex h-screen overflow-hidden">
        <Rail companyName={company?.tradeName ?? company?.legalName ?? ""} />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar
            user={{ name: user.name, email: user.email, roleName: user.roleName }}
            branches={ctx.branches.map((b) => ({ id: b.id, code: b.code, name: b.name }))}
            fys={ctx.fys.map((f) => ({ id: f.id, code: f.code, isCurrent: f.isCurrent, isClosed: f.isClosed }))}
            branchId={ctx.branch?.id ?? null}
            fyId={ctx.fy?.id ?? null}
            notifications={notifications.map((n) => ({ id: n.id, title: n.title, body: n.body, href: n.href, kind: n.kind, createdAt: n.createdAt.toISOString(), dueAt: n.dueAt?.toISOString() ?? null }))}
            dueTodayCount={dueTodayCount}
          />
          <main id="main" className="flex min-h-0 flex-1 flex-col overflow-y-auto p-5">{children}</main>
        </div>
      </div>
      <CommandPalette />
      <AssistantPanel />
    </PermissionsProvider>
  );
}
