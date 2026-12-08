import { getFormatter, getTranslations } from "next-intl/server";

import {
  HOME_CARD,
  HOME_CONTAINER,
  HOME_MONO_LABEL,
  HOME_SECTION_HEADING,
  HOME_SECTION_INTRO,
  HOME_SECTION_SPACING,
} from "@/components/landing/landing-home-styles";
import { LandingLink } from "@/components/landing/landing-link";
import { LandingSiteFooter } from "@/components/landing/landing-site-footer";
import { LandingSiteHeader } from "@/components/landing/landing-site-header";
import { VehicleGlyph } from "@/components/landing/vehicle-glyph";
import type { AppLocale } from "@/i18n/routing";
import type { FooterContent, NavContent } from "@/lib/admin/home-page-content";
import { cn } from "@/lib/utils";
import { vehicleTypeSpecLabel } from "@/lib/vehicle-type-spec-labels";
import type { VehiclesPageType } from "@/lib/vehicles-page-data";
import {
  VEHICLE_CATEGORY_ORDER,
  cargoVolumeM3,
  coolingRegime,
  formatTemperatureC,
} from "@/lib/vehicles-page";

/** Where a card's Book button goes — the same target as the homepage card. */
const BOOK_HREF = "/sign-up";

type Translator = Awaited<ReturnType<typeof getTranslations>>;
type Formatter = Awaited<ReturnType<typeof getFormatter>>;

/** One spec row of a card. */
type SpecRow = { term: string; value: string };

function coolingText(vehicleType: VehiclesPageType, t: Translator): string {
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
    case "refrigerated":
      return t("coolingRefrigerated");
    case "none":
      return t("coolingNone");
  }
}

function specRows(
  vehicleType: VehiclesPageType,
  t: Translator,
  format: Formatter,
): SpecRow[] {
  const metres = (value: number) =>
    format.number(value, { maximumFractionDigits: 2 });
  const volume = cargoVolumeM3(vehicleType);
  const isOpen = vehicleType.cargoHeightM <= 0;

  const rows: SpecRow[] = [
    {
      term: t("payload"),
      value: t("payloadValue", {
        kg: format.number(vehicleType.maxPayloadKg, {
          maximumFractionDigits: 0,
        }),
      }),
    },
    {
      term: t("dimensions"),
      value: isOpen
        ? t("dimensionsOpenValue", {
            length: metres(vehicleType.cargoLengthM),
            width: metres(vehicleType.cargoWidthM),
          })
        : t("dimensionsValue", {
            length: metres(vehicleType.cargoLengthM),
            width: metres(vehicleType.cargoWidthM),
            height: metres(vehicleType.cargoHeightM),
          }),
    },
  ];

  if (volume !== null) {
    rows.push({
      term: t("volume"),
      value: t("volumeValue", {
        volume: format.number(volume, { maximumFractionDigits: 1 }),
      }),
    });
  }

  rows.push(
    {
      term: t("body"),
      value:
        vehicleType.bodyTypes.length > 0
          ? vehicleType.bodyTypes
              .map((body) => t(`bodyTypes.${body}`))
              .join(", ")
          : "—",
    },
    { term: t("cooling"), value: coolingText(vehicleType, t) },
    {
      term: t("loading"),
      value: t(`loadingAccess.${vehicleType.loadingAccessType}`),
    },
  );

  return rows;
}

/**
 * The `/vehicles` page body: heading and intro, then one section per duty
 * class with a card per vehicle type — photo (or the glyph), localized name,
 * class, optional blurb, the spec list and a Book button. Server-rendered so
 * the whole catalogue is in the HTML for search.
 *
 * Wears the homepage's own chrome (utility bar, sticky header, footer) and its
 * light/dark tokens, and hides the root layout's global header the same way
 * `LandingPage` does.
 */
export async function VehiclesPage({
  locale,
  vehicleTypes,
  heading,
  intro,
  nav,
  footer,
}: {
  locale: AppLocale;
  vehicleTypes: VehiclesPageType[];
  heading: string;
  intro: string;
  nav: NavContent;
  footer: FooterContent;
}) {
  const [t, tRoot, format] = await Promise.all([
    getTranslations({ locale, namespace: "landing.vehiclesPage" }),
    getTranslations({ locale }),
    getFormatter({ locale }),
  ]);

  const groups = VEHICLE_CATEGORY_ORDER.map((category) => ({
    category,
    title: t(`categories.${category}`),
    types: vehicleTypes.filter(
      (vehicleType) => vehicleType.category === category,
    ),
  })).filter((group) => group.types.length > 0);

  return (
    <div
      data-landing-page=""
      data-home-page=""
      data-hide-site-header=""
      className="flex min-h-screen flex-col overflow-x-clip bg-home-page font-body text-home-ink antialiased"
    >
      <LandingSiteHeader content={nav} />
      <main className="flex-1 pb-[clamp(56px,7vw,96px)]">
        <header className={cn(HOME_CONTAINER, HOME_SECTION_SPACING)}>
          <h1
            className={cn(
              HOME_SECTION_HEADING,
              "mb-3 text-[clamp(32px,4.4vw,56px)] leading-[1.05]",
            )}
          >
            {heading}
          </h1>
          {intro ? (
            <p className={cn(HOME_SECTION_INTRO, "max-w-[64ch] text-[17px]")}>
              {intro}
            </p>
          ) : null}
          {groups.length > 1 ? (
            <nav aria-label={t("jumpTo")} className="mt-6 flex flex-wrap gap-2">
              {groups.map((group) => (
                <a
                  key={group.category}
                  href={`#${group.category.toLowerCase()}`}
                  className="rounded-full border border-home-line bg-home-surface px-[18px] py-2.5 text-[14px] font-semibold text-home-ink transition-colors hover:bg-home-chip"
                >
                  {group.title}
                  <span className="ml-2 font-normal text-home-muted">
                    {group.types.length}
                  </span>
                </a>
              ))}
            </nav>
          ) : null}
        </header>

        {groups.length === 0 ? (
          <p className={cn(HOME_CONTAINER, HOME_SECTION_INTRO, "pt-10")}>
            {t("empty")}
          </p>
        ) : null}

        {groups.map((group) => (
          <section
            key={group.category}
            id={group.category.toLowerCase()}
            aria-labelledby={`${group.category.toLowerCase()}-heading`}
            className={cn(
              HOME_CONTAINER,
              "scroll-mt-28 pt-[clamp(40px,5vw,72px)]",
            )}
          >
            <h2
              id={`${group.category.toLowerCase()}-heading`}
              className="m-0 mb-5 text-[clamp(22px,2.4vw,30px)] leading-tight font-semibold tracking-[-0.03em]"
            >
              {group.title}
            </h2>
            <ul className="m-0 grid list-none gap-4 p-0 [grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr))]">
              {group.types.map((vehicleType) => {
                const name = vehicleTypeSpecLabel(
                  vehicleType.code,
                  vehicleType.label,
                  tRoot,
                );
                const description =
                  locale === "ka"
                    ? vehicleType.descriptionKa
                    : vehicleType.descriptionEn;

                return (
                  <li
                    key={vehicleType.code}
                    className={cn(HOME_CARD, "flex flex-col")}
                  >
                    <div className="flex h-[190px] items-center justify-center bg-home-slot text-home-muted/50">
                      {vehicleType.imageUrl ? (
                        // Plain <img>: CMS photo URLs can point at any host.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={vehicleType.imageUrl}
                          alt={name}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <VehicleGlyph />
                      )}
                    </div>
                    <div className="flex flex-1 flex-col gap-4 px-[22px] pt-[18px] pb-5">
                      <div>
                        <p
                          className={cn(
                            HOME_MONO_LABEL,
                            "m-0 mb-1 text-[10.5px] tracking-[0.14em] text-home-muted",
                          )}
                        >
                          {group.title}
                        </p>
                        <h3 className="m-0 text-[19px] font-semibold tracking-[-0.02em]">
                          {name}
                        </h3>
                        {description ? (
                          <p className="m-0 mt-2 text-[14.5px] leading-normal text-pretty text-home-muted">
                            {description}
                          </p>
                        ) : null}
                      </div>
                      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 border-t border-home-line pt-4 text-[14px]">
                        {specRows(vehicleType, t, format).map((row) => (
                          <div key={row.term} className="contents">
                            <dt className="text-home-muted">{row.term}</dt>
                            <dd className="m-0 text-right font-medium text-home-ink">
                              {row.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <div className="mt-auto flex justify-end pt-1">
                        <LandingLink
                          href={BOOK_HREF}
                          ariaLabel={t("bookVehicle", { vehicle: name })}
                          className="rounded-full bg-home-btn-bg px-[18px] py-2.5 text-[14px] font-semibold whitespace-nowrap text-home-btn-fg transition-opacity hover:opacity-90"
                        >
                          {t("book")}
                        </LandingLink>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </main>
      <LandingSiteFooter content={footer} />
    </div>
  );
}
