"use client";
import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Visible Light / Dark switch. `persist` saves the choice to the user's
 * profile (signed-in screens); on the login page it is kept on this device only.
 */
export function ThemeToggle({ persist, className }: { persist?: (t: "light" | "dark") => void; className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const current = mounted ? resolvedTheme : undefined;

  const choose = (t: "light" | "dark") => {
    setTheme(t);
    persist?.(t);
  };

  return (
    <div role="radiogroup" aria-label="Colour mode" className={cn("inline-flex h-8 items-center rounded-md border border-border-strong bg-surface-2 p-0.5", className)}>
      {([["light", Sun, "Light"], ["dark", Moon, "Dark"]] as const).map(([t, Icon, label]) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={current === t}
          aria-label={`${label} mode`}
          title={`${label} mode`}
          onClick={() => choose(t)}
          className={cn(
            "flex h-full cursor-pointer items-center gap-1.5 rounded px-2 text-xs font-medium text-muted transition-colors hover:text-foreground",
            current === t && "bg-surface text-foreground shadow-[0_0_0_1px_var(--border-strong)]",
          )}
        >
          <Icon className="size-3.5" />
          <span className="hidden xl:inline">{label}</span>
        </button>
      ))}
    </div>
  );
}
