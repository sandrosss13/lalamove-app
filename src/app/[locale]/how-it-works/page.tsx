import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { LandingLink } from "@/components/landing/landing-link";
import { HowItWorksBusiness } from "@/components/site-pages/how-it-works/how-it-works-business";
import { HowItWorksPricing } from "@/components/site-pages/how-it-works/how-it-works-pricing";
import { HowItWorksSteps } from "@/components/site-pages/how-it-works/how-it-works-steps";
import { HowItWorksTracking } from "@/components/site-pages/how-it-works/how-it-works-tracking";
import { SitePageShell } from "@/components/site-pages/site-page-shell";
import {
  SITE_BUTTON_ACCENT,
  SITE_BUTTON_OUTLINE_ON_DARK,
} from "@/components/site-pages/site-page-styles";
import { resolveRouteLocale, type LocaleRouteParams } from "@/i18n/server";
import { homepageAnchorHref } from "@/lib/admin/home-page-content";
import { loadSitePageContext } from "@/lib/admin/home-page-data";
import { JsonLd } from "@/lib/seo/json-ld";
import { hasCta } from "@/lib/site-pages";
import {
  loadSitePageCopy,
  sitePageJsonLd,
  sitePageMetadata,
} from "@/lib/site-pages-data";

/** Same bounded-staleness window as `/`; admin edits revalidate at once. */
export const revalidate = 60;

export async function generateMetadata({
  params,
}: {
  params: LocaleRouteParams;
}): Promise<Metadata> {
  return sitePageMetadata("how_it_works", await resolveRouteLocale(params));
}

/**
 * `/{locale}/how-it-works` — for customers. The hero (heading, intro, call to
 * action) is this page's admin copy; the step cards are the homepage How it
 * works section's own steps (edited once, under Home page or Site pages); the
 * pricing, tracking and business sections are catalog copy
 * (`howItWorksPage.*`).
 */
export default async function HowItWorksRoute({
  params,
}: {
  params: LocaleRouteParams;
}) {
  const locale = await resolveRouteLocale(params);
  const [copy, context, t] = await Promise.all([
    loadSitePageCopy("how_it_works", locale),
    loadSitePageContext(locale),
    getTranslations({ locale, namespace: "howItWorksPage" }),
  ]);
  const jsonLd = await sitePageJsonLd("how_it_works", locale, copy.heading);

  const heroActions = (
    <>
      {hasCta(copy.ctaLabel, copy.ctaHref) ? (
        <LandingLink
          href={homepageAnchorHref(copy.ctaHref)}
          className={SITE_BUTTON_ACCENT}
        >
          {copy.ctaLabel}
        </LandingLink>
      ) : null}
      <a href="#business" className={SITE_BUTTON_OUTLINE_ON_DARK}>
        {t("hero.business")}
      </a>
    </>
  );

  return (
    <>
      <JsonLd data={jsonLd} />
      <SitePageShell
        pageKey="how_it_works"
        nav={context.nav}
        footer={context.footer}
        copy={copy}
        overlapNext
        heroActions={heroActions}
        ctaBand={{ title: t("ctaBand.title"), text: t("ctaBand.text") }}
      >
        <HowItWorksSteps
          content={context.shared.how_it_works}
          label={t("steps.label")}
        />
        <HowItWorksPricing locale={locale} />
        <HowItWorksTracking locale={locale} />
        <HowItWorksBusiness locale={locale} />
      </SitePageShell>
    </>
  );
}
