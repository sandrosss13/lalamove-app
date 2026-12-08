"use client";

import type { ReactNode } from "react";
import { useLocale } from "next-intl";

import { Link } from "@/i18n/navigation";
import { isAppLocale, withLocalePrefix } from "@/i18n/routing";
import { merchantOrigin } from "@/lib/host";

/**
 * Where a logistics company registers: the sign-up flow's "Driver or fleet"
 * role with the Business account type picked, which creates a COMPANY account
 * (`src/lib/auth-flow.ts`). Like driver sign-up (`landing-link.tsx`), it lives
 * on the merchant host when the host split is on.
 */
const COMPANY_SIGN_UP_PATH = "/sign-up?role=driver&type=business";

export function CompanySignUpLink({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const locale = useLocale();
  const origin = merchantOrigin();

  if (origin && isAppLocale(locale)) {
    // Cross-origin, so `next-intl`'s `Link` cannot add the locale prefix.
    return (
      <a
        href={`${origin}${withLocalePrefix(locale, COMPANY_SIGN_UP_PATH)}`}
        className={className}
      >
        {children}
      </a>
    );
  }

  return (
    <Link href={COMPANY_SIGN_UP_PATH} className={className}>
      {children}
    </Link>
  );
}
