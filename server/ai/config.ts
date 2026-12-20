/**
 * Which AI provider runs. Claude needs an API key and a model id in the
 * environment; without them (development, tests, offline installs) the
 * deterministic sandbox answers a fixed set of questions with the same tools.
 *
 *   AI_PROVIDER = claude (default) | sandbox | off
 *   ANTHROPIC_API_KEY = …          (or ANTHROPIC_AUTH_TOKEN)
 *   AI_MODEL = <Claude model id>
 *   AI_EFFORT = low | medium | high (default medium)
 */
export type AiMode = "claude" | "sandbox" | "off";

export function aiConfig(): { mode: AiMode; model: string | null; effort: "low" | "medium" | "high"; reason: string | null } {
  const p = (process.env.AI_PROVIDER ?? "").trim().toLowerCase();
  const key = !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
  const model = process.env.AI_MODEL?.trim() || null;
  const e = (process.env.AI_EFFORT ?? "").trim().toLowerCase();
  const effort = e === "low" || e === "high" ? e : "medium";
  if (p === "off") return { mode: "off", model: null, effort, reason: "AI is turned off (AI_PROVIDER=off)." };
  if (p === "sandbox") return { mode: "sandbox", model: null, effort, reason: "Sandbox selected (AI_PROVIDER=sandbox)." };
  if (key && model) return { mode: "claude", model, effort, reason: null };
  return { mode: "sandbox", model: null, effort, reason: !key ? "No ANTHROPIC_API_KEY is set, so the offline sandbox answers." : "AI_MODEL is not set, so the offline sandbox answers." };
}
