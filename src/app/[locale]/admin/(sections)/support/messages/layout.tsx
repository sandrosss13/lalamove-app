import { requireAdminNavItem } from "@/components/admin/require-admin-nav-item";

// Session + Prisma access can't be statically rendered.
export const dynamic = "force-dynamic";

/** Gates this tab to its own `adminRoles` in `admin-nav.ts`. */
export default async function SupportMessagesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireAdminNavItem("support", "/admin/support/messages");

  return children;
}
