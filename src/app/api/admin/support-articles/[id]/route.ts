import { NextResponse } from "next/server";

import type { AdminRole } from "@prisma/client";

import { getRequestTranslations } from "@/i18n/request-locale";
import { authorizeAdminApi } from "@/lib/admin/api-auth";
import { writeAuditLog } from "@/lib/admin/audit";
import {
  parseSupportArticlePatch,
  SUPPORT_ARTICLE_INCLUDE,
  toAdminSupportArticle,
} from "@/lib/admin/support-articles";
import { prisma } from "@/lib/prisma";
import type { AdminSupportArticle } from "@/lib/support-chat/contract";

/** See `../route.ts` for why these three. */
const ALLOWED_ROLES: readonly AdminRole[] = [
  "SUPER_ADMIN",
  "SUPPORT",
  "CONTENT_MANAGER",
];

async function notFound(): Promise<NextResponse> {
  const t = await getRequestTranslations();

  return NextResponse.json(
    { error: t("admin.adminSupportArticles.articleNotFound") },
    { status: 404 },
  );
}

/** PATCH /api/admin/support-articles/[id] — change any of an article's fields. */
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

  const parsed = parseSupportArticlePatch(rawBody, t);
  if ("error" in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const { actorId } = authorized.context;

  const article = await prisma.$transaction(async (tx) => {
    const existing = await tx.supportArticle.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) {
      return null;
    }

    const updated = await tx.supportArticle.update({
      where: { id },
      data: { ...parsed.data, updatedById: actorId },
      include: SUPPORT_ARTICLE_INCLUDE,
    });

    await writeAuditLog(
      {
        actorId,
        action: "support_article.update",
        entityType: "SupportArticle",
        entityId: id,
        // Which fields changed, not their text: bodies run to thousands of
        // characters and the article itself is the record of what it says.
        metadata: {
          fields: Object.keys(parsed.data),
          published: updated.published,
        },
      },
      tx,
    );

    return updated;
  });

  if (!article) {
    return notFound();
  }

  const body: AdminSupportArticle = toAdminSupportArticle(article);

  return NextResponse.json(body, { status: 200 });
}

/** DELETE /api/admin/support-articles/[id] — remove an article for good. */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse | Response> {
  const authorized = await authorizeAdminApi(ALLOWED_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  const { id } = await params;
  const { actorId } = authorized.context;

  const deleted = await prisma.$transaction(async (tx) => {
    const existing = await tx.supportArticle.findUnique({
      where: { id },
      select: { category: true, titleEn: true, published: true },
    });
    if (!existing) {
      return false;
    }

    await tx.supportArticle.delete({ where: { id } });

    await writeAuditLog(
      {
        actorId,
        action: "support_article.delete",
        entityType: "SupportArticle",
        entityId: id,
        metadata: existing,
      },
      tx,
    );

    return true;
  });

  if (!deleted) {
    return notFound();
  }

  return new Response(null, { status: 204 });
}
