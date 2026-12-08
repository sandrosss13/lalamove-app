import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { SitePageShell } from "@/components/site-pages/site-page-shell";
import {
  VehiclesFitProvider,
  WhichVehicleHelper,
} from "@/components/vehicles-page/vehicles-fit";
import {
  VehiclesCatalogue,
  vehiclesFitList,
} from "@/components/vehicles-page/vehicles-page";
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
  const [allVehicleTypes, copy, context] = await Promise.all([
    loadVehiclesPageTypes(),
    loadSitePageCopy("vehicles", locale),
    loadSitePageContext(locale),
  ]);
  // Only vehicle types with a photo are shown (cards, table and helper); add
  // a photo under Admin → Content → Vehicles to list a type here.
  const vehicleTypes = allVehicleTypes.filter((vehicleType) =>
    Boolean(vehicleType.imageUrl?.trim()),
  );
  const [jsonLd, t, fitList] = await Promise.all([
    sitePageJsonLd("vehicles", locale, copy.heading),
    getTranslations({ locale, namespace: "vehiclesCatalogue" }),
    vehiclesFitList(locale, vehicleTypes),
  ]);

  return (
    <>
      <JsonLd data={jsonLd} />
      <VehiclesFitProvider vehicles={fitList}>
        <SitePageShell
          pageKey="vehicles"
          nav={context.nav}
          footer={context.footer}
          copy={copy}
          heroAside={<WhichVehicleHelper />}
          ctaBand={{
            title: t("ctaBand.title"),
            text: t("ctaBand.text"),
          }}
        >
          <VehiclesCatalogue
            locale={locale}
            vehicleTypes={vehicleTypes}
            content={context.shared.vehicle_types}
          />
        </SitePageShell>
      </VehiclesFitProvider>
    </>
  );
}
