import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Smart empty state — explains what goes here and offers the one-click action. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  actions,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-lg border border-dashed border-border-strong px-6 py-12 text-center", className)}>
      <div className="mb-3 flex size-11 items-center justify-center rounded-lg bg-surface-2">
        <Icon className="size-5 text-muted" aria-hidden />
      </div>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-muted">{description}</p>
      {actions && <div className="mt-4 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}
