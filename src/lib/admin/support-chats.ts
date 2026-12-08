// Reads the support-chat transcripts for the admin routes. Prisma-backed, so
// server-only like the rest of `@/lib/admin`.
import "server-only";

import type { ContentLocale, Prisma } from "@prisma/client";

import { displayEmail } from "@/lib/phone-placeholder-email";
import { prisma } from "@/lib/prisma";
import type {
  AdminSupportChatDetail,
  AdminSupportChatRow,
  ChatLocale,
} from "@/lib/support-chat/contract";

/** How much of the first visitor message a table row carries. */
export const FIRST_MESSAGE_PREVIEW_LENGTH = 140;

/** The owner's fields every admin view reads. */
export const SUPPORT_CHAT_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  phoneNumber: true,
  clientProfile: { select: { phone: true } },
  driverProfile: { select: { phone: true } },
} satisfies Prisma.UserSelect;

type SupportChatUser = Prisma.UserGetPayload<{
  select: typeof SUPPORT_CHAT_USER_SELECT;
}>;

export function toChatLocale(locale: ContentLocale): ChatLocale {
  return locale === "KA" ? "ka" : "en";
}

/**
 * The signed-in owner as staff see them. The phone is the client profile's
 * contact number first (what a customer gave when booking), then the account's
 * verified sign-in number, then a driver's own; the email is hidden when it is
 * only a phone account's placeholder.
 */
export function toChatUser(
  user: SupportChatUser | null,
): AdminSupportChatRow["user"] {
  if (!user) {
    return null;
  }

  return {
    id: user.id,
    name: user.name,
    email: displayEmail(user.email),
    phone:
      user.clientProfile?.phone ??
      user.phoneNumber ??
      user.driverProfile?.phone ??
      null,
  };
}

export function previewOf(content: string): string {
  return content.length > FIRST_MESSAGE_PREVIEW_LENGTH
    ? `${content.slice(0, FIRST_MESSAGE_PREVIEW_LENGTH)}…`
    : content;
}

/**
 * One conversation with its whole transcript, oldest turn first, or null when
 * there is no such conversation. Only each turn's visible `content` is read —
 * never `apiMessages`, which holds the model's raw tool traffic.
 */
export async function loadSupportChatDetail(
  id: string,
): Promise<AdminSupportChatDetail | null> {
  const conversation = await prisma.supportChatConversation.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      locale: true,
      escalationNote: true,
      messageCount: true,
      lastMessageAt: true,
      createdAt: true,
      reviewedAt: true,
      reviewedBy: { select: { name: true } },
      user: { select: SUPPORT_CHAT_USER_SELECT },
      messages: {
        select: { id: true, role: true, content: true, createdAt: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
  });

  if (!conversation) {
    return null;
  }

  return {
    id: conversation.id,
    status: conversation.status,
    locale: toChatLocale(conversation.locale),
    escalationNote: conversation.escalationNote,
    messageCount: conversation.messageCount,
    lastMessageAt: conversation.lastMessageAt.toISOString(),
    user: toChatUser(conversation.user),
    createdAt: conversation.createdAt.toISOString(),
    reviewedAt: conversation.reviewedAt?.toISOString() ?? null,
    reviewedByName: conversation.reviewedBy?.name ?? null,
    messages: conversation.messages.map((message) => ({
      id: message.id,
      role: message.role === "USER" ? "user" : "assistant",
      content: message.content,
      createdAt: message.createdAt.toISOString(),
    })),
  };
}
