import { NextResponse } from "next/server";

import type { AdminRole } from "@prisma/client";

import { authorizeAdminApi } from "@/lib/admin/api-auth";
import { SITE_PAGE_KEYS, type SitePageKey } from "@/lib/site-pages";
import {
  readSitePageEntry,
  type AdminSitePageCopyEntry,
  type AdminSitePagesResponse,
} from "@/lib/site-pages-data";

/** Same roles as every other content route. */
const ALLOWED_ROLES: readonly AdminRole[] = ["SUPER_ADMIN", "CONTENT_MANAGER"];

export type {
  AdminSitePageCopyEntry,
  AdminSitePagesResponse,
} from "@/lib/site-pages-data";

/**
 * GET /api/admin/content/site-pages — the copy of every site page
 * (`/how-it-works`, `/drivers`, `/vehicles`, `/coverage`, `/faq`) in every
 * locale, stored values beside their defaults. The content these pages share
 * with the homepage is edited through the home-page section endpoints.
 */
export async function GET(): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(ALLOWED_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  const entries = await Promise.all(SITE_PAGE_KEYS.map(readSitePageEntry));
  const body: AdminSitePagesResponse = {
    pages: Object.fromEntries(
      SITE_PAGE_KEYS.map((key, index) => [key, entries[index]]),
    ) as Record<SitePageKey, AdminSitePageCopyEntry>,
  };

  return NextResponse.json(body, { status: 200 });
}
