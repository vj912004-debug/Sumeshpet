"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { NAV } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { Tooltip } from "@/components/ui/overlay";
import { NAV_ICONS } from "./icons";
import { useUi } from "./ui-store";
import { usePermissions } from "./permissions-context";

export function Rail({ companyName }: { companyName: string }) {
  const pathname = usePathname();
  const { railCollapsed, toggleRail } = useUi();
  const { can } = usePermissions();

  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => can(i.module, "view")) })).filter((g) => g.items.length > 0);
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + "/");

  return (
    <aside
      className={cn(
        "flex h-full shrink-0 flex-col border-r border-border bg-surface transition-[width] duration-150",
        railCollapsed ? "w-14" : "w-60",
      )}
    >
      <div className="flex h-12 items-center gap-2 border-b border-border px-3">
        <Logo />
        {!railCollapsed && (
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold">Sumesh ERP</p>
            <p className="truncate text-[11px] text-subtle">{companyName}</p>
          </div>
        )}
      </div>

      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-2 py-2">
        {groups.map((g) => {
          const Icon = NAV_ICONS[g.icon] ?? NAV_ICONS.Sun!;
          const groupActive = g.items.some((i) => isActive(i.href));
          if (railCollapsed) {
            return (
              <Tooltip key={g.key} content={g.label}>
                <Link
                  href={g.items[0]!.href}
                  aria-label={g.label}
                  className={cn(
                    "mb-1 flex size-10 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-foreground",
                    groupActive && "bg-selected text-foreground",
                  )}
                >
                  <Icon className="size-[18px]" />
                </Link>
              </Tooltip>
            );
          }
          if (g.items.length === 1 && g.key === "home") {
            const item = g.items[0]!;
            return (
              <Link
                key={g.key}
                href={item.href}
                className={cn(
                  "mb-2 flex h-8 items-center gap-2.5 rounded-md px-2 text-sm font-medium text-foreground hover:bg-surface-2",
                  isActive(item.href) && "bg-selected text-foreground",
                )}
              >
                <Icon className="size-4" /> {item.label}
              </Link>
            );
          }
          return (
            <div key={g.key} className="mb-3">
              <p className="flex items-center gap-2 px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-subtle">
                <Icon className="size-3.5" /> {g.label}
              </p>
              {g.items.map((i) => (
                <Link
                  key={i.href}
                  href={i.href}
                  aria-current={isActive(i.href) ? "page" : undefined}
                  className={cn(
                    "flex h-7 items-center rounded-md pl-7 pr-2 text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-foreground",
                    isActive(i.href) && "bg-selected font-medium text-foreground shadow-[inset_2px_0_0_var(--info)]",
                  )}
                >
                  <span className="truncate">{i.label}</span>
                </Link>
              ))}
            </div>
          );
        })}
      </nav>

      <button
        type="button"
        onClick={toggleRail}
        className="flex h-10 cursor-pointer items-center gap-2 border-t border-border px-4 text-xs text-muted hover:text-foreground"
        aria-label={railCollapsed ? "Expand navigation" : "Collapse navigation"}
      >
        {railCollapsed ? <PanelLeftOpen className="size-4" /> : <><PanelLeftClose className="size-4" /> Collapse</>}
      </button>
    </aside>
  );
}

export function Logo({ className }: { className?: string }) {
  // A drop of oil inside a steel ring.
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8 shrink-0", className)} aria-hidden>
      <rect x="0.5" y="0.5" width="31" height="31" rx="7.5" fill="#0E1726" className="stroke-border-strong" />
      <circle cx="16" cy="16" r="10" fill="none" strokeWidth="2" stroke="#F7F8FA" strokeOpacity="0.3" />
      <path d="M16 8.5c3 4 5 6.6 5 9.2a5 5 0 0 1-10 0c0-2.6 2-5.2 5-9.2Z" fill="#E8A317" />
    </svg>
  );
}
