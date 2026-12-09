import { NextResponse } from "next/server";

import { ContentLocale, type AdminRole, type Prisma } from "@prisma/client";

import { getRequestTranslations } from "@/i18n/request-locale";
import { authorizeAdminApi } from "@/lib/admin/api-auth";
import { writeAuditLog } from "@/lib/admin/audit";
import { revalidateHomePage } from "@/lib/admin/home-page-data";
import { prisma } from "@/lib/prisma";
import {
  SITE_PAGE_SECTION_TYPES,
  isSitePageKey,
  parseSitePageCopy,
  readSitePageCopy,
  type SitePageCopyError,
} from "@/lib/site-pages";
import {
  findSitePageCopyRow,
  readSitePageEntry,
  type AdminSitePageCopyEntry,
} from "@/lib/site-pages-data";

/** Same roles as every other content route. */
const ALLOWED_ROLES: readonly AdminRole[] = ["SUPER_ADMIN", "CONTENT_MANAGER"];

const CONTENT_LOCALES = Object.values(ContentLocale);

type RequestTranslator = Awaited<ReturnType<typeof getRequestTranslations>>;

function translateCopyError(
  error: SitePageCopyError,
  t: RequestTranslator,
): string {
  switch (error.code) {
    case "notString":
      return t("errors.adminContentSitePages.notString", {
        field: error.field,
      });
    case "tooLong":
      return t("common.shared.fieldMaxLength", {
        field: error.field,
        max: error.max,
      });
    case "listInvalid":
      return t("errors.adminContentSitePages.listInvalid", {
        field: error.field,
        max: error.max,
      });
  }
}

/** Body of a successful `PUT`: the page's copy, fresh. */
export type AdminSitePagePutResponse = { page: AdminSitePageCopyEntry };

/**
 * PUT /api/admin/content/site-pages/[page] — replace one site page's copy in
 * one locale.
 *
 * Body: `{ locale: "EN" | "KA", heading, intro, body, ctaLabel, ctaHref,
 * seoTitle, seoDescription }` (strings; empty = use the default), plus for
 * `drivers` its section titles, `earningsBody` and the `why`, `requirements`,
 * `steps` and `faq` lists (`null` = use the default list). Stored as a
 * `HomePageSection` row of the page's own type (`SITE_PAGE_SECTION_TYPES`),
 * which the home-page CMS and its loaders skip. Live at once: every site page
 * is revalidated.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ page: string }> },
): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(ALLOWED_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  const t = await getRequestTranslations();
  const { page } = await params;

  if (!isSitePageKey(page)) {
    return NextResponse.json(
      { error: t("errors.adminContentSitePages.unknownPage") },
      { status: 404 },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: t("common.shared.requestBodyMustBeValidJson") },
      { status: 400 },
    );
  }

  if (
    typeof rawBody !== "object" ||
    rawBody === null ||
    Array.isArray(rawBody)
  ) {
    return NextResponse.json(
      { error: t("common.shared.requestBodyMustBeAJson") },
      { status: 400 },
    );
  }

  const record = rawBody as Record<string, unknown>;
  const locale = record.locale;
  if (
    typeof locale !== "string" ||
    !(CONTENT_LOCALES as string[]).includes(locale)
  ) {
    return NextResponse.json(
      {
        error: t("common.shared.fieldMustBeOneOf", {
          field: "locale",
          options: CONTENT_LOCALES.join(", "),
        }),
      },
      { status: 400 },
    );
  }

  const parsed = parseSitePageCopy(page, record);
  if ("error" in parsed) {
    return NextResponse.json(
      { error: translateCopyError(parsed.error, t) },
      { status: 400 },
    );
  }

  const contentLocale = locale as ContentLocale;
  const existing = await findSitePageCopyRow(page, contentLocale);
  const content = parsed.data as unknown as Prisma.InputJsonValue;

  if (existing) {
    await prisma.homePageSection.update({
      where: { id: existing.id },
      data: { content, isActive: true },
      select: { id: true },
    });
  } else {
    await prisma.homePageSection.create({
      data: {
        type: SITE_PAGE_SECTION_TYPES[page],
        locale: contentLocale,
        sortOrder: 0,
        isActive: true,
        content,
      },
      select: { id: true },
    });
  }

  await writeAuditLog({
    actorId: authorized.context.actorId,
    action: "site_page.copy_update",
    entityType: "HomePageSection",
    entityId: existing?.id,
    metadata: {
      page,
      locale: contentLocale,
      previous: existing
        ? (readSitePageCopy(
            page,
            existing.content,
          ) as unknown as Prisma.InputJsonValue)
        : null,
      next: content,
    },
  });

  revalidateHomePage();

  const body: AdminSitePagePutResponse = {
    page: await readSitePageEntry(page),
  };
  return NextResponse.json(body, { status: 200 });
}
