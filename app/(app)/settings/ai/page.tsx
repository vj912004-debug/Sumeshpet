import type { Metadata } from "next";
import { requirePagePermission } from "@/server/session";
import { prisma } from "@/server/db";
import { aiConfig } from "@/server/ai/config";
import { TOOLS } from "@/server/ai/tools";
import { AiSettingsView } from "./ai-view";

export const metadata: Metadata = { title: "AI assistant" };

export default async function Page() {
  const me = await requirePagePermission("settings.ai", "view");
  const cfg = aiConfig();
  const since = new Date(Date.now() - 30 * 86400_000);
  const [calls, convs, msgStats] = await Promise.all([
    prisma.aiToolCall.findMany({ where: { companyId: me.companyId }, orderBy: { createdAt: "desc" }, take: 500, include: { conversation: { select: { userName: true, title: true } } } }),
    prisma.aiConversation.findMany({ where: { companyId: me.companyId }, orderBy: { updatedAt: "desc" }, take: 200, include: { _count: { select: { messages: true, toolCalls: true } } } }),
    prisma.aiMessage.aggregate({ where: { conversation: { companyId: me.companyId }, createdAt: { gte: since } }, _sum: { inputTokens: true, outputTokens: true }, _count: true }),
  ]);
  return (
    <AiSettingsView
      config={{ mode: cfg.mode, model: cfg.model, effort: cfg.effort, reason: cfg.reason }}
      tools={TOOLS.map((t) => ({ name: t.name, description: t.description, gate: t.gate.map((g) => `${g.module}${g.action && g.action !== "view" ? `:${g.action}` : ""}`).join(" or "), drafts: !!t.drafts }))}
      stats={{ messages: msgStats._count, inputTokens: msgStats._sum.inputTokens ?? 0, outputTokens: msgStats._sum.outputTokens ?? 0 }}
      calls={calls.map((c) => ({
        id: c.id, at: c.createdAt.toISOString(), tool: c.tool, job: c.job ?? "", status: c.status, error: c.error ?? "", durationMs: c.durationMs ?? 0,
        who: c.conversation?.userName ?? "", conversation: c.conversation?.title ?? "", input: JSON.stringify(c.input).slice(0, 400),
      }))}
      conversations={convs.map((c) => ({ id: c.id, at: c.updatedAt.toISOString(), user: c.userName, title: c.title, language: c.language, provider: c.provider, messages: c._count.messages, toolCalls: c._count.toolCalls }))}
    />
  );
}
