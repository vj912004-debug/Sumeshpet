"use client";
import * as React from "react";
import Link from "next/link";
import { Dialog as D } from "radix-ui";
import { ArrowUp, Bot, Check, FileText, History, Loader2, MessageSquarePlus, ShieldAlert, Sparkles, Trash2, TriangleAlert, Wrench } from "lucide-react";
import { SheetContent } from "@/components/ui/overlay";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/misc";
import { archiveConversation, listConversations, loadConversation, type ConversationRow } from "@/server/actions/ai";
import { cn } from "@/lib/utils";
import { useUi } from "./ui-store";

type ToolChip = { name: string; label: string; status: "running" | "OK" | "DENIED" | "ERROR" };
type Msg = { id: string; role: "user" | "assistant"; content: string; links: { label: string; href: string }[]; drafts: { id: string; docNo: string; href: string; label: string }[]; tools: ToolChip[]; note?: string | null; error?: boolean; pending?: boolean };

const EXAMPLES = [
  "Which rental machines are free next week above 4000 LPH?",
  "What is the outstanding for Demo Gujarat Power Transmission?",
  "Draft a quote for a 6000 LPH double stage skid plant for Demo Steel Works",
  "ड्राफ्ट कोटेशन: 6000 LPH डबल स्टेज प्लांट, Demo Steel Works",
  "આજે કયા AMC વિઝિટ બાકી છે?",
  "Show overdue rental returns",
];

/** Tiny, safe renderer for the assistant's text: paragraphs, bullet lines and **bold**. No HTML is injected. */
function RichText({ text }: { text: string }) {
  const bold = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <b key={i}>{p.slice(2, -2)}</b> : <React.Fragment key={i}>{p}</React.Fragment>));
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = () => { if (list.length) { blocks.push(<ul key={`u${blocks.length}`} className="my-1 space-y-0.5 pl-4">{list.map((l, i) => <li key={i} className="list-disc">{bold(l)}</li>)}</ul>); list = []; } };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const m = line.match(/^\s*(?:[-•*]|\d+[.)])\s+(.*)$/);
    if (m) { list.push(m[1]!); continue; }
    flush();
    if (!line.trim()) continue;
    const h = line.match(/^#{1,4}\s+(.*)$/);
    blocks.push(<p key={`p${blocks.length}`} className={cn("my-1", h && "font-semibold")}>{bold(h ? h[1]! : line)}</p>);
  }
  flush();
  return <div className="text-sm leading-relaxed">{blocks}</div>;
}

export function AssistantPanel() {
  const { assistantOpen, setAssistantOpen, assistantPrompt, clearAssistantPrompt } = useUi();
  const [messages, setMessages] = React.useState<Msg[]>([]);
  const [conversationId, setConversationId] = React.useState<string | null>(null);
  const [input, setInput] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [view, setView] = React.useState<"chat" | "history">("chat");
  const [history, setHistory] = React.useState<ConversationRow[] | null>(null);
  const [provider, setProvider] = React.useState<string | null>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const abortRef = React.useRef<AbortController | null>(null);

  // Alt+A toggles the assistant from anywhere
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyA") { e.preventDefault(); setAssistantOpen(!useUi.getState().assistantOpen); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setAssistantOpen]);

  React.useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [messages]);
  React.useEffect(() => { if (assistantOpen && view === "chat") setTimeout(() => inputRef.current?.focus(), 50); }, [assistantOpen, view]);

  const patchLast = (fn: (m: Msg) => Msg) => setMessages((ms) => ms.map((m, i) => (i === ms.length - 1 ? fn(m) : m)));

  const send = React.useCallback(async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setView("chat");
    setInput("");
    setBusy(true);
    setMessages((ms) => [...ms, { id: `u${Date.now()}`, role: "user", content: q, links: [], drafts: [], tools: [] }, { id: `a${Date.now()}`, role: "assistant", content: "", links: [], drafts: [], tools: [], pending: true }]);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const res = await fetch("/api/ai/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId, message: q }), signal: ctrl.signal });
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({ error: "The assistant is not available right now." }));
        patchLast((m) => ({ ...m, content: err.error ?? "The assistant is not available right now.", error: true, pending: false }));
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const ev = JSON.parse(line);
          if (ev.type === "conversation") { setConversationId(ev.id); setProvider(ev.provider); }
          else if (ev.type === "text") patchLast((m) => ({ ...m, content: m.content + ev.delta }));
          else if (ev.type === "tool") patchLast((m) => {
            const others = m.tools.filter((t) => !(t.name === ev.name && t.status === "running"));
            return { ...m, tools: [...others, { name: ev.name, label: ev.label, status: ev.status }] };
          });
          else if (ev.type === "done") { setProvider(ev.provider); patchLast((m) => ({ ...m, links: ev.links, drafts: ev.drafts, note: ev.note, pending: false })); }
          else if (ev.type === "error") patchLast((m) => ({ ...m, content: ev.message, error: true, pending: false }));
        }
      }
      patchLast((m) => ({ ...m, pending: false }));
    } catch (e) {
      if ((e as Error).name !== "AbortError") patchLast((m) => ({ ...m, content: m.content || "Lost the connection. Please try again.", error: !m.content, pending: false }));
      else patchLast((m) => ({ ...m, pending: false, content: m.content || "Stopped." }));
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }, [busy, conversationId]);

  // a question handed over by the command palette
  React.useEffect(() => {
    if (assistantOpen && assistantPrompt && !busy) { const q = assistantPrompt; clearAssistantPrompt(); void send(q); }
  }, [assistantOpen, assistantPrompt, busy, clearAssistantPrompt, send]);

  const newChat = () => { abortRef.current?.abort(); setMessages([]); setConversationId(null); setView("chat"); };
  const openHistory = async () => { setView("history"); setHistory(null); const r = await listConversations(); setHistory(r.ok ? r.data ?? [] : []); };
  const openConversation = async (id: string) => {
    const r = await loadConversation(id);
    if (!r.ok) return;
    setConversationId(id);
    setMessages((r.data ?? []).map((m) => ({ ...m, tools: [] })));
    setView("chat");
  };
  const removeConversation = async (id: string) => {
    await archiveConversation(id);
    setHistory((h) => h?.filter((c) => c.id !== id) ?? null);
    if (id === conversationId) newChat();
  };

  return (
    <D.Root open={assistantOpen} onOpenChange={setAssistantOpen}>
      <SheetContent title="Assistant" className="w-[min(100vw,520px)]" aria-describedby={undefined}>
        <div className="flex h-full flex-col">
          <div className="flex items-center gap-1 border-b border-border px-3 py-1.5">
            <Button size="sm" variant="ghost" onClick={newChat} aria-label="New conversation"><MessageSquarePlus /> New</Button>
            <Button size="sm" variant={view === "history" ? "subtle" : "ghost"} onClick={() => (view === "history" ? setView("chat") : void openHistory())} aria-label="Conversation history"><History /> History</Button>
            {provider && <Badge tone={provider === "claude" ? "info" : "neutral"} className="ml-auto" data-testid="ai-provider">{provider === "claude" ? "Claude" : "Offline sandbox"}</Badge>}
          </div>

          {view === "history" ? (
            <div className="flex-1 overflow-y-auto p-2" aria-label="Past conversations">
              {history === null ? <p className="p-4 text-sm text-muted"><Loader2 className="mr-1 inline size-4 animate-spin" /> Loading…</p>
                : history.length === 0 ? <p className="p-4 text-sm text-muted">No conversations yet.</p>
                : history.map((c) => (
                  <div key={c.id} className="group flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-surface-2">
                    <button type="button" className="flex-1 truncate text-left text-sm" onClick={() => void openConversation(c.id)}>{c.title}</button>
                    <span className="text-[11px] text-subtle">{new Date(c.updatedAt).toLocaleDateString("en-IN")}</span>
                    <button type="button" aria-label={`Delete ${c.title}`} className="rounded p-1 text-subtle opacity-0 hover:text-danger group-hover:opacity-100 focus:opacity-100" onClick={() => void removeConversation(c.id)}><Trash2 className="size-3.5" /></button>
                  </div>
                ))}
            </div>
          ) : (
            <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-3" aria-live="polite" data-testid="ai-messages">
              {messages.length === 0 && (
                <div className="space-y-3">
                  <div className="rounded-lg border border-border bg-surface-2 p-3 text-sm text-muted">
                    <div className="mb-1 flex items-center gap-2 font-medium text-foreground"><Bot className="size-4 text-info" /> Ask in English, हिन्दी or ગુજરાતી</div>
                    I read your data through the same permissions as your screens, and I can only create <b>drafts</b> for you to review. I never post, approve or send anything.
                  </div>
                  <ul className="space-y-1.5">
                    {EXAMPLES.map((e) => (
                      <li key={e}>
                        <button type="button" onClick={() => void send(e)} className="flex w-full items-start gap-2 rounded-md border border-border px-3 py-2 text-left text-sm hover:bg-surface-2">
                          <Sparkles className="mt-0.5 size-3.5 shrink-0 text-info" /> {e}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {messages.map((m) => m.role === "user" ? (
                <div key={m.id} className="ml-10 rounded-lg bg-ink px-3 py-2 text-sm text-ink-foreground whitespace-pre-wrap">{m.content}</div>
              ) : (
                <div key={m.id} className="mr-4 space-y-2" data-testid="ai-answer">
                  {m.tools.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {m.tools.map((t, i) => (
                        <span key={`${t.name}${i}`} className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]", t.status === "DENIED" ? "border-danger/40 text-danger" : t.status === "ERROR" ? "border-accent text-accent-text" : "border-border text-muted")}>
                          {t.status === "running" ? <Loader2 className="size-3 animate-spin" /> : t.status === "OK" ? <Check className="size-3" /> : t.status === "DENIED" ? <ShieldAlert className="size-3" /> : <TriangleAlert className="size-3" />}
                          <Wrench className="size-3" /> {t.label}{t.status === "DENIED" ? " · no access" : ""}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className={cn("rounded-lg border px-3 py-2", m.error ? "border-danger/40 bg-danger-soft text-danger" : "border-border bg-surface")}>
                    {m.content ? <RichText text={m.content} /> : m.pending ? <span className="text-sm text-muted"><Loader2 className="mr-1 inline size-4 animate-spin" /> Thinking…</span> : null}
                  </div>
                  {m.drafts.map((d) => (
                    <Link key={d.id} href={d.href} onClick={() => setAssistantOpen(false)} className="flex items-center gap-2 rounded-lg border border-info/40 bg-info-soft px-3 py-2 text-sm hover:opacity-90">
                      <FileText className="size-4 text-info" /> <span className="font-medium">{d.label}</span>
                      <Badge tone="info" className="ml-auto">AI draft · review</Badge>
                    </Link>
                  ))}
                  {m.links.filter((l) => !m.drafts.some((d) => d.href === l.href)).length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {m.links.filter((l) => !m.drafts.some((d) => d.href === l.href)).map((l) => (
                        <Link key={l.href} href={l.href} onClick={() => setAssistantOpen(false)} className="rounded-md border border-border px-2 py-0.5 text-xs text-info hover:bg-surface-2">{l.label} →</Link>
                      ))}
                    </div>
                  )}
                  {m.note && <p className="text-[11px] text-subtle">{m.note}</p>}
                </div>
              ))}
            </div>
          )}

          <form className="border-t border-border p-3" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
            <div className="flex items-end gap-2 rounded-lg border border-border-strong bg-surface px-2 py-1.5 focus-within:ring-2 focus-within:ring-ring">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(input); } }}
                rows={Math.min(5, Math.max(1, input.split("\n").length))}
                maxLength={4000}
                placeholder="Ask about orders, dues, machines, service…"
                aria-label="Message the assistant"
                className="max-h-32 flex-1 resize-none bg-transparent py-1 text-sm outline-none placeholder:text-subtle"
              />
              {busy
                ? <Button type="button" size="icon-sm" variant="outline" aria-label="Stop" onClick={() => abortRef.current?.abort()}><Loader2 className="animate-spin" /></Button>
                : <Button type="submit" size="icon-sm" variant="primary" aria-label="Send" disabled={!input.trim()}><ArrowUp /></Button>}
            </div>
            <p className="mt-1.5 flex items-center gap-1 text-[11px] text-subtle">Read-only answers and drafts only · every question is logged · <Kbd>Alt</Kbd>+<Kbd>A</Kbd> open/close</p>
          </form>
        </div>
      </SheetContent>
    </D.Root>
  );
}
