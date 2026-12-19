"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Maximize2, Minimize2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * List → Detail split view. Selection lives in the URL (?id=…) so records are
 * linkable and the back button works; no full page reload. "Pin" expands the
 * detail to full width.
 */
export function useSplitSelection() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const selectedId = params.get("id");
  const pinned = params.get("pin") === "1";
  const setParam = React.useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) next.delete(k);
        else next.set(k, v);
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );
  return {
    selectedId,
    pinned,
    select: (id: string) => setParam({ id }),
    close: () => setParam({ id: null, pin: null }),
    togglePin: () => setParam({ pin: pinned ? null : "1" }),
  };
}

export function SplitView({ list, detail, detailTitle }: { list: React.ReactNode; detail: React.ReactNode | null; detailTitle?: React.ReactNode }) {
  const { selectedId, pinned, close, togglePin } = useSplitSelection();
  const open = Boolean(selectedId && detail);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && open && !document.querySelector("[role=dialog]")) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  return (
    <div className="flex min-h-0 flex-1 gap-4">
      <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", open && pinned && "hidden")}>{list}</div>
      {open && (
        <section
          aria-label="Record detail"
          className={cn(
            "flex min-h-0 flex-col rounded-lg border border-border bg-surface animate-slide-in-right",
            pinned ? "flex-1" : "w-[min(46%,560px)] shrink-0",
          )}
        >
          <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-3">
            <div className="min-w-0 flex-1 truncate text-sm font-semibold">{detailTitle}</div>
            <Button variant="ghost" size="icon-sm" onClick={togglePin} aria-label={pinned ? "Unpin" : "Pin to full screen"} title={pinned ? "Unpin" : "Pin to full screen"}>
              {pinned ? <Minimize2 /> : <Maximize2 />}
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={close} aria-label="Close panel" title="Close (Esc)">
              <X />
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">{detail}</div>
        </section>
      )}
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
