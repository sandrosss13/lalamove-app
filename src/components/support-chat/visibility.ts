/**
 * Where the floating support-chat button appears. Pure, so
 * `tests/support-chat-visibility.spec.ts` can pin it without a browser.
 *
 * The chat is for customers, so the button is on every client-facing page —
 * the landing page (and the "coming soon" page the pre-launch gate serves in
 * its place), the city and service landing pages, booking, checkout, orders,
 * tracking, the account pages and sign-in/sign-up — and hidden on:
 *
 * - `/admin/**` — the back office is staff-only.
 * - `/dashboard/**` — the driver hub; drivers have their own support channel
 *   (`DRIVER_SUPPORT_PHONE`), and a customer assistant there would only
 *   answer the wrong questions.
 * - `/support` — the full-page chat; a second, floating copy would be noise.
 *
 * The merchant and admin *hosts* are hidden as a whole (see
 * `isSupportChatHost`): everything on them is driver- or staff-facing.
 */

import { splitLocalePrefix } from "@/i18n/routing";

/** The full-page chat, unprefixed. Also exempt from the pre-launch gate. */
export const SUPPORT_PAGE_PATH = "/support";

const HIDDEN_PREFIXES = ["/admin", "/dashboard", SUPPORT_PAGE_PATH];

/** `pathname` may carry a locale prefix (`/ka/...`) or not. */
export function isSupportChatLauncherPath(pathname: string): boolean {
  const { pathname: bare } = splitLocalePrefix(pathname);
  return !HIDDEN_PREFIXES.some(
    (prefix) => bare === prefix || bare.startsWith(`${prefix}/`),
  );
}

/**
 * Whether `hostname` is the customer site. Compared against the public host
 * env vars directly rather than through `src/lib/host.ts`, whose client-origin
 * half reads the server-only `BETTER_AUTH_URL`.
 */
export function isSupportChatHost(
  hostname: string,
  merchantHost: string | undefined = process.env.NEXT_PUBLIC_MERCHANT_HOST,
  adminHost: string | undefined = process.env.NEXT_PUBLIC_ADMIN_HOST,
): boolean {
  const host = hostname.toLowerCase();
  return [merchantHost, adminHost].every(
    (other) => !other?.trim() || other.trim().toLowerCase() !== host,
  );
}
