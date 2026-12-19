import * as React from "react";
import { Label as LabelPrimitive } from "radix-ui";
import { Link2 } from "lucide-react";
import { cn } from "@/lib/utils";

export function Label({ className, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return <LabelPrimitive.Root className={cn("text-xs font-medium text-muted", className)} {...props} />;
}

/**
 * Form field wrapper. `fetchedFrom` renders the "derived" hint used across the
 * app: fields filled from a master/parent document show where they came from.
 */
export function Field({
  label,
  htmlFor,
  error,
  hint,
  fetchedFrom,
  required,
  className,
  children,
}: {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  fetchedFrom?: string;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  // Tie the label to a single child control when no explicit id is given, so
  // every field is announced (and addressable) by its label.
  const autoId = React.useId();
  let forId = htmlFor;
  let control = children;
  if (!forId && React.isValidElement<{ id?: string }>(children) && typeof children.type !== "symbol") {
    forId = children.props.id ?? autoId;
    if (!children.props.id) control = React.cloneElement(children, { id: forId });
  }
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <Label htmlFor={forId}>
        {label}
        {required && <span className="text-danger"> *</span>}
      </Label>
      {control}
      {error ? (
        <p role="alert" className="text-xs text-danger">{error}</p>
      ) : fetchedFrom ? (
        <p className="flex items-center gap-1 text-xs text-subtle">
          <Link2 className="size-3" aria-hidden /> fetched from {fetchedFrom}
        </p>
      ) : hint ? (
        <p className="text-xs text-subtle">{hint}</p>
      ) : null}
    </div>
  );
}
