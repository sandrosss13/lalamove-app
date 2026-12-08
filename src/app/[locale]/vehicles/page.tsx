import type { Metadata } from "next";

import { SitePageShell } from "@/components/site-pages/site-page-shell";
import { VehiclesCatalogue } from "@/components/vehicles-page/vehicles-page";
import { JsonLd } from "@/lib/seo/json-ld";
import { resolveRouteLocale, type LocaleRouteParams } from "@/i18n/server";
import { loadSitePageContext } from "@/lib/admin/home-page-data";
import {
  loadSitePageCopy,
  sitePageJsonLd,
  sitePageMetadata,
} from "@/lib/site-pages-data";
import { loadVehiclesPageTypes } from "@/lib/vehicles-page-data";

/**
 * One cached document per language, refreshed within a minute — and at once
 * on an admin edit (`revalidateHomePage` covers every site page).
 */
export const revalidate = 60;

export async function generateMetadata({
  params,
}: {
  params: LocaleRouteParams;
}): Promise<Metadata> {
  return sitePageMetadata("vehicles", await resolveRouteLocale(params));
}

/**
 * `/{locale}/vehicles` — every publicly visible vehicle type with its specs,
 * grouped by duty class. Where the site header's "Vehicles" link goes.
 *
 * Server-rendered from Prisma so the whole catalogue is in the HTML for
 * search. Gated by the pre-launch switch like the rest of the client site.
 */
export default async function VehiclesRoute({
  params,
}: {
  params: LocaleRouteParams;
}) {
  const locale = await resolveRouteLocale(params);
  const [vehicleTypes, copy, context] = await Promise.all([
    loadVehiclesPageTypes(),
    loadSitePageCopy("vehicles", locale),
    loadSitePageContext(locale),
  ]);
  const jsonLd = await sitePageJsonLd("vehicles", locale, copy.heading);

  return (
    <>
      <JsonLd data={jsonLd} />
      <SitePageShell pageKey="vehicles" nav={context.nav} footer={context.footer} copy={copy}>
        <VehiclesCatalogue
          locale={locale}
          vehicleTypes={vehicleTypes}
          content={context.shared.vehicle_types}
        />
      </SitePageShell>
    </>
  );
}
