"use client";
import * as React from "react";
import { Dialog as D, DropdownMenu as DM, Tooltip as T, Popover as P, Tabs as TB, Switch as SW, Checkbox as CB } from "radix-ui";
import { Check, X } from "lucide-react";
import { cn } from "@/lib/utils";

// ── Dialog ────────────────────────────────────────────────
export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;
export function DialogContent({ className, children, title, description, ...props }: React.ComponentProps<typeof D.Content> & { title: string; description?: string }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-black/40 animate-fade-in" />
      <D.Content
        className={cn("fixed left-1/2 top-[8vh] z-50 max-h-[84vh] overflow-y-auto w-[min(92vw,520px)] -translate-x-1/2 rounded-lg border border-border bg-surface p-5 shadow-xl animate-fade-in focus:outline-none", className)}
        {...props}
      >
        <D.Title className="text-base font-semibold">{title}</D.Title>
        {description && <D.Description className="mt-1 text-sm text-muted">{description}</D.Description>}
        <div className="mt-4">{children}</div>
        <D.Close className="absolute right-3 top-3 rounded p-1 text-muted hover:bg-surface-2" aria-label="Close">
          <X className="size-4" />
        </D.Close>
      </D.Content>
    </D.Portal>
  );
}

// ── Sheet (right slide-over) ─────────────────────────────
export function SheetContent({ className, children, title, ...props }: React.ComponentProps<typeof D.Content> & { title: string }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-black/30 animate-fade-in" />
      <D.Content
        className={cn("fixed right-0 top-0 z-50 flex h-full w-[min(100vw,440px)] flex-col border-l border-border bg-surface shadow-xl animate-slide-in-right focus:outline-none", className)}
        {...props}
      >
        <div className="flex h-12 items-center justify-between border-b border-border px-4">
          <D.Title className="text-sm font-semibold">{title}</D.Title>
          <D.Close className="rounded p-1 text-muted hover:bg-surface-2" aria-label="Close">
            <X className="size-4" />
          </D.Close>
        </div>
        <D.Description className="sr-only">{title}</D.Description>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </D.Content>
    </D.Portal>
  );
}

// ── Dropdown menu ─────────────────────────────────────────
export const DropdownMenu = DM.Root;
export const DropdownMenuTrigger = DM.Trigger;
export function DropdownMenuContent({ className, align = "end", ...props }: React.ComponentProps<typeof DM.Content>) {
  return (
    <DM.Portal>
      <DM.Content
        align={align}
        sideOffset={6}
        className={cn("z-50 min-w-48 rounded-lg border border-border bg-surface p-1 shadow-lg animate-fade-in", className)}
        {...props}
      />
    </DM.Portal>
  );
}
export function DropdownMenuItem({ className, ...props }: React.ComponentProps<typeof DM.Item>) {
  return (
    <DM.Item
      className={cn("flex cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-surface-2 data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-muted", className)}
      {...props}
    />
  );
}
export function DropdownMenuLabel({ className, ...props }: React.ComponentProps<typeof DM.Label>) {
  return <DM.Label className={cn("px-2 py-1.5 text-xs font-medium text-subtle", className)} {...props} />;
}
export function DropdownMenuSeparator() {
  return <DM.Separator className="my-1 h-px bg-border" />;
}

// ── Tooltip ───────────────────────────────────────────────
export const TooltipProvider = T.Provider;
export function Tooltip({ content, children, side = "right" }: { content: React.ReactNode; children: React.ReactNode; side?: "top" | "right" | "bottom" | "left" }) {
  return (
    <T.Root delayDuration={250}>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content side={side} sideOffset={6} className="z-50 rounded-md bg-ink px-2 py-1 text-xs text-ink-foreground animate-fade-in">
          {content}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}

// ── Popover ───────────────────────────────────────────────
export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export function PopoverContent({ className, align = "end", ...props }: React.ComponentProps<typeof P.Content>) {
  return (
    <P.Portal>
      <P.Content align={align} sideOffset={6} className={cn("z-50 w-80 rounded-lg border border-border bg-surface shadow-lg animate-fade-in", className)} {...props} />
    </P.Portal>
  );
}

// ── Tabs ──────────────────────────────────────────────────
export const Tabs = TB.Root;
export function TabsList({ className, ...props }: React.ComponentProps<typeof TB.List>) {
  return <TB.List className={cn("flex gap-1 border-b border-border", className)} {...props} />;
}
export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TB.Trigger>) {
  return (
    <TB.Trigger
      className={cn("-mb-px cursor-pointer border-b-2 border-transparent px-3 py-2 text-sm text-muted transition-colors hover:text-foreground data-[state=active]:border-foreground data-[state=active]:text-foreground", className)}
      {...props}
    />
  );
}
export const TabsContent = TB.Content;

// ── Switch / Checkbox ────────────────────────────────────
export function Switch({ className, ...props }: React.ComponentProps<typeof SW.Root>) {
  return (
    <SW.Root
      className={cn("relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full bg-surface-3 transition-colors data-[state=checked]:bg-info", className)}
      {...props}
    >
      <SW.Thumb className="block size-4 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[18px]" />
    </SW.Root>
  );
}
export function Checkbox({ className, ...props }: React.ComponentProps<typeof CB.Root>) {
  return (
    <CB.Root
      className={cn("flex size-4 shrink-0 cursor-pointer items-center justify-center rounded border border-border-strong bg-surface data-[state=checked]:border-info data-[state=checked]:bg-info", className)}
      {...props}
    >
      <CB.Indicator>
        <Check className="size-3 text-white" strokeWidth={3} />
      </CB.Indicator>
    </CB.Root>
  );
}
