import { redirect } from "next/navigation";

import { firstVisibleAdminNavItemHref } from "@/components/admin/require-admin-nav-item";
import { localeHref } from "@/i18n/server";

// Session + Prisma access can't be statically rendered.
export const dynamic = "force-dynamic";

/**
 * `/admin/support` has no content of its own: the Support tabs are open to
 * different roles, so it forwards to the first one this staff member can see.
 */
export default async function AdminSupportIndexPage() {
  redirect(await localeHref(await firstVisibleAdminNavItemHref("support")));
}
