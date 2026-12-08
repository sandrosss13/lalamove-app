import { randomBytes } from "node:crypto";

import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { checkRateLimit, rateLimitCallerKey } from "@/lib/rate-limit";
import { isSupportChatConfigured } from "@/lib/support-chat/claude";
import {
  SUPPORT_CHAT_MAX_MESSAGE_LENGTH,
  SUPPORT_CHAT_MAX_USER_TURNS,
  SUPPORT_CHAT_VISITOR_COOKIE,
  type ChatErrorBody,
  type ChatErrorCode,
  type ChatHistoryResponse,
  type ChatStreamEvent,
} from "@/lib/support-chat/contract";
import {
  attachUser,
  buildApiHistory,
  conversationHistoryView,
  countUserTurns,
  createConversation,
  findOwnedConversation,
  findRecentConversation,
  saveAssistantTurn,
  saveUserTurn,
} from "@/lib/support-chat/persistence";
import { replyLocaleFor, runAssistantTurn } from "@/lib/support-chat/run-turn";
import { conversationContextBlock } from "@/lib/support-chat/system-prompt";

/**
 * The public support chat — see `src/lib/support-chat/contract.ts` for the
 * wire contract. Reachable on every host: the middleware passes `/api/**`
 * through before the host split and the under-construction gate.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** ~20 messages per 10 minutes per IP, 100 per day per visitor. */
const IP_LIMIT = { limit: 20, windowMs: 10 * 60_000 };
const VISITOR_LIMIT = { limit: 100, windowMs: 24 * 60 * 60_000 };

const VISITOR_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

const SendSchema = z.object({
  conversationId: z.string().trim().min(1).max(64).nullish(),
  message: z.string(),
  locale: z.enum(["ka", "en"]),
});

const HistoryQuerySchema = z.object({
  conversationId: z.string().trim().min(1).max(64).optional(),
});

function errorResponse(code: ChatErrorCode, status: number): NextResponse {
  const body: ChatErrorBody = { error: code };
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function readVisitorId(request: Request): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SUPPORT_CHAT_VISITOR_COOKIE) {
      const value = decodeURIComponent(rest.join("="));
      return VISITOR_ID_PATTERN.test(value) ? value : null;
    }
  }
  return null;
}

function setVisitorCookie(response: NextResponse, visitorId: string): void {
  response.cookies.set(SUPPORT_CHAT_VISITOR_COOKIE, visitorId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COOKIE_MAX_AGE_SECONDS,
  });
}

async function sessionUser(
  request: Request,
): Promise<{ id: string; role: string | null } | null> {
  try {
    const session = await auth.api.getSession({ headers: request.headers });
    return session
      ? { id: session.user.id, role: session.user.role ?? null }
      : null;
  } catch (error) {
    console.error("[support-chat] session lookup failed", error);
    return null;
  }
}

export async function GET(request: Request): Promise<NextResponse> {
  const query = HistoryQuerySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!query.success) return errorResponse("invalid_request", 400);

  const visitorId = readVisitorId(request);
  const user = await sessionUser(request);
  const owner = { visitorId, userId: user?.id ?? null };

  const { conversationId } = query.data;
  const conversation = conversationId
    ? await findOwnedConversation(conversationId, owner)
    : await findRecentConversation(owner);

  if (conversationId && !conversation) {
    return errorResponse("not_found", 404);
  }

  const body: ChatHistoryResponse = {
    conversation: conversation
      ? await conversationHistoryView(conversation)
      : null,
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return errorResponse("invalid_request", 400);
  }

  const parsed = SendSchema.safeParse(raw);
  if (!parsed.success) return errorResponse("invalid_request", 400);

  const message = parsed.data.message.trim();
  const { locale } = parsed.data;
  const requestedConversationId = parsed.data.conversationId ?? null;

  if (message.length === 0) return errorResponse("invalid_request", 400);
  if (message.length > SUPPORT_CHAT_MAX_MESSAGE_LENGTH) {
    return errorResponse("too_long", 400);
  }

  const existingVisitorId = readVisitorId(request);
  const visitorId = existingVisitorId ?? randomBytes(18).toString("base64url");

  if (
    !checkRateLimit(`support-chat:ip:${rateLimitCallerKey(request)}`, IP_LIMIT) ||
    !checkRateLimit(`support-chat:visitor:${visitorId}`, VISITOR_LIMIT)
  ) {
    const response = errorResponse("rate_limited", 429);
    response.headers.set("Retry-After", "600");
    return response;
  }

  const user = await sessionUser(request);

  let conversation = requestedConversationId
    ? await findOwnedConversation(requestedConversationId, {
        visitorId: existingVisitorId,
        userId: user?.id ?? null,
      })
    : null;

  if (requestedConversationId && !conversation) {
    return errorResponse("not_found", 404);
  }

  if (
    conversation &&
    (await countUserTurns(conversation.id)) >= SUPPORT_CHAT_MAX_USER_TURNS
  ) {
    return errorResponse("conversation_full", 400);
  }

  if (!isSupportChatConfigured()) {
    console.error(
      "[support-chat] ANTHROPIC_API_KEY is not set; answering unavailable",
    );
    return errorResponse("unavailable", 503);
  }

  const isFirstTurn = !conversation;
  if (!conversation) {
    conversation = await createConversation({
      visitorId,
      userId: user?.id ?? null,
      locale,
    });
  } else if (user && !conversation.userId) {
    await attachUser(conversation.id, user.id);
  }
  const conversationId = conversation.id;
  const conversationLocale = conversation.locale === "KA" ? "ka" : "en";

  // The context note goes into the first user message only, so it is part of
  // the append-only history rather than a volatile system prompt.
  const userApiMessage = {
    role: "user" as const,
    content: [
      ...(isFirstTurn
        ? [
            conversationContextBlock({
              now: new Date(),
              locale,
              signedIn: Boolean(user),
            }),
          ]
        : []),
      { type: "text" as const, text: message },
    ],
  };

  const userRow = await saveUserTurn({
    conversationId,
    content: message,
    apiMessage: userApiMessage,
  });
  // Read after the write: the new message is the history's last entry.
  const history = await buildApiHistory(conversationId);

  const encoder = new TextEncoder();
  let clientGone = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: ChatStreamEvent) => {
        if (clientGone) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          clientGone = true;
        }
      };

      emit({ type: "meta", conversationId, userMessageId: userRow.id });

      // Runs to completion even if the visitor closes the widget, so the
      // answer is stored and shows up on the next restore.
      const ctx = {
        conversationId,
        user,
        locale,
        state: { flagged: false, estimates: 0 },
      };
      try {
        const result = await runAssistantTurn({
          history,
          ctx,
          replyLocale: replyLocaleFor(message, conversationLocale),
          emit,
        });

        if (result.ok) {
          const assistantRow = await saveAssistantTurn({
            conversationId,
            content: result.content,
            apiMessages: result.apiMessages,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
          });
          emit({
            type: "done",
            assistantMessageId: assistantRow.id,
            needsReview: ctx.state.flagged,
          });
        } else {
          // The USER row stays without a reply; see persistence.ts.
          emit({ type: "error", code: "unavailable" });
        }
      } catch (error) {
        console.error("[support-chat] turn failed", error);
        emit({ type: "error", code: "unavailable" });
      } finally {
        if (!clientGone) {
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      }
    },
    cancel() {
      clientGone = true;
    },
  });

  const response = new NextResponse(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
  if (!existingVisitorId) setVisitorCookie(response, visitorId);
  return response;
}
