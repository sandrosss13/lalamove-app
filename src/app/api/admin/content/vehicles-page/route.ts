import { NextResponse } from "next/server";

import { ContentLocale, type AdminRole, type Prisma } from "@prisma/client";

import { getRequestTranslations } from "@/i18n/request-locale";
import { authorizeAdminApi } from "@/lib/admin/api-auth";
import { writeAuditLog } from "@/lib/admin/audit";
import { revalidateHomePage } from "@/lib/admin/home-page-data";
import { prisma } from "@/lib/prisma";
import {
  VEHICLES_PAGE_SECTION_TYPE,
  parseVehiclesPageCopy,
  readVehiclesPageCopy,
  type VehiclesPageCopy,
} from "@/lib/vehicles-page";

/** Same roles as the rest of Admin → Content → Vehicles. */
const ALLOWED_ROLES: readonly AdminRole[] = ["SUPER_ADMIN", "CONTENT_MANAGER"];

const CONTENT_LOCALES = Object.values(ContentLocale);

/** Body of `GET` and of a successful `PUT`: the stored copy per locale. */
export type AdminVehiclesPageCopyResponse = {
  copy: Record<ContentLocale, VehiclesPageCopy>;
};

/** The newest active copy row of a locale, if any. */
function findCopyRow(locale: ContentLocale) {
  return prisma.homePageSection.findFirst({
    where: { type: VEHICLES_PAGE_SECTION_TYPE, locale },
    orderBy: { updatedAt: "desc" },
    select: { id: true, content: true },
  });
}

async function readAllCopy(): Promise<AdminVehiclesPageCopyResponse> {
  const rows = await Promise.all(CONTENT_LOCALES.map(findCopyRow));
  const copy = Object.fromEntries(
    CONTENT_LOCALES.map((locale, index) => [
      locale,
      readVehiclesPageCopy(rows[index]?.content),
    ]),
  ) as Record<ContentLocale, VehiclesPageCopy>;
  return { copy };
}

/**
 * GET /api/admin/content/vehicles-page — the `/vehicles` page's authored copy
 * (heading, intro, SEO title and description) in every locale. An empty field
 * means the page uses its catalog default.
 */
export async function GET(): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(ALLOWED_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  return NextResponse.json(await readAllCopy(), { status: 200 });
}

/**
 * PUT /api/admin/content/vehicles-page — replace one locale's copy.
 *
 * Body: `{ locale: "EN" | "KA", heading, intro, seoTitle, seoDescription }`,
 * each a string (empty = use the default). Stored as a `HomePageSection` row
 * of type `vehicles_page` — the home-page content table, reused rather than a
 * new one, but excluded from the home-page CMS and its loaders. Goes live
 * immediately (the page is revalidated).
 */
export async function PUT(request: Request): Promise<NextResponse> {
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

  const parsed = parseVehiclesPageCopy(record);
  if ("error" in parsed) {
    return NextResponse.json(
      {
        error: t("common.shared.fieldMaxLength", {
          field: parsed.error.field,
          max: parsed.error.max,
        }),
      },
      { status: 400 },
    );
  }

  const contentLocale = locale as ContentLocale;
  const existing = await findCopyRow(contentLocale);
  const content = parsed.data as Prisma.InputJsonValue;

  if (existing) {
    await prisma.homePageSection.update({
      where: { id: existing.id },
      data: { content, isActive: true },
      select: { id: true },
    });
  } else {
    await prisma.homePageSection.create({
      data: {
        type: VEHICLES_PAGE_SECTION_TYPE,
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
    action: "vehicles_page.copy_update",
    entityType: "HomePageSection",
    entityId: existing?.id,
    metadata: {
      locale: contentLocale,
      previous: existing
        ? (readVehiclesPageCopy(existing.content) as Prisma.InputJsonValue)
        : null,
      next: content,
    },
  });

  revalidateHomePage();

  return NextResponse.json(await readAllCopy(), { status: 200 });
}
