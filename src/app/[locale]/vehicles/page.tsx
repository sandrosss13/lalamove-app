import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { VehiclesPage } from "@/components/vehicles-page/vehicles-page";
import { resolveRouteLocale, type LocaleRouteParams } from "@/i18n/server";
import { toContentLocale, type AppLocale } from "@/i18n/routing";
import { loadSiteChromeContent } from "@/lib/admin/home-page-data";
import { clientOrigin } from "@/lib/host";
import {
  JsonLd,
  breadcrumbJsonLd,
  organizationJsonLd,
  websiteJsonLd,
} from "@/lib/seo/json-ld";
import { alternatesFor, localeUrl } from "@/lib/seo/urls";
import {
  loadVehiclesPageCopy,
  loadVehiclesPageTypes,
} from "@/lib/vehicles-page-data";
import { VEHICLES_PAGE_PATH } from "@/lib/vehicles-page";

/**
 * Same bounded-staleness trade as `/`: the catalogue and its copy change a few
 * times a month, so one cached document per language, refreshed within a
 * minute — and immediately on an admin edit (`revalidateHomePage` and the
 * vehicles admin routes revalidate this path).
 */
export const revalidate = 60;

/** The page heading and intro: the authored copy, else the catalog default. */
async function pageCopy(locale: AppLocale) {
  const [copy, t] = await Promise.all([
    loadVehiclesPageCopy(toContentLocale(locale)),
    getTranslations({ locale, namespace: "landing.vehiclesPage" }),
  ]);

  return {
    heading: copy.heading || t("heading"),
    intro: copy.intro || t("intro"),
    seoTitle: copy.seoTitle || t("meta.title"),
    seoDescription: copy.seoDescription || t("meta.description"),
  };
}

/**
 * The title is relative — the layout's `"%s | zomo"` template appends the
 * brand. `openGraph` is left to the layout, as on the city and service pages.
 */
export async function generateMetadata({
  params,
}: {
  params: LocaleRouteParams;
}): Promise<Metadata> {
  const locale = await resolveRouteLocale(params);
  const copy = await pageCopy(locale);

  return {
    title: copy.seoTitle,
    description: copy.seoDescription,
    alternates: alternatesFor(clientOrigin(), VEHICLES_PAGE_PATH, locale),
  };
}

/**
 * `/{locale}/vehicles` — every publicly visible vehicle type with its specs,
 * grouped by duty class. Where the site header's "Vehicles" link goes.
 *
 * A server component reading Prisma directly so the whole catalogue is in the
 * HTML for search. Gated by the pre-launch switch like the rest of the client
 * site (it is not in `isUnderConstructionExempt`).
 */
export default async function VehiclesRoute({
  params,
}: {
  params: LocaleRouteParams;
}) {
  const locale = await resolveRouteLocale(params);
  const origin = clientOrigin();

  const [vehicleTypes, copy, chrome, tSeo, tShared] = await Promise.all([
    loadVehiclesPageTypes(),
    pageCopy(locale),
    loadSiteChromeContent(locale),
    getTranslations({ locale, namespace: "common.seo" }),
    getTranslations({ locale, namespace: "cityLanding.shared" }),
  ]);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      organizationJsonLd(origin, tSeo("home.description")),
      websiteJsonLd(origin, locale),
      breadcrumbJsonLd([
        {
          name: tShared("breadcrumbHome"),
          url: localeUrl(origin, locale, "/"),
        },
        {
          name: copy.heading,
          url: localeUrl(origin, locale, VEHICLES_PAGE_PATH),
        },
      ]),
    ],
  };

  return (
    <>
      <JsonLd data={jsonLd} />
      <VehiclesPage
        locale={locale}
        vehicleTypes={vehicleTypes}
        heading={copy.heading}
        intro={copy.intro}
        nav={chrome.nav}
        footer={chrome.footer}
      />
    </>
  );
}
