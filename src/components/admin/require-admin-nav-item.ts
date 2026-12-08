import "server-only";

import { redirect } from "next/navigation";

import {
  adminNavSection,
  type AdminNavSectionId,
} from "@/components/admin/admin-nav";
import { localeHref } from "@/i18n/server";
import { hasAdminRole, requireSystemUser } from "@/lib/admin/auth";

/**
 * The per-tab half of `AdminSectionLayout`'s gate, for a section whose tabs
 * are open to different roles (Support: a `CONTENT_MANAGER` may open the
 * section for its chat tabs, but not Driver messages). Called from the tab's
 * own `layout.tsx`; a staff member the tab's `adminRoles` leave out goes to
 * `/admin`, which forwards them to the first section they can open.
 *
 * Like the section gate, this only governs *viewing*. The tab's API routes
 * check the role themselves.
 */
export async function requireAdminNavItem(
  sectionId: AdminNavSectionId,
  href: string,
): Promise<void> {
  const { systemUserProfile } = await requireSystemUser();
  const item = adminNavSection(sectionId).items.find(
    (candidate) => candidate.href === href,
  );

  if (!item) {
    throw new Error(`[admin-nav] No "${sectionId}" tab registered at ${href}.`);
  }

  if (!hasAdminRole(systemUserProfile, item.adminRoles)) {
    redirect(await localeHref("/admin"));
  }
}

/**
 * Where a section's root URL should go for the signed-in staff member: the
 * first tab they can open, or `/admin` if (impossibly) none.
 */
export async function firstVisibleAdminNavItemHref(
  sectionId: AdminNavSectionId,
): Promise<string> {
  const { systemUserProfile } = await requireSystemUser();
  const item = adminNavSection(sectionId).items.find((candidate) =>
    hasAdminRole(systemUserProfile, candidate.adminRoles),
  );

  return item?.href ?? "/admin";
}
