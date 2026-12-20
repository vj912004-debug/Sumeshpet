"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { Command } from "cmdk";
import { Dialog as D } from "radix-ui";
import { ArrowRight, CornerDownLeft, FilePlus2, Moon, Rows3, Search, Sparkles, Sun, Bell, ScanLine, MailOpen, Newspaper } from "lucide-react";
import { CURRENT_PHASE, NAV } from "@/lib/nav";
import { globalSearch, type SearchHit } from "@/server/actions/search";
import { savePreferences } from "@/server/actions/preferences";
import { Kbd } from "@/components/ui/misc";
import { NAV_ICONS } from "./icons";
import { useUi } from "./ui-store";
import { usePermissions } from "./permissions-context";
import { NEW_MENU } from "./new-menu";

const itemClass =
  "flex h-9 cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 text-sm text-foreground data-[selected=true]:bg-surface-2 data-[disabled=true]:opacity-45 [&_svg]:size-4 [&_svg]:text-muted";
const groupClass = "[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-subtle";

/** ⌘K / Ctrl+K — search anything, run actions, jump anywhere. */
export function CommandPalette() {
  const router = useRouter();
  const { paletteOpen: open, setPaletteOpen: setOpen, setAssistantOpen, askAssistant } = useUi();
  const { can } = usePermissions();
  const { resolvedTheme, setTheme } = useTheme();
  const [query, setQuery] = React.useState("");
  const [hits, setHits] = React.useState<SearchHit[]>([]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!useUi.getState().paletteOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  React.useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  React.useEffect(() => {
    let cancelled = false;
    if (query.trim().length < 2) {
      setHits([]);
      return;
    }
    const t = setTimeout(async () => {
      const r = await globalSearch(query);
      if (!cancelled) setHits(r);
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <D.Root open={open} onOpenChange={setOpen}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/40 animate-fade-in" />
        <D.Content className="fixed left-1/2 top-[12vh] z-50 w-[min(94vw,640px)] -translate-x-1/2 overflow-hidden rounded-lg border border-border bg-surface shadow-2xl animate-fade-in focus:outline-none">
          <D.Title className="sr-only">Command palette</D.Title>
          <D.Description className="sr-only">Search records, run actions and navigate</D.Description>
          <Command label="Command palette" loop shouldFilter>
            <div className="flex items-center gap-2 border-b border-border px-3">
              <Search className="size-4 text-subtle" aria-hidden />
              <Command.Input
                value={query}
                onValueChange={setQuery}
                placeholder="Search document no., customer, GSTIN, serial… or type a command"
                className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
              />
              <Kbd>Esc</Kbd>
            </div>
            <Command.List className="max-h-[60vh] overflow-y-auto p-1.5">
              <Command.Empty className="px-3 py-8 text-center text-sm text-muted">No results for “{query}”.</Command.Empty>

              {query.trim().length >= 3 && (
                <Command.Group heading="Assistant" className={groupClass} forceMount>
                  <Command.Item forceMount value={`ask assistant ai ${query}`} onSelect={() => run(() => askAssistant(query.trim()))} className={itemClass}>
                    <Sparkles /> <span className="truncate">Ask the assistant: “{query.trim()}”</span>
                    <span className="ml-auto text-[11px] text-subtle">read-only · drafts</span>
                  </Command.Item>
                </Command.Group>
              )}

              {hits.length > 0 && (
                <Command.Group heading="Records" className={groupClass}>
                  {hits.map((h) => (
                    <Command.Item key={`${h.kind}-${h.id}`} value={`${h.kind} ${h.title} ${h.subtitle ?? ""} ${query}`} onSelect={() => run(() => router.push(h.href))} className={itemClass}>
                      <span className="w-14 shrink-0 font-mono text-[10px] uppercase text-subtle">{h.kind}</span>
                      <span className="truncate">{h.title}</span>
                      {h.subtitle && <span className="truncate text-xs text-muted">{h.subtitle}</span>}
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              <Command.Group heading="Create" className={groupClass}>
                {NEW_MENU.filter((n) => can(n.module, "create")).map((n) => (
                  <Command.Item key={n.label} value={`new ${n.label} ${n.keywords ?? ""}`} onSelect={() => run(() => router.push(n.href))} className={itemClass}>
                    <FilePlus2 /> New {n.label.toLowerCase()}
                    {n.phase > CURRENT_PHASE && <span className="ml-auto text-[11px] text-subtle">Phase {n.phase}</span>}
                  </Command.Item>
                ))}
              </Command.Group>

              <Command.Group heading="AI" className={groupClass}>
                {can("buy.bill", "create") && (
                  <Command.Item value="ai scan vendor bill invoice photo ocr purchase bill" onSelect={() => run(() => router.push("/buy/bills?scan=1"))} className={itemClass}>
                    <ScanLine /> Scan a vendor bill into a draft purchase bill
                  </Command.Item>
                )}
                {can("sell.quotation", "create") && (
                  <Command.Item value="ai quote from enquiry email draft quotation paste" onSelect={() => run(() => router.push("/sell/quotations?enquiry=1"))} className={itemClass}>
                    <MailOpen /> Draft a quotation from an enquiry e-mail
                  </Command.Item>
                )}
                {can("insights.cockpit", "view") && (
                  <Command.Item value="ai owner briefing daily summary" onSelect={() => run(() => router.push("/insights/briefing"))} className={itemClass}>
                    <Newspaper /> Today’s owner briefing
                  </Command.Item>
                )}
              </Command.Group>

              <Command.Group heading="Go to" className={groupClass}>
                {NAV.flatMap((g) =>
                  g.items.filter((i) => can(i.module, "view")).map((i) => {
                    const Icon = NAV_ICONS[g.icon] ?? ArrowRight;
                    return (
                      <Command.Item key={i.href} value={`${g.label} ${i.label} ${(i.keywords ?? []).join(" ")}`} onSelect={() => run(() => router.push(i.href))} className={itemClass}>
                        <Icon />
                        <span className="text-muted">{g.label}</span>
                        <ArrowRight className="!size-3" />
                        {i.label}
                      </Command.Item>
                    );
                  }),
                )}
              </Command.Group>

              <Command.Group heading="Preferences" className={groupClass}>
                <Command.Item value="notifications alerts inbox email whatsapp preferences" onSelect={() => run(() => router.push("/notifications"))} className={itemClass}>
                  <Bell /> Notifications & alert settings
                </Command.Item>
                <Command.Item
                  value="toggle theme dark light mode"
                  onSelect={() =>
                    run(() => {
                      const next = resolvedTheme === "dark" ? "light" : "dark";
                      setTheme(next);
                      void savePreferences({ theme: next });
                    })
                  }
                  className={itemClass}
                >
                  {resolvedTheme === "dark" ? <Sun /> : <Moon />} Switch to {resolvedTheme === "dark" ? "light" : "dark"} mode
                </Command.Item>
                <Command.Item
                  value="toggle density compact comfortable"
                  onSelect={() =>
                    run(() => {
                      const el = document.documentElement;
                      const next = el.dataset.density === "compact" ? "comfortable" : "compact";
                      el.dataset.density = next;
                      void savePreferences({ density: next });
                    })
                  }
                  className={itemClass}
                >
                  <Rows3 /> Toggle compact density
                </Command.Item>
                <Command.Item value="ask ai assistant" onSelect={() => run(() => setAssistantOpen(true))} className={itemClass}>
                  <Sparkles /> Ask the assistant
                </Command.Item>
              </Command.Group>
            </Command.List>
            <div className="flex items-center gap-3 border-t border-border px-3 py-2 text-[11px] text-subtle">
              <span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> move</span>
              <span className="flex items-center gap-1"><Kbd><CornerDownLeft className="size-3" /></Kbd> open</span>
              <span className="ml-auto flex items-center gap-1"><Kbd>Ctrl</Kbd><Kbd>K</Kbd> toggle</span>
            </div>
          </Command>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
