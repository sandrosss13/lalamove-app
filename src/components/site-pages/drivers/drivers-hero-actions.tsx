import { getTranslations } from "next-intl/server";

import { LandingLink } from "@/components/landing/landing-link";
import { CompanySignUpLink } from "@/components/site-pages/drivers/company-sign-up-link";
import { DriverAppStoreBadges } from "@/components/site-pages/drivers/driver-app-stores";
import {
  SITE_BUTTON_ACCENT,
  SITE_BUTTON_OUTLINE_ON_DARK,
} from "@/components/site-pages/site-page-styles";
import { homepageAnchorHref } from "@/lib/admin/home-page-content";
import { hasCta, type ResolvedSitePageCopy } from "@/lib/site-pages";

/**
 * Under the `/drivers` hero intro: the page copy's call to action (driver
 * sign-up by default, `@driver-sign-up`), the logistics-company sign-up, and
 * the Driver app's store badges.
 */
export async function DriversHeroActions({
  copy,
}: {
  copy: ResolvedSitePageCopy;
}) {
  const t = await getTranslations("driversPage.hero");

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-center gap-3">
        {hasCta(copy.ctaLabel, copy.ctaHref) ? (
          <LandingLink
            href={homepageAnchorHref(copy.ctaHref)}
            className={SITE_BUTTON_ACCENT}
          >
            {copy.ctaLabel}
          </LandingLink>
        ) : null}
        <CompanySignUpLink className={SITE_BUTTON_OUTLINE_ON_DARK}>
          {t("companyCta")}
        </CompanySignUpLink>
      </div>
      <DriverAppStoreBadges />
    </div>
  );
}
