import { NextResponse } from "next/server";

import type { AdminRole } from "@prisma/client";

import { getRequestTranslations } from "@/i18n/request-locale";
import { authorizeAdminApi } from "@/lib/admin/api-auth";
import { writeAuditLog } from "@/lib/admin/audit";
import {
  parseSupportArticleCreate,
  SUPPORT_ARTICLE_INCLUDE,
  toAdminSupportArticle,
} from "@/lib/admin/support-articles";
import { prisma } from "@/lib/prisma";
import type { AdminSupportArticle } from "@/lib/support-chat/contract";

/**
 * Staff who may read and edit the support-chat knowledge base: `SUPPORT`, who
 * read the chats the assistant could not answer and know what is missing, and
 * `CONTENT_MANAGER`, who owns the rest of the site's copy. Stated per route so
 * each endpoint's gate can be read on its own.
 */
const ALLOWED_ROLES: readonly AdminRole[] = [
  "SUPER_ADMIN",
  "SUPPORT",
  "CONTENT_MANAGER",
];

/**
 * GET /api/admin/support-articles — every article, published or not, grouped
 * by category and then in running order. Unpaginated: a knowledge base is a
 * few dozen hand-written rows, and the assistant reads all of them anyway.
 */
export async function GET(): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(ALLOWED_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  const articles = await prisma.supportArticle.findMany({
    include: SUPPORT_ARTICLE_INCLUDE,
    orderBy: [{ category: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
  });

  const body: AdminSupportArticle[] = articles.map(toAdminSupportArticle);

  return NextResponse.json(body, { status: 200 });
}

/** POST /api/admin/support-articles — create one article. */
export async function POST(request: Request): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(ALLOWED_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  const t = await getRequestTranslations();

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: t("common.shared.requestBodyMustBeValidJson") },
      { status: 400 },
    );
  }

  const parsed = parseSupportArticleCreate(rawBody, t);
  if ("error" in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const { actorId } = authorized.context;

  // The article and its audit row commit together; see `writeAuditLog`.
  const article = await prisma.$transaction(async (tx) => {
    const created = await tx.supportArticle.create({
      data: { ...parsed.data, updatedById: actorId },
      include: SUPPORT_ARTICLE_INCLUDE,
    });

    await writeAuditLog(
      {
        actorId,
        action: "support_article.create",
        entityType: "SupportArticle",
        entityId: created.id,
        metadata: {
          category: created.category,
          titleEn: created.titleEn,
          published: created.published,
        },
      },
      tx,
    );

    return created;
  });

  const body: AdminSupportArticle = toAdminSupportArticle(article);

  return NextResponse.json(body, { status: 201 });
}
