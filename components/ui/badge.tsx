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
  retired: "neutral",
  posted: "success",
  confirmed: "info",
  booked: "info",
  "on site": "attention",
  returned: "success",
  open: "attention",
  scheduled: "info",
  "in progress": "attention",
  "on site now": "attention",
  "work done": "info",
  planned: "info",
  "report submitted": "attention",
  verified: "success",
  done: "success",
  "call raised": "info",
  missed: "danger",
  expired: "danger",
  renewed: "success",
  issued: "success",
  submitted: "attention",
  paid: "success",
  rejected: "danger",
  assessed: "attention",
  billed: "info",
  deducted: "info",
  waived: "neutral",
  healthy: "success",
  watch: "attention",
  "action needed": "danger",
  breached: "danger",
  "at risk": "attention",
  "on track": "success",
  met: "success",
  "partly received": "attention",
  received: "success",
  "partly ordered": "attention",
  ordered: "success",
  "sent to vendors": "info",
  awarded: "success",
  "partly billed": "attention",
  matched: "success",
  direct: "neutral",
  mismatch: "danger",
  overridden: "attention",
  released: "info",
  completed: "success",
  pass: "success",
  fail: "danger",
  conditional: "attention",
  pending: "attention",
  generated: "success",
  failed: "danger",
  "not required": "neutral",
  suggested: "attention",
  unmatched: "neutral",
  invoiced: "info",
  ignored: "neutral",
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
