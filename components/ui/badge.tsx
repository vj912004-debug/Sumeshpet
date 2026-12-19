import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const pillVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
  {
    variants: {
      tone: {
        neutral: "bg-surface-2 text-muted",
        attention: "bg-accent-soft text-accent-text",
        success: "bg-success-soft text-success",
        danger: "bg-danger-soft text-danger",
        info: "bg-info-soft text-info",
        ink: "bg-ink text-ink-foreground",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export function Badge({ className, tone, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof pillVariants>) {
  return <span className={cn(pillVariants({ tone }), className)} {...props} />;
}

/** Status → tone mapping shared by every document. */
const STATUS_TONE: Record<string, VariantProps<typeof pillVariants>["tone"]> = {
  draft: "neutral",
  "pending approval": "attention",
  approved: "info",
  sent: "info",
  converted: "success",
  "partially converted": "attention",
  closed: "neutral",
  cancelled: "danger",
  overdue: "danger",
  available: "success",
  reserved: "info",
  "on rent": "attention",
  "in transit": "info",
  maintenance: "danger",
  active: "success",
  inactive: "neutral",
};

export function StatusPill({ status, className }: { status: string; className?: string }) {
  const tone = STATUS_TONE[status.toLowerCase()] ?? "neutral";
  return (
    <Badge tone={tone} className={className}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {status}
    </Badge>
  );
}
