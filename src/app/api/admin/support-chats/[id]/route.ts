import { NextResponse } from "next/server";

import type { AdminRole } from "@prisma/client";
import { z } from "zod";

import { getRequestTranslations } from "@/i18n/request-locale";
import { authorizeAdminApi } from "@/lib/admin/api-auth";
import { writeAuditLog } from "@/lib/admin/audit";
import { loadSupportChatDetail } from "@/lib/admin/support-chats";
import { prisma } from "@/lib/prisma";
import type { AdminSupportChatDetail } from "@/lib/support-chat/contract";

/** See `../route.ts` for why these three. */
const ALLOWED_ROLES: readonly AdminRole[] = [
  "SUPER_ADMIN",
  "SUPPORT",
  "CONTENT_MANAGER",
];

/** Staff can only file a conversation away or put it back in the backlog. */
const patchSchema = z.object({
  status: z.enum(["REVIEWED", "NEEDS_REVIEW"]),
});

async function notFound(): Promise<NextResponse> {
  const t = await getRequestTranslations();

  return NextResponse.json(
    { error: t("admin.adminSupportChats.chatNotFound") },
    { status: 404 },
  );
}

/** GET /api/admin/support-chats/[id] — one conversation and its transcript. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(ALLOWED_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  const { id } = await params;
  const detail = await loadSupportChatDetail(id);

  if (!detail) {
    return notFound();
  }

  const body: AdminSupportChatDetail = detail;

  return NextResponse.json(body, { status: 200 });
}

/**
 * PATCH /api/admin/support-chats/[id] — `REVIEWED` records who looked at the
 * conversation and when; `NEEDS_REVIEW` reopens it and clears both. The change
 * and its audit row are one transaction.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(ALLOWED_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  const t = await getRequestTranslations();
  const { id } = await params;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: t("common.shared.requestBodyMustBeValidJson") },
      { status: 400 },
    );
  }

  const parsed = patchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: t("common.shared.fieldMustBeOneOf", {
          field: "status",
          options: "REVIEWED, NEEDS_REVIEW",
        }),
      },
      { status: 400 },
    );
  }

  const { status } = parsed.data;
  const { actorId } = authorized.context;

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.supportChatConversation.findUnique({
      where: { id },
      select: { status: true },
    });
    if (!existing) {
      return false;
    }

    await tx.supportChatConversation.update({
      where: { id },
      data:
        status === "REVIEWED"
          ? { status, reviewedAt: new Date(), reviewedById: actorId }
          : { status, reviewedAt: null, reviewedById: null },
    });

    await writeAuditLog(
      {
        actorId,
        action:
          status === "REVIEWED" ? "support_chat.review" : "support_chat.reopen",
        entityType: "SupportChatConversation",
        entityId: id,
        metadata: { from: existing.status, to: status },
      },
      tx,
    );

    return true;
  });

  if (!updated) {
    return notFound();
  }

  const detail = await loadSupportChatDetail(id);
  if (!detail) {
    return notFound();
  }

  const body: AdminSupportChatDetail = detail;

  return NextResponse.json(body, { status: 200 });
}
