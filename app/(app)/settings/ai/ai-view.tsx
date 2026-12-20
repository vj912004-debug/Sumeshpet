"use client";
import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Bot, MessagesSquare } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { PageHeader } from "@/components/shell/split-view";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { StatTile } from "@/components/ui/stat-tile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { formatDateTime } from "@/lib/format";
import { LANG_LABEL } from "@/lib/ai";

type Call = { id: string; at: string; tool: string; job: string; status: string; error: string; durationMs: number; who: string; conversation: string; input: string };
type Conv = { id: string; at: string; user: string; title: string; language: string; provider: string; messages: number; toolCalls: number };
type Props = {
  config: { mode: "claude" | "sandbox" | "off"; model: string | null; effort: string; reason: string | null };
  tools: { name: string; description: string; gate: string; drafts: boolean }[];
  stats: { messages: number; inputTokens: number; outputTokens: number };
  calls: Call[]; conversations: Conv[];
};

const STATUS_TONE: Record<string, "success" | "attention" | "danger"> = { OK: "success", DENIED: "attention", ERROR: "danger" };
const MODE_LABEL = { claude: "Claude", sandbox: "Offline sandbox", off: "Turned off" } as const;

export function AiSettingsView({ config, tools, stats, calls, conversations }: Props) {
  const callCols = React.useMemo<ColumnDef<Call, unknown>[]>(() => [
    { accessorKey: "at", header: "When", size: 150, cell: ({ getValue }) => <span className="font-mono text-xs">{formatDateTime(String(getValue()))}</span> },
    { accessorKey: "who", header: "User", size: 140, cell: ({ row }) => row.original.who || <span className="text-subtle">{row.original.job ? "background job" : "—"}</span> },
    { accessorKey: "tool", header: "Tool / job", size: 170, cell: ({ row }) => <span className="font-mono text-xs">{row.original.job && row.original.job !== row.original.tool ? `${row.original.job} · ` : ""}{row.original.tool}</span> },
    { accessorKey: "status", header: "Result", size: 90, cell: ({ getValue }) => <Badge tone={STATUS_TONE[String(getValue())] ?? "neutral"}>{String(getValue())}</Badge> },
    { accessorKey: "input", header: "Input", cell: ({ row }) => <span className="truncate font-mono text-xs text-muted" title={row.original.error || row.original.input}>{row.original.error ? `${row.original.error} · ` : ""}{row.original.input}</span> },
    { accessorKey: "durationMs", header: "ms", size: 70, meta: { align: "right" }, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
  ], []);
  const convCols = React.useMemo<ColumnDef<Conv, unknown>[]>(() => [
    { accessorKey: "at", header: "Last message", size: 150, cell: ({ getValue }) => <span className="font-mono text-xs">{formatDateTime(String(getValue()))}</span> },
    { accessorKey: "user", header: "User", size: 150 },
    { accessorKey: "title", header: "Conversation" },
    { accessorKey: "language", header: "Language", size: 90, cell: ({ getValue }) => LANG_LABEL[String(getValue()) as keyof typeof LANG_LABEL] ?? String(getValue()) },
    { accessorKey: "provider", header: "Answered by", size: 120, cell: ({ getValue }) => MODE_LABEL[String(getValue()) as keyof typeof MODE_LABEL] ?? String(getValue()) },
    { accessorKey: "messages", header: "Messages", size: 90, meta: { align: "right" } },
    { accessorKey: "toolCalls", header: "Tool calls", size: 90, meta: { align: "right" } },
  ], []);

  return (
    <>
      <PageHeader title="AI assistant" description="How the assistant is set up, what it can look up, and a log of every question, tool call and AI job. The assistant only reads data or saves drafts; it never posts, sends or deletes anything." />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Provider" value={MODE_LABEL[config.mode]} tone={config.mode === "claude" ? "success" : "attention"} />
        <StatTile label="Messages (30 days)" value={String(stats.messages)} />
        <StatTile label="Input tokens (30 days)" value={stats.inputTokens.toLocaleString("en-IN")} />
        <StatTile label="Output tokens (30 days)" value={stats.outputTokens.toLocaleString("en-IN")} />
      </div>
      <section className="mt-4 rounded-lg border border-border bg-surface p-4 text-sm" data-testid="ai-config">
        <h2 className="mb-2 font-semibold">Set-up</h2>
        {config.mode === "claude" ? (
          <p>Answers come from Claude (<span className="font-mono">{config.model}</span>, effort {config.effort}). If Claude declines or is unreachable, server-side fallback and then the offline sandbox take over.</p>
        ) : (
          <p><span className="font-medium">{MODE_LABEL[config.mode]}</span>{config.mode === "sandbox" ? ": common questions are answered with fixed rules, on this server, with no network call." : "."} <span className="text-muted">{config.reason}</span></p>
        )}
        <p className="mt-2 text-xs text-muted">Server environment variables: <span className="font-mono">AI_PROVIDER</span> (claude · sandbox · off), <span className="font-mono">ANTHROPIC_API_KEY</span>, <span className="font-mono">AI_MODEL</span>, <span className="font-mono">AI_EFFORT</span> (low · medium · high). Keys are never shown here.</p>
      </section>
      <Tabs defaultValue="calls" className="mt-4">
        <TabsList>
          <TabsTrigger value="calls">Tool calls &amp; jobs</TabsTrigger>
          <TabsTrigger value="conversations">Conversations</TabsTrigger>
          <TabsTrigger value="tools">Tools</TabsTrigger>
        </TabsList>
        <TabsContent value="calls" className="mt-3">
          <DataTable data={calls} columns={callCols} getRowId={(c) => c.id} searchPlaceholder="Filter by user, tool, result…" exportFileName="ai-tool-calls" emptyState={<EmptyState icon={Bot} title="No AI activity yet" description="Questions to the assistant, bill scans and briefings are logged here." />} />
        </TabsContent>
        <TabsContent value="conversations" className="mt-3">
          <DataTable data={conversations} columns={convCols} getRowId={(c) => c.id} searchPlaceholder="Filter by user or title…" exportFileName="ai-conversations" emptyState={<EmptyState icon={MessagesSquare} title="No conversations yet" description="Open the assistant with Alt+A from any screen." />} />
        </TabsContent>
        <TabsContent value="tools" className="mt-3">
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface text-sm">
            {tools.map((t) => (
              <li key={t.name} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2">
                <span className="w-48 font-mono text-xs">{t.name}</span>
                <span className="min-w-0 flex-1 text-muted">{t.description}</span>
                <span className="text-xs text-subtle">needs {t.gate}</span>
                {t.drafts ? <Badge tone="attention">creates a draft</Badge> : <Badge>read-only</Badge>}
              </li>
            ))}
          </ul>
        </TabsContent>
      </Tabs>
    </>
  );
}
