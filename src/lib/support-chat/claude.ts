import "server-only";

import Anthropic from "@anthropic-ai/sdk";

/**
 * The Claude client the support chat talks to, and the request settings every
 * call shares.
 *
 * `claude-opus-5-5` by default; `SUPPORT_CHAT_MODEL` overrides it. Changing the
 * model mid-conversation is safe (the history is replayed verbatim) but cold:
 * prompt caches are per model.
 */
export const SUPPORT_CHAT_MODEL =
  process.env.SUPPORT_CHAT_MODEL?.trim() || "claude-opus-5-5";

/** Output budget per model call (thinking + visible text + tool input). */
export const SUPPORT_CHAT_MAX_TOKENS = 4000;

/**
 * Server-side refusal fallback (beta). On a policy decline the API re-runs the
 * same request on Anthropic's default fallback model inside the same call, so
 * the visitor still gets an answer. Final `stop_reason: "refusal"` means the
 * whole chain declined; `run-turn.ts` answers with a fixed polite reply then.
 */
export const SUPPORT_CHAT_BETAS: Anthropic.Beta.AnthropicBeta[] = [
  "server-side-fallback-2026-07-01",
];

/**
 * Whether the chat may call the API at all. In production only an explicit
 * `ANTHROPIC_API_KEY` counts — the route answers `unavailable` without one,
 * before anything is stored. Locally the SDK may also find credentials from
 * `ANTHROPIC_AUTH_TOKEN` or an `ant auth login` profile, so it is allowed to
 * try and fail (the failure is then reported as an `error` frame).
 */
export function isSupportChatConfigured(): boolean {
  if (process.env.NODE_ENV === "production") {
    return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  }
  return true;
}

let client: Anthropic | null = null;

/** The shared SDK client (reads `ANTHROPIC_API_KEY` from the environment). */
export function supportChatClient(): Anthropic {
  if (!client) {
    client = new Anthropic({ timeout: 55_000, maxRetries: 2 });
  }
  return client;
}
