"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useTransition } from "react";
import { Bell, Building2, Check, ChevronDown, LogOut, Monitor, Moon, Plus, Rows3, Rows4, Search, Sparkles, Sun } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Avatar, Kbd } from "@/components/ui/misc";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
  Popover, PopoverContent, PopoverTrigger, Tooltip,
} from "@/components/ui/overlay";
import { signOut } from "@/lib/auth-client";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { markNotificationsRead, savePreferences, setWorkingContext } from "@/server/actions/preferences";
import { NEW_MENU } from "./new-menu";
import { CURRENT_PHASE } from "@/lib/nav";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { useUi } from "./ui-store";
import { usePermissions } from "./permissions-context";

export type TopBarProps = {
  user: { name: string; email: string; roleName: string };
  branches: { id: string; code: string; name: string }[];
  fys: { id: string; code: string; isCurrent: boolean; isClosed: boolean }[];
  branchId: string | null;
  fyId: string | null;
  notifications: { id: string; title: string; body: string | null; href: string | null; kind: string; createdAt: string; dueAt: string | null }[];
  dueTodayCount: number;
};

export function TopBar({ user, branches, fys, branchId, fyId, notifications, dueTodayCount }: TopBarProps) {
  const router = useRouter();
  const { setPaletteOpen, setAssistantOpen } = useUi();
  const { can } = usePermissions();
  const { theme, setTheme } = useTheme();
  const [pending, start] = useTransition();
  const branch = branches.find((b) => b.id === branchId);
  const fy = fys.find((f) => f.id === fyId);

  const switchCtx = (next: { branchId?: string; fyId?: string }) => {
    const b = next.branchId ?? branchId;
    const f = next.fyId ?? fyId;
    if (!b || !f) return;
    start(async () => {
      await setWorkingContext({ branchId: b, fyId: f });
      toast.success("Working context updated");
    });
  };

  const changeTheme = (t: "light" | "dark" | "system") => {
    setTheme(t);
    void savePreferences({ theme: t });
  };
  const changeDensity = (d: "comfortable" | "compact") => {
    document.documentElement.dataset.density = d;
    void savePreferences({ density: d });
  };

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-surface px-3">
      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        className="flex h-8 w-full max-w-md cursor-pointer items-center gap-2 rounded-md border border-border bg-surface-2 px-2.5 text-sm text-subtle transition-colors hover:border-border-strong"
        aria-label="Open command palette"
      >
        <Search className="size-4" />
        <span className="truncate">Search or run a command…</span>
        <span className="ml-auto hidden items-center gap-0.5 sm:flex"><Kbd>Ctrl</Kbd><Kbd>K</Kbd></span>
      </button>

      <div className="ml-auto flex items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className={cn("gap-1.5", pending && "opacity-60")} aria-label="Branch and financial year">
              <Building2 />
              <span className="font-mono text-xs">{branch?.code ?? "—"}</span>
              <span className="text-subtle">·</span>
              <span className="font-mono text-xs">FY {fy?.code ?? "—"}</span>
              <ChevronDown className="!size-3 text-subtle" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-60">
            <DropdownMenuLabel>Branch</DropdownMenuLabel>
            {branches.map((b) => (
              <DropdownMenuItem key={b.id} onSelect={() => switchCtx({ branchId: b.id })}>
                <span className="w-10 font-mono text-xs">{b.code}</span> {b.name}
                {b.id === branchId && <Check className="ml-auto !text-info" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Financial year</DropdownMenuLabel>
            {fys.map((f) => (
              <DropdownMenuItem key={f.id} onSelect={() => switchCtx({ fyId: f.id })}>
                <span className="font-mono text-xs">FY {f.code}</span>
                {f.isCurrent && <span className="text-xs text-subtle">current</span>}
                {f.isClosed && <span className="text-xs text-subtle">closed</span>}
                {f.id === fyId && <Check className="ml-auto !text-info" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="primary" size="sm"><Plus /> New</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuLabel>Create</DropdownMenuLabel>
            {NEW_MENU.filter((n) => can(n.module, "create")).map((n) => (
              <DropdownMenuItem key={n.label} onSelect={() => router.push(n.href)}>
                {n.label}
                {n.phase > CURRENT_PHASE && <span className="ml-auto text-[11px] text-subtle">Phase {n.phase}</span>}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <Popover>
          <Tooltip content="Notifications" side="bottom">
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications, ${dueTodayCount} due today`}>
                <Bell />
                {dueTodayCount > 0 && (
                  <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 font-mono text-[10px] font-semibold text-accent-foreground">
                    {dueTodayCount}
                  </span>
                )}
              </Button>
            </PopoverTrigger>
          </Tooltip>
          <PopoverContent className="w-96 p-0">
            <div className="flex items-center justify-between border-b border-border px-3 py-2">
              <p className="text-sm font-semibold">Notifications</p>
              <Button variant="link" size="sm" onClick={() => start(async () => { await markNotificationsRead(); })}>Mark all read</Button>
            </div>
            <ul className="max-h-96 overflow-y-auto">
              {notifications.length === 0 && <li className="px-3 py-8 text-center text-sm text-muted">You are all caught up.</li>}
              {notifications.map((n) => (
                <li key={n.id} className="border-b border-border last:border-0">
                  <Link href={n.href ?? "#"} className="flex gap-2.5 px-3 py-2.5 hover:bg-surface-2">
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.kind === "overdue" ? "bg-danger" : n.kind === "attention" ? "bg-accent" : n.kind === "success" ? "bg-success" : "bg-info")} />
                    <span className="min-w-0">
                      <span className="block text-sm">{n.title}</span>
                      {n.body && <span className="block truncate text-xs text-muted">{n.body}</span>}
                      <span className="block font-mono text-[11px] text-subtle">{formatDateTime(n.dueAt ?? n.createdAt)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="border-t border-border px-3 py-2 text-right">
              <Link href="/notifications" className="text-sm text-accent-text hover:underline">All notifications & settings</Link>
            </div>
          </PopoverContent>
        </Popover>

        <ThemeToggle persist={(t) => void savePreferences({ theme: t })} className="mx-1" />

        <Tooltip content="Assistant" side="bottom">
          <Button variant="ghost" size="icon" onClick={() => setAssistantOpen(true)} aria-label="Open assistant">
            <Sparkles />
          </Button>
        </Tooltip>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="ml-1 flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 hover:bg-surface-2" aria-label="User menu">
              <Avatar name={user.name} />
              <span className="hidden text-left leading-tight lg:block">
                <span className="block text-xs font-medium">{user.name}</span>
                <span className="block text-[11px] text-subtle">{user.roleName}</span>
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56">
            <DropdownMenuLabel>{user.email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Theme</DropdownMenuLabel>
            {([["light", Sun], ["dark", Moon], ["system", Monitor]] as const).map(([t, Icon]) => (
              <DropdownMenuItem key={t} onSelect={() => changeTheme(t)}>
                <Icon /> <span className="capitalize">{t}</span>
                {theme === t && <Check className="ml-auto !text-info" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Density</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => changeDensity("comfortable")}><Rows3 /> Comfortable</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => changeDensity("compact")}><Rows4 /> Compact</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={async () => {
                await signOut();
                router.push("/login");
                router.refresh();
              }}
            >
              <LogOut /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
