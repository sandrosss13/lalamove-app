import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import {
  buildCoverageCities,
  type KnownCity,
} from "@/components/site-pages/coverage/coverage-cities";
import { CoverageExplorer } from "@/components/site-pages/coverage/coverage-explorer";
import {
  CoverageCityPages,
  CoverageRouteKinds,
} from "@/components/site-pages/coverage/coverage-sections";
import { SitePageShell } from "@/components/site-pages/site-page-shell";
import { LOCALES } from "@/i18n/routing";
import { resolveRouteLocale, type LocaleRouteParams } from "@/i18n/server";
import { homepageAnchorHref } from "@/lib/admin/home-page-content";
import { loadSitePageContext } from "@/lib/admin/home-page-data";
import {
  CITY_NAMES_NAMESPACE,
  GEORGIAN_CITY_OPTIONS,
  cityNameKey,
} from "@/lib/georgian-cities";
import { CITY_LANDING_SLUGS, cityLandingPath } from "@/lib/seo/cities";
import { JsonLd } from "@/lib/seo/json-ld";
import {
  loadSitePageCopy,
  sitePageJsonLd,
  sitePageMetadata,
} from "@/lib/site-pages-data";

/** Same bounded-staleness window as `/`; admin edits revalidate at once. */
export const revalidate = 60;

/** Where a customer whose city is not listed writes to. */
const SUPPORT_EMAIL = "support@zomo.ge";

export async function generateMetadata({
  params,
}: {
  params: LocaleRouteParams;
}): Promise<Metadata> {
  return sitePageMetadata("coverage", await resolveRouteLocale(params));
}

/**
 * `/{locale}/coverage` — where zomo operates: a map of Georgia with a pin per
 * city beside a searchable city list, a dark tile per city landing page under
 * `/gadazidva`, and the within-a-city / between-cities pair.
 *
 * The cities are the homepage coverage section's own (admin-authored) list
 * plus every city landing page. An authored city with no link is matched to
 * a city page by name, in either language, so it links through without an
 * admin edit.
 */
export default async function CoverageRoute({
  params,
}: {
  params: LocaleRouteParams;
}) {
  const locale = await resolveRouteLocale(params);
  const [copy, context, t, tSitePage, tCityLanding, ...cityNameCatalogs] =
    await Promise.all([
      loadSitePageCopy("coverage", locale),
      loadSitePageContext(locale),
      getTranslations({ locale, namespace: "coveragePage" }),
      getTranslations({ locale, namespace: "sitePages.coverage" }),
      getTranslations({ locale, namespace: "cityLanding.cities" }),
      ...LOCALES.map((option) =>
        getTranslations({ locale: option, namespace: CITY_NAMES_NAMESPACE }),
      ),
    ]);
  const jsonLd = await sitePageJsonLd("coverage", locale, copy.heading);
  const tCityNames = await getTranslations({
    locale,
    namespace: CITY_NAMES_NAMESPACE,
  });

  const known: KnownCity[] = GEORGIAN_CITY_OPTIONS.map((option) => {
    const key = cityNameKey(option.label);
    return {
      key,
      name: tCityNames(key),
      names: cityNameCatalogs.map((names) => names(key)),
    };
  });
  const landingPages = new Map<string, string>(
    CITY_LANDING_SLUGS.map((slug) => [slug, cityLandingPath(slug)]),
  );
  const cities = buildCoverageCities({
    authored: context.shared.coverage.cities.map((city) => ({
      name: city.name,
      tier: city.tier,
      href: city.href?.trim() ? homepageAnchorHref(city.href) : undefined,
    })),
    known,
    landingPages,
  });

  const regionBySlug = new Map<string, string>(
    GEORGIAN_CITY_OPTIONS.map((option) => [
      cityNameKey(option.label),
      option.region,
    ]),
  );
  const tiles = CITY_LANDING_SLUGS.map((slug) => {
    const region = regionBySlug.get(slug);
    return {
      href: cityLandingPath(slug),
      name: tCityNames(slug),
      tag:
        slug === "tbilisi"
          ? t("capitalTag")
          : region
            ? tCityNames(cityNameKey(region))
            : undefined,
      linkText: tCityLanding(`${slug}.keyword`),
    };
  });

  return (
    <>
      <JsonLd data={jsonLd} />
      <SitePageShell
        pageKey="coverage"
        nav={context.nav}
        footer={context.footer}
        copy={copy}
        ctaBand={{ title: t("ctaTitle"), text: t("ctaText") }}
      >
        <CoverageExplorer
          cities={cities}
          supportEmail={SUPPORT_EMAIL}
          labels={{
            mapTitle: t("mapTitle"),
            mapAria: t("mapAria"),
            legendCityPage: t("legendCityPage"),
            legendSelected: t("legendSelected"),
            mapCaption: t("mapCaption"),
            searchLabel: t("searchLabel"),
            searchPlaceholder: t("searchPlaceholder"),
            cityPageNote: t("cityPageNote"),
            openCityPage: t("openCityPage"),
            noMatches: t("noMatches"),
            notListed: t("notListed"),
            notListedAfter: t("notListedAfter"),
          }}
        />
        <CoverageCityPages
          title={tSitePage("cityPagesTitle")}
          intro={tSitePage("cityPagesIntro")}
          tiles={tiles}
        />
        <CoverageRouteKinds
          cards={[
            { title: t("withinTitle"), text: t("withinText") },
            { title: t("betweenTitle"), text: t("betweenText") },
          ]}
        />
      </SitePageShell>
    </>
  );
}
