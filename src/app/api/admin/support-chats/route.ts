import { NextResponse } from "next/server";

import type { AdminRole, Prisma, SupportChatStatus } from "@prisma/client";

import { authorizeAdminApi } from "@/lib/admin/api-auth";
import {
  previewOf,
  SUPPORT_CHAT_USER_SELECT,
  toChatLocale,
  toChatUser,
} from "@/lib/admin/support-chats";
import { prisma } from "@/lib/prisma";
import type {
  AdminSupportChatListResponse,
  AdminSupportChatRow,
} from "@/lib/support-chat/contract";

/**
 * Staff who read the website support chat's transcripts: `SUPPORT`, whose job
 * the conversations are, and `CONTENT_MANAGER`, who writes the knowledge-base
 * articles that fill the gaps a transcript shows. Stated per route so each
 * endpoint's gate can be read on its own.
 */
const ALLOWED_ROLES: readonly AdminRole[] = [
  "SUPER_ADMIN",
  "SUPPORT",
  "CONTENT_MANAGER",
];

/** Rows per page. Matches the other admin listings. */
const PAGE_SIZE = 25;

const STATUSES: readonly SupportChatStatus[] = [
  "OPEN",
  "NEEDS_REVIEW",
  "REVIEWED",
];

function isSupportChatStatus(value: string | null): value is SupportChatStatus {
  return value !== null && (STATUSES as readonly string[]).includes(value);
}

/** `?page=` → a 1-based page number; anything unusable is the first page. */
function parsePage(raw: string | null): number {
  const parsed = Number.parseInt(raw ?? "", 10);

  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/**
 * GET /api/admin/support-chats?status=&page= — conversations, most recently
 * active first. `status` absent or unrecognised means every status.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(ALLOWED_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  const url = new URL(request.url);
  const page = parsePage(url.searchParams.get("page"));
  const rawStatus = url.searchParams.get("status");

  const where: Prisma.SupportChatConversationWhereInput = isSupportChatStatus(
    rawStatus,
  )
    ? { status: rawStatus }
    : {};

  const [total, needsReviewCount, conversations] = await Promise.all([
    prisma.supportChatConversation.count({ where }),
    prisma.supportChatConversation.count({
      where: { status: "NEEDS_REVIEW" },
    }),
    prisma.supportChatConversation.findMany({
      where,
      select: {
        id: true,
        status: true,
        locale: true,
        escalationNote: true,
        messageCount: true,
        lastMessageAt: true,
        user: { select: SUPPORT_CHAT_USER_SELECT },
        // The first visitor turn only — the preview, not the transcript.
        messages: {
          where: { role: "USER" },
          select: { content: true },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          take: 1,
        },
      },
      orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);

  const items: AdminSupportChatRow[] = conversations.map((conversation) => ({
    id: conversation.id,
    status: conversation.status,
    locale: toChatLocale(conversation.locale),
    firstMessagePreview: previewOf(conversation.messages[0]?.content ?? ""),
    escalationNote: conversation.escalationNote,
    messageCount: conversation.messageCount,
    lastMessageAt: conversation.lastMessageAt.toISOString(),
    user: toChatUser(conversation.user),
  }));

  const body: AdminSupportChatListResponse = {
    items,
    page,
    pageSize: PAGE_SIZE,
    total,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    needsReviewCount,
  };

  return NextResponse.json(body, { status: 200 });
}
