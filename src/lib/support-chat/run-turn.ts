import "server-only";

import Anthropic from "@anthropic-ai/sdk";

import { loadPublishedArticles } from "@/lib/support-chat/articles";
import {
  SUPPORT_CHAT_BETAS,
  SUPPORT_CHAT_MAX_TOKENS,
  SUPPORT_CHAT_MODEL,
  supportChatClient,
} from "@/lib/support-chat/claude";
import type { ChatLocale, ChatStreamEvent } from "@/lib/support-chat/contract";
import { buildSystemPrompt } from "@/lib/support-chat/system-prompt";
import {
  activityForTool,
  runTool,
  SUPPORT_CHAT_TOOLS,
  type ToolContext,
} from "@/lib/support-chat/tools";

type BetaMessageParam = Anthropic.Beta.BetaMessageParam;
type BetaContentBlock = Anthropic.Beta.BetaContentBlock;

/** Model calls per visitor message (each tool round trip is one). */
const MAX_ITERATIONS = 6;
/** Re-issues of one call after an unparseable tool input or a dropped connection. */
const MAX_STREAM_RETRIES = 2;

const FIXED_REPLIES = {
  refusal: {
    en: "Sorry, I can't help with that here. I'm happy to help with anything about zomo — booking, prices, your orders or your account. You can also email support@zomo.ge.",
    ka: "ბოდიში, ამაში აქ ვერ დაგეხმარებით. სიამოვნებით დაგეხმარებით ზომოსთან დაკავშირებულ ნებისმიერ საკითხში — დაჯავშნა, ფასები, თქვენი შეკვეთები ან ანგარიში. ასევე შეგიძლიათ მოგვწეროთ support@zomo.ge-ზე.",
  },
  incomplete: {
    en: "Sorry, I couldn't finish that answer. Please try asking again, or email support@zomo.ge.",
    ka: "ბოდიში, პასუხის დასრულება ვერ მოხერხდა. გთხოვთ, კიდევ ერთხელ მკითხოთ, ან მოგვწეროთ support@zomo.ge-ზე.",
  },
} as const;

/** Georgian script in the visitor's text wins; Latin letters mean English. */
export function replyLocaleFor(text: string, fallback: ChatLocale): ChatLocale {
  if (/[Ⴀ-ჿᲐ-Ჿ]/.test(text)) return "ka";
  if (/[A-Za-z]/.test(text)) return "en";
  return fallback;
}

/**
 * Content to append to the history for one response. Normally the response
 * verbatim (thinking blocks included). After a server-side fallback mid-output,
 * the API requires the declined partial's thinking / tool_use (and other
 * model-internal) blocks before the LAST `fallback` block to be omitted, with
 * the `fallback` block kept where it appeared; text and everything after the
 * boundary is echoed unchanged.
 */
function echoableContent(content: BetaContentBlock[]): BetaContentBlock[] {
  let boundary = -1;
  content.forEach((block, index) => {
    if (block.type === "fallback") boundary = index;
  });
  if (boundary < 0) return content;
  return content.filter(
    (block, index) =>
      index >= boundary || block.type === "text" || block.type === "fallback",
  );
}

export type TurnResult =
  | {
      ok: true;
      /** What the visitor saw (stored as the ASSISTANT row's `content`). */
      content: string;
      /** Every message this turn appended to the history, ending with `assistant`. */
      apiMessages: BetaMessageParam[];
      inputTokens: number;
      outputTokens: number;
    }
  | { ok: false };

/**
 * One assistant turn: a manual streaming tool loop. Text deltas go to `emit`
 * as `delta` events as they arrive; a tool call shows an `activity` hint; all
 * tool results of a response go back in ONE user message. Nothing is stored
 * here — the caller persists `apiMessages` on success.
 *
 * `history` must already end with the visitor's new user message.
 */
export async function runAssistantTurn({
  history,
  ctx,
  replyLocale,
  emit,
}: {
  history: BetaMessageParam[];
  ctx: ToolContext;
  replyLocale: ChatLocale;
  emit: (event: ChatStreamEvent) => void;
}): Promise<TurnResult> {
  const client = supportChatClient();
  const system = buildSystemPrompt(await loadPublishedArticles());

  const appended: BetaMessageParam[] = [];
  let visible = "";
  let inputTokens = 0;
  let outputTokens = 0;

  const say = (text: string) => {
    if (!text) return;
    visible += text;
    emit({ type: "delta", text });
  };
  /** A fixed reply, shown and kept in history so the model knows it was said. */
  const finishWithFixedReply = (kind: keyof typeof FIXED_REPLIES) => {
    const text = FIXED_REPLIES[kind][replyLocale];
    if (visible && !/\s$/.test(visible)) say("\n\n");
    say(text);
    appended.push({ role: "assistant", content: [{ type: "text", text }] });
  };

  try {
    for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
      let message: Anthropic.Beta.BetaMessage | null = null;

      for (let attempt = 0; message === null; attempt++) {
        let emittedThisAttempt = false;
        let separatorPending = false;
        try {
          const stream = client.beta.messages.stream({
            model: SUPPORT_CHAT_MODEL,
            max_tokens: SUPPORT_CHAT_MAX_TOKENS,
            betas: SUPPORT_CHAT_BETAS,
            fallbacks: "default",
            output_config: { effort: "low" },
            // Automatic caching for the growing conversation tail; the
            // explicit breakpoint on the last system block covers tools+system.
            cache_control: { type: "ephemeral" },
            system,
            tools: SUPPORT_CHAT_TOOLS,
            tool_choice: { type: "auto" },
            messages: [...history, ...appended],
          });

          for await (const event of stream) {
            if (event.type === "content_block_start") {
              if (event.content_block.type === "text") {
                separatorPending = visible.length > 0 && !/\s$/.test(visible);
              } else if (event.content_block.type === "tool_use") {
                const activity = activityForTool(event.content_block.name);
                if (activity) emit({ type: "activity", activity });
              }
            } else if (
              event.type === "content_block_delta" &&
              event.delta.type === "text_delta" &&
              event.delta.text
            ) {
              if (separatorPending) {
                say("\n\n");
                separatorPending = false;
              }
              say(event.delta.text);
              emittedThisAttempt = true;
            }
          }
          message = await stream.finalMessage();
        } catch (error) {
          // API errors are final. Anything else is an unparseable tool input
          // or a dropped connection: re-issue, unless text already reached the
          // visitor (a retry would show it twice).
          if (
            error instanceof Anthropic.APIError ||
            emittedThisAttempt ||
            attempt >= MAX_STREAM_RETRIES
          ) {
            throw error;
          }
          console.warn("[support-chat] re-issuing a failed stream", error);
        }
      }

      const usage = message.usage;
      inputTokens +=
        usage.input_tokens +
        (usage.cache_creation_input_tokens ?? 0) +
        (usage.cache_read_input_tokens ?? 0);
      outputTokens += usage.output_tokens;

      // The whole fallback chain declined: discard this response (it may be a
      // partial, and may cut a tool_use off) and answer politely.
      if (message.stop_reason === "refusal") {
        finishWithFixedReply("refusal");
        break;
      }

      const content = echoableContent(message.content);
      const toolUses = content.filter(
        (block): block is Anthropic.Beta.BetaToolUseBlock =>
          block.type === "tool_use",
      );

      if (message.stop_reason === "pause_turn") {
        appended.push({ role: "assistant", content });
        continue;
      }

      if (toolUses.length === 0) {
        appended.push({ role: "assistant", content });
        if (!visible.trim()) finishWithFixedReply("incomplete");
        break;
      }

      // A tool input cut off at max_tokens can parse as a valid partial
      // object, and the loop cap leaves no call to answer a tool result: in
      // both cases drop this response (its tool_use could never be answered)
      // and close the turn with a fixed reply.
      if (
        message.stop_reason === "max_tokens" ||
        iteration === MAX_ITERATIONS - 1
      ) {
        finishWithFixedReply("incomplete");
        break;
      }

      appended.push({ role: "assistant", content });

      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const toolUse of toolUses) {
        const outcome = await runTool(toolUse.name, toolUse.input, ctx);
        results.push({
          type: "tool_result",
          tool_use_id: toolUse.id,
          content: outcome.content,
          ...(outcome.isError ? { is_error: true } : {}),
        });
      }
      appended.push({ role: "user", content: results });
    }
  } catch (error) {
    console.error("[support-chat] model call failed", error);
    return { ok: false };
  }

  return {
    ok: true,
    content: visible.trim(),
    apiMessages: appended,
    inputTokens,
    outputTokens,
  };
}
