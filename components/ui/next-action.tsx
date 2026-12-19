"use client";
import type { LucideIcon } from "lucide-react";
import { Sparkles } from "lucide-react";
import { Button } from "./button";
import { cn } from "@/lib/utils";

export type NextAction = { label: string; icon?: LucideIcon; onClick?: () => void; primary?: boolean; shortcut?: string };

/** Next Best Action bar — 1–3 status-driven buttons for what normally comes next. */
export function NextBestActionBar({ actions, hint, className }: { actions: NextAction[]; hint?: string; className?: string }) {
  if (actions.length === 0 && !hint) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2", className)}>
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
        <Sparkles className="size-3.5 text-info" aria-hidden />
        {hint ?? "Next step"}
      </span>
      {actions.length > 0 && <div className="ml-auto flex flex-wrap gap-2">
        {actions.slice(0, 3).map((a) => {
          const Icon = a.icon;
          return (
            <Button key={a.label} size="sm" variant={a.primary ? "primary" : "outline"} onClick={a.onClick} title={a.shortcut}>
              {Icon && <Icon />}
              {a.label}
            </Button>
          );
        })}
      </div>}
    </div>
  );
}
