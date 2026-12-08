import { getFormatter, getTranslations } from "next-intl/server";

import { LandingLink } from "@/components/landing/landing-link";
import {
  SITE_BODY,
  SITE_CONTAINER,
  SITE_H2,
  SITE_SECTION,
} from "@/components/site-pages/site-page-styles";
import {
  DutyClassFilter,
  VehicleCardFrame,
  type FitVehicle,
} from "@/components/vehicles-page/vehicles-fit";
import type { AppLocale } from "@/i18n/routing";
import type { VehicleTypesContent } from "@/lib/admin/home-page-content";
import { cn } from "@/lib/utils";
import { vehicleTypeSpecLabel } from "@/lib/vehicle-type-spec-labels";
import type { VehiclesPageType } from "@/lib/vehicles-page-data";
import {
  VEHICLE_CATEGORY_ORDER,
  cargoVolumeM3,
  coolingRegime,
  formatKg,
  formatTemperatureC,
} from "@/lib/vehicles-page";

/**
 * Where a card's Book button goes: the guest-friendly booking form. Booking is
 * goods-first (the form recommends the vehicle from the items), so no vehicle
 * code travels with it.
 */
const BOOK_HREF = "/book";

type Translator = Awaited<ReturnType<typeof getTranslations>>;
type Formatter = Awaited<ReturnType<typeof getFormatter>>;
type Category = (typeof VEHICLE_CATEGORY_ORDER)[number];

/** The cooling figures as a tag, or `null` when there are none to show. */
function coolingTag(vehicleType: VehiclesPageType, t: Translator) {
  const regime = coolingRegime(vehicleType);
  switch (regime.kind) {
    case "range":
      return t("coolingRange", {
        min: formatTemperatureC(regime.minTempC),
        max: formatTemperatureC(regime.maxTempC),
      });
    case "from":
      return t("coolingFrom", { min: formatTemperatureC(regime.minTempC) });
    case "upTo":
      return t("coolingUpTo", { max: formatTemperatureC(regime.maxTempC) });
    // "Refrigerated" without figures is already the body tag.
    case "refrigerated":
    case "none":
      return null;
  }
}

/** "L × W × H m", or "L × W m, open top" for an open body. */
function cargoSpaceText(
  vehicleType: VehiclesPageType,
  t: Translator,
  format: Formatter,
): string {
  const metres = (value: number) =>
    format.number(value, { maximumFractionDigits: 2 });
  return vehicleType.cargoHeightM <= 0
    ? t("dimensionsOpenValue", {
        length: metres(vehicleType.cargoLengthM),
        width: metres(vehicleType.cargoWidthM),
      })
    : t("dimensionsValue", {
        length: metres(vehicleType.cargoLengthM),
        width: metres(vehicleType.cargoWidthM),
        height: metres(vehicleType.cargoHeightM),
      });
}

function payloadText(
  vehicleType: VehiclesPageType,
  t: Translator,
  locale: AppLocale,
): string {
  return t("payloadValue", { kg: formatKg(vehicleType.maxPayloadKg, locale) });
}

function bodyText(vehicleType: VehiclesPageType, t: Translator): string {
  return vehicleType.bodyTypes.length > 0
    ? vehicleType.bodyTypes.map((body) => t(`bodyTypes.${body}`)).join(", ")
    : "—";
}

/** A card's tags: each body, the cooling figures (if any), loading access. */
function cardTags(vehicleType: VehiclesPageType, t: Translator): string[] {
  const tags = vehicleType.bodyTypes.map((body) => t(`bodyTypes.${body}`));
  const cooling = coolingTag(vehicleType, t);
  if (cooling) {
    tags.push(`${t("cooling")}: ${cooling}`);
  }
  tags.push(t(`loadingAccess.${vehicleType.loadingAccessType}`));
  return tags;
}

/** The duty-class label: the admin's homepage label, else the catalog's. */
function classTitles(
  content: VehicleTypesContent,
  t: Translator,
): Record<Category, string> {
  return {
    MEDIUM_DUTY: content.mediumDutyLabel?.trim() || t("categories.MEDIUM_DUTY"),
    HEAVY_DUTY: content.heavyDutyLabel?.trim() || t("categories.HEAVY_DUTY"),
  };
}

/**
 * What the client "Which vehicle do I need?" helper needs: each type's code,
 * localized name, payload and class. Built on the server, so the names match
 * the cards exactly.
 */
export async function vehiclesFitList(
  locale: AppLocale,
  vehicleTypes: VehiclesPageType[],
): Promise<FitVehicle[]> {
  const tRoot = await getTranslations({ locale });
  return vehicleTypes.map((vehicleType) => ({
    code: vehicleType.code,
    name: vehicleTypeSpecLabel(vehicleType.code, vehicleType.label, tRoot),
    maxPayloadKg: vehicleType.maxPayloadKg,
    category: vehicleType.category,
  }));
}

/**
 * The `/vehicles` page body: a sticky duty-class filter, one card per vehicle
 * type — photo (or the glyph), class pill, localized name, the admin's blurb,
 * payload / volume / cargo space, body, cooling and loading tags and a Book
 * button — then a side-by-side table of every type.
 *
 * Server-rendered so the whole catalogue is in the HTML for search; only the
 * filter and each card's "fits your load" frame are client components, fed by
 * `VehiclesFitProvider` around the page.
 */
export async function VehiclesCatalogue({
  locale,
  vehicleTypes,
  content,
}: {
  locale: AppLocale;
  vehicleTypes: VehiclesPageType[];
  /** The homepage fleet section's content, for its duty-class labels. */
  content: VehicleTypesContent;
}) {
  const [t, tPage, tRoot, format] = await Promise.all([
    getTranslations({ locale, namespace: "landing.vehiclesPage" }),
    getTranslations({ locale, namespace: "vehiclesCatalogue" }),
    getTranslations({ locale }),
    getFormatter({ locale }),
  ]);

  if (vehicleTypes.length === 0) {
    return (
      <p className={cn(SITE_CONTAINER, SITE_BODY, "pt-12")}>{t("empty")}</p>
    );
  }

  const titles = classTitles(content, t);
  const classTitle = (category: string) =>
    titles[category as Category] ?? category;
  const classes = VEHICLE_CATEGORY_ORDER.filter((category) =>
    vehicleTypes.some((vehicleType) => vehicleType.category === category),
  ).map((category) => ({ category, title: titles[category] }));

  const rows = vehicleTypes.map((vehicleType) => ({
    vehicleType,
    name: vehicleTypeSpecLabel(vehicleType.code, vehicleType.label, tRoot),
    description:
      (locale === "ka"
        ? vehicleType.descriptionKa
        : vehicleType.descriptionEn) ?? null,
    payload: payloadText(vehicleType, t, locale),
    volume: cargoVolumeM3(vehicleType),
    cargoSpace: cargoSpaceText(vehicleType, t, format),
    body: bodyText(vehicleType, t),
  }));

  return (
    <>
      {classes.length > 1 ? (
        <div className="sticky top-[68px] z-30 border-b border-home-line bg-home-page py-4">
          <div className={SITE_CONTAINER}>
            <DutyClassFilter label={t("jumpTo")} classes={classes} />
          </div>
        </div>
      ) : null}

      <section className={cn(SITE_CONTAINER, "pt-12")}>
        <ul className="m-0 grid list-none gap-5 p-0 [grid-template-columns:repeat(auto-fill,minmax(min(100%,360px),1fr))]">
          {rows.map(
            ({
              vehicleType,
              name,
              description,
              payload,
              volume,
              cargoSpace,
            }) => (
              <VehicleCardFrame
                key={vehicleType.code}
                code={vehicleType.code}
                category={vehicleType.category}
                className="flex flex-col overflow-hidden rounded-[22px] bg-home-surface"
              >
                {vehicleType.imageUrl ? (
                  <div className="relative aspect-[16/10] w-full shrink-0 overflow-hidden bg-home-slot">
                    {/* Plain <img>: CMS photo URLs can point at any host. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={vehicleType.imageUrl}
                      alt={name}
                      loading="lazy"
                      className="absolute inset-0 size-full object-cover"
                    />
                    <span className="absolute top-4 left-4 rounded-full bg-home-surface px-2.5 py-1.5 text-[12px] font-semibold text-home-ink">
                      {classTitle(vehicleType.category)}
                    </span>
                  </div>
                ) : null}
                <div className="flex flex-1 flex-col gap-[18px] p-6">
                  <div>
                    {vehicleType.imageUrl ? null : (
                      <span className="mb-3 inline-block rounded-full bg-home-chip px-2.5 py-1.5 text-[12px] font-semibold text-home-ink">
                        {classTitle(vehicleType.category)}
                      </span>
                    )}
                    <h2 className="m-0 text-[24px] leading-tight font-semibold tracking-[-0.01em]">
                      {name}
                    </h2>
                    {description ? (
                      <p className="m-0 mt-1.5 text-[15px] leading-normal text-pretty text-home-muted">
                        {description}
                      </p>
                    ) : null}
                  </div>
                  <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3.5 text-[14px]">
                    <div>
                      <dt className="text-home-muted">{t("payload")}</dt>
                      <dd className="m-0 mt-1 text-[17px] font-semibold">
                        {payload}
                      </dd>
                    </div>
                    {volume !== null ? (
                      <div>
                        <dt className="text-home-muted">{t("volume")}</dt>
                        <dd className="m-0 mt-1 text-[17px] font-semibold">
                          {t("volumeValue", {
                            volume: format.number(volume, {
                              maximumFractionDigits: 1,
                            }),
                          })}
                        </dd>
                      </div>
                    ) : null}
                    <div className="col-span-2">
                      <dt className="text-home-muted">{t("dimensions")}</dt>
                      <dd className="m-0 mt-1 text-[17px] font-semibold">
                        {cargoSpace}
                      </dd>
                    </div>
                  </dl>
                  <ul
                    aria-label={t("body")}
                    className="m-0 flex list-none flex-wrap gap-2 p-0"
                  >
                    {cardTags(vehicleType, t).map((tag) => (
                      <li
                        key={tag}
                        className="rounded-full bg-home-chip px-3 py-1.5 text-[13px]"
                      >
                        {tag}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-auto flex items-center justify-end gap-3 border-t border-home-line pt-[18px]">
                    <LandingLink
                      href={BOOK_HREF}
                      ariaLabel={t("bookVehicle", { vehicle: name })}
                      className="inline-flex min-h-11 items-center rounded-full bg-home-btn-bg px-6 py-3 text-center text-[15px] font-semibold text-home-btn-fg transition-opacity hover:opacity-90"
                    >
                      {t("book")}
                    </LandingLink>
                  </div>
                </div>
              </VehicleCardFrame>
            ),
          )}
        </ul>
      </section>

      <section
        aria-labelledby="vehicles-compare-heading"
        className={cn(SITE_CONTAINER, SITE_SECTION)}
      >
        <h2 id="vehicles-compare-heading" className={cn(SITE_H2, "mb-6")}>
          {tPage("compare.title")}
        </h2>
        <div className="overflow-x-auto rounded-[20px] bg-home-surface">
          <table className="w-full min-w-[760px] border-collapse text-left text-[15px]">
            <thead>
              <tr className="text-[13px] text-home-muted">
                <th scope="col" className="px-6 py-[18px] font-medium">
                  {tPage("compare.vehicle")}
                </th>
                <th scope="col" className="p-[18px] font-medium">
                  {tPage("compare.class")}
                </th>
                <th scope="col" className="p-[18px] font-medium">
                  {t("payload")}
                </th>
                <th scope="col" className="p-[18px] font-medium">
                  {tPage("compare.cargoSpace")}
                </th>
                <th scope="col" className="p-[18px] font-medium">
                  {t("body")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ vehicleType, name, payload, cargoSpace, body }) => (
                <tr
                  key={vehicleType.code}
                  className="border-t border-home-line"
                >
                  <th scope="row" className="px-6 py-4 font-semibold">
                    {name}
                  </th>
                  <td className="px-[18px] py-4">
                    {classTitle(vehicleType.category)}
                  </td>
                  <td className="px-[18px] py-4">{payload}</td>
                  <td className="px-[18px] py-4">{cargoSpace}</td>
                  <td className="px-[18px] py-4">{body}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
