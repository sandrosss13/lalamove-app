import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import {
  HOME_CONTAINER,
  HOME_SECTION_INTRO,
} from "@/components/landing/landing-home-styles";
import { LandingLink } from "@/components/landing/landing-link";
import { LandingTopCities } from "@/components/landing/landing-top-cities";
import { SitePageShell } from "@/components/site-pages/site-page-shell";
import { LOCALES } from "@/i18n/routing";
import { resolveRouteLocale, type LocaleRouteParams } from "@/i18n/server";
import { homepageAnchorHref } from "@/lib/admin/home-page-content";
import { loadSitePageContext } from "@/lib/admin/home-page-data";
import { CITY_LANDING_SLUGS, cityLandingPath } from "@/lib/seo/cities";
import { JsonLd } from "@/lib/seo/json-ld";
import {
  loadSitePageCopy,
  sitePageJsonLd,
  sitePageMetadata,
} from "@/lib/site-pages-data";
import { cn } from "@/lib/utils";

/** Same bounded-staleness window as `/`; admin edits revalidate at once. */
export const revalidate = 60;

export async function generateMetadata({
  params,
}: {
  params: LocaleRouteParams;
}): Promise<Metadata> {
  return sitePageMetadata("coverage", await resolveRouteLocale(params));
}

/**
 * `/{locale}/coverage` — the full version of the homepage's coverage section:
 * its cities (the homepage section's own content), each linked to its city
 * landing page under `/gadazidva` where one exists, then a list of every city
 * page.
 *
 * A city card with no authored link is matched to a city page by name, in
 * either language, so the cities the homepage already lists link through
 * without an admin edit.
 */
export default async function CoverageRoute({
  params,
}: {
  params: LocaleRouteParams;
}) {
  const locale = await resolveRouteLocale(params);
  const [copy, context, tPage, tCityLanding, ...cityNames] = await Promise.all(
    [
      loadSitePageCopy("coverage", locale),
      loadSitePageContext(locale),
      getTranslations({ locale, namespace: "sitePages.coverage" }),
      getTranslations({ locale, namespace: "cityLanding.cities" }),
      ...LOCALES.map((option) =>
        getTranslations({
          locale: option,
          namespace: "cities.georgianCities",
        }),
      ),
    ],
  );
  const jsonLd = await sitePageJsonLd("coverage", locale, copy.heading);

  const slugByName = new Map<string, string>();
  for (const slug of CITY_LANDING_SLUGS) {
    for (const names of cityNames) {
      slugByName.set(names(slug).trim().toLowerCase(), cityLandingPath(slug));
    }
  }

  const coverage = context.shared.coverage;
  const content = {
    ...coverage,
    ctaHref: homepageAnchorHref(coverage.ctaHref),
    cities: coverage.cities.map((city) => ({
      ...city,
      href: city.href?.trim()
        ? homepageAnchorHref(city.href)
        : slugByName.get(city.name.trim().toLowerCase()),
    })),
  };

  return (
    <>
      <JsonLd data={jsonLd} />
      <SitePageShell pageKey="coverage" nav={context.nav} footer={context.footer} copy={copy}>
        <LandingTopCities content={content} />
        <section
          className={cn(HOME_CONTAINER, "pt-[clamp(40px,5vw,72px)]")}
          aria-labelledby="city-pages-heading"
        >
          <h2
            id="city-pages-heading"
            className="m-0 mb-2 text-[clamp(22px,2.4vw,30px)] leading-tight font-semibold tracking-[-0.03em]"
          >
            {tPage("cityPagesTitle")}
          </h2>
          <p className={cn(HOME_SECTION_INTRO, "mb-5 max-w-[60ch]")}>
            {tPage("cityPagesIntro")}
          </p>
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {CITY_LANDING_SLUGS.map((slug) => (
              <li key={slug}>
                <LandingLink
                  href={cityLandingPath(slug)}
                  className="inline-block rounded-full border border-home-line bg-home-surface px-[18px] py-2.5 text-[14px] font-semibold text-home-ink transition-colors hover:bg-home-chip"
                >
                  {tCityLanding(`${slug}.keyword`)}
                </LandingLink>
              </li>
            ))}
          </ul>
        </section>
      </SitePageShell>
    </>
  );
}
