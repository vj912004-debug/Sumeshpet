import Anthropic from "@anthropic-ai/sdk";

/** One shared client; credentials come from the environment (ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN). */
let client: Anthropic | null = null;
export function claude(): Anthropic {
  if (!client) client = new Anthropic({ maxRetries: 2, timeout: 120_000 });
  return client;
}

/** Server-side refusal fallback: a declined request is retried on a suitable model inside the same call. */
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export const isApiError = (e: unknown): e is InstanceType<typeof Anthropic.APIError> => e instanceof Anthropic.APIError;

/** Plain-language reason for an API failure (never the raw error). */
export function apiErrorMessage(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "The AI service rejected the API key. Check ANTHROPIC_API_KEY.";
  if (e instanceof Anthropic.RateLimitError) return "The AI service is busy (rate limit). Try again in a minute.";
  if (e instanceof Anthropic.BadRequestError) return "The AI service could not process this request.";
  if (e instanceof Anthropic.APIConnectionError) return "Could not reach the AI service (network).";
  if (e instanceof Anthropic.APIError) return `The AI service returned an error (${e.status ?? "no status"}).`;
  return "The AI service could not be reached.";
}
