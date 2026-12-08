import "server-only";

import type Anthropic from "@anthropic-ai/sdk";
import type { Prisma, SupportChatConversation } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import type {
  ChatHistoryResponse,
  ChatLocale,
  ChatMessageView,
} from "@/lib/support-chat/contract";
import { SUPPORT_CHAT_MAX_USER_TURNS } from "@/lib/support-chat/contract";

/**
 * Storage for the support chat.
 *
 * Each visible turn is one `SupportChatMessage` row whose `apiMessages` is what
 * that turn appended to the Claude conversation, verbatim:
 *
 * - USER row: `[{ role: "user", content: [...] }]` — the visitor's message (the
 *   first one also carries the context note).
 * - ASSISTANT row: every message the tool loop appended, in order —
 *   `assistant`, `user` (tool results), `assistant`, …, always ending with an
 *   `assistant` message. Thinking blocks are kept exactly as received.
 *
 * `buildApiHistory` concatenates every row's `apiMessages` in order, so the
 * history sent to the API is append-only and earlier blocks are never edited.
 *
 * Failure rule: the USER row is written before the model is called and is
 * KEPT when the call fails, with no ASSISTANT row after it. The next request
 * appends its own user message after it; the API merges consecutive user
 * messages into one turn, so nothing breaks and the model sees both. Nothing
 * from a failed tool loop is stored, so the history never ends in an
 * unanswered `tool_use`.
 */

type Owner = { visitorId: string | null; userId: string | null };

/** Ownership rule: same visitor cookie, or the signed-in owner. */
function ownerWhere({
  visitorId,
  userId,
}: Owner): Prisma.SupportChatConversationWhereInput[] {
  const or: Prisma.SupportChatConversationWhereInput[] = [];
  if (visitorId) or.push({ visitorId });
  if (userId) or.push({ userId });
  return or;
}

/** The conversation, if the caller owns it; `null` for "missing or not yours". */
export async function findOwnedConversation(
  conversationId: string,
  owner: Owner,
): Promise<SupportChatConversation | null> {
  const or = ownerWhere(owner);
  if (or.length === 0) return null;
  return prisma.supportChatConversation.findFirst({
    where: { id: conversationId, OR: or },
  });
}

/** The caller's most recent conversation updated in the last 7 days. */
export async function findRecentConversation(
  owner: Owner,
): Promise<SupportChatConversation | null> {
  const or = ownerWhere(owner);
  if (or.length === 0) return null;
  return prisma.supportChatConversation.findFirst({
    where: {
      OR: or,
      updatedAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
    },
    orderBy: { updatedAt: "desc" },
  });
}

export async function createConversation({
  visitorId,
  userId,
  locale,
}: {
  visitorId: string;
  userId: string | null;
  locale: ChatLocale;
}): Promise<SupportChatConversation> {
  return prisma.supportChatConversation.create({
    data: { visitorId, userId, locale: locale === "ka" ? "KA" : "EN" },
  });
}

/** Ties an anonymous conversation to the account the visitor signed in to. */
export async function attachUser(
  conversationId: string,
  userId: string,
): Promise<void> {
  await prisma.supportChatConversation.updateMany({
    where: { id: conversationId, userId: null },
    data: { userId },
  });
}

export async function countUserTurns(conversationId: string): Promise<number> {
  return prisma.supportChatMessage.count({
    where: { conversationId, role: "USER" },
  });
}

/** Every turn's `apiMessages`, concatenated in order — the API history. */
export async function buildApiHistory(
  conversationId: string,
): Promise<Anthropic.Beta.BetaMessageParam[]> {
  const rows = await prisma.supportChatMessage.findMany({
    where: { conversationId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { apiMessages: true },
  });

  const history: Anthropic.Beta.BetaMessageParam[] = [];
  for (const row of rows) {
    if (Array.isArray(row.apiMessages)) {
      history.push(
        ...(row.apiMessages as unknown as Anthropic.Beta.BetaMessageParam[]),
      );
    }
  }
  return history;
}

function toJson(messages: Anthropic.Beta.BetaMessageParam[]): Prisma.InputJsonValue {
  // A JSON round trip drops `undefined` fields, which Prisma's Json input
  // rejects, and stores exactly what will be replayed.
  return JSON.parse(JSON.stringify(messages)) as Prisma.InputJsonValue;
}

/** Writes the USER row and bumps the conversation's counters. */
export async function saveUserTurn({
  conversationId,
  content,
  apiMessage,
}: {
  conversationId: string;
  content: string;
  apiMessage: Anthropic.Beta.BetaMessageParam;
}): Promise<{ id: string }> {
  const now = new Date();
  const [row] = await prisma.$transaction([
    prisma.supportChatMessage.create({
      data: {
        conversationId,
        role: "USER",
        content,
        apiMessages: toJson([apiMessage]),
        createdAt: now,
      },
      select: { id: true },
    }),
    prisma.supportChatConversation.update({
      where: { id: conversationId },
      data: { messageCount: { increment: 1 }, lastMessageAt: now },
    }),
  ]);
  return row;
}

/** Writes the ASSISTANT row (the whole tool loop) and bumps the counters. */
export async function saveAssistantTurn({
  conversationId,
  content,
  apiMessages,
  inputTokens,
  outputTokens,
}: {
  conversationId: string;
  content: string;
  apiMessages: Anthropic.Beta.BetaMessageParam[];
  inputTokens: number;
  outputTokens: number;
}): Promise<{ id: string }> {
  const now = new Date();
  const [row] = await prisma.$transaction([
    prisma.supportChatMessage.create({
      data: {
        conversationId,
        role: "ASSISTANT",
        content,
        apiMessages: toJson(apiMessages),
        inputTokens,
        outputTokens,
        createdAt: now,
      },
      select: { id: true },
    }),
    prisma.supportChatConversation.update({
      where: { id: conversationId },
      data: { messageCount: { increment: 1 }, lastMessageAt: now },
    }),
  ]);
  return row;
}

/** `flag_for_review`: puts the conversation in the admin review queue. */
export async function flagConversation(
  conversationId: string,
  note: string,
): Promise<void> {
  await prisma.supportChatConversation.update({
    where: { id: conversationId },
    data: {
      status: "NEEDS_REVIEW",
      escalationNote: note,
      escalatedAt: new Date(),
    },
  });
}

/** The widget's restore payload for one conversation. */
export async function conversationHistoryView(
  conversation: SupportChatConversation,
): Promise<NonNullable<ChatHistoryResponse["conversation"]>> {
  const rows = await prisma.supportChatMessage.findMany({
    where: { conversationId: conversation.id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, role: true, content: true, createdAt: true },
  });

  const messages: ChatMessageView[] = rows.map((row) => ({
    id: row.id,
    role: row.role === "USER" ? "user" : "assistant",
    content: row.content,
    createdAt: row.createdAt.toISOString(),
  }));
  const userTurns = rows.filter((row) => row.role === "USER").length;

  return {
    id: conversation.id,
    messages,
    canContinue: userTurns < SUPPORT_CHAT_MAX_USER_TURNS,
  };
}
