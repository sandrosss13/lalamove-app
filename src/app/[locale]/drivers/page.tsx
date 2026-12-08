import type { Metadata } from "next";

import { getTranslations } from "next-intl/server";

import { DriversPageBody } from "@/components/site-pages/drivers-page-body";
import { DriversHeroActions } from "@/components/site-pages/drivers/drivers-hero-actions";
import { JobOfferPhone } from "@/components/site-pages/drivers/driver-phone-mocks";
import { SitePageShell } from "@/components/site-pages/site-page-shell";
import { resolveRouteLocale, type LocaleRouteParams } from "@/i18n/server";
import { loadSitePageContext } from "@/lib/admin/home-page-data";
import { JsonLd } from "@/lib/seo/json-ld";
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
  return sitePageMetadata("drivers", await resolveRouteLocale(params));
}

/**
 * `/{locale}/drivers` — what driving with zomo involves, where the header's
 * "For drivers" link goes. Its call to action (`@driver-sign-up` by default)
 * resolves to this deployment's driver application (`landing-link.tsx`).
 */
export default async function DriversRoute({
  params,
}: {
  params: LocaleRouteParams;
}) {
  const locale = await resolveRouteLocale(params);
  const [copy, context, t] = await Promise.all([
    loadSitePageCopy("drivers", locale),
    loadSitePageContext(locale),
    getTranslations({ locale, namespace: "driversPage.ctaBand" }),
  ]);
  const jsonLd = await sitePageJsonLd(
    "drivers",
    locale,
    copy.heading,
    copy.faq,
  );

  return (
    <>
      <JsonLd data={jsonLd} />
      <SitePageShell
        pageKey="drivers"
        nav={context.nav}
        footer={context.footer}
        copy={copy}
        heroActions={<DriversHeroActions copy={copy} />}
        heroAside={<JobOfferPhone />}
        ctaBand={{ title: t("title"), text: t("text") }}
      >
        <DriversPageBody copy={copy} />
      </SitePageShell>
    </>
  );
}
