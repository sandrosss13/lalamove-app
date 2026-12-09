import type { ComponentType } from "react";
import { getTranslations } from "next-intl/server";
import {
  BellRing,
  Building2,
  CalendarDays,
  Camera,
  Check,
  ChevronDown,
  CircleCheckBig,
  FileText,
  Map as MapIcon,
  MessageSquare,
  Repeat,
  Tag,
  Truck,
  Landmark,
} from "lucide-react";

import { DriverAppStoreBadges } from "@/components/site-pages/drivers/driver-app-stores";
import { EarningsPhone } from "@/components/site-pages/drivers/driver-phone-mocks";
import {
  SITE_BODY,
  SITE_CARD,
  SITE_CARD_BODY,
  SITE_CONTAINER,
  SITE_DARK_PANEL,
  SITE_EYEBROW,
  SITE_EYEBROW_ON_DARK,
  SITE_GRID,
  SITE_H2,
  SITE_H3,
  SITE_ICON_TILE,
  SITE_ON_DARK_MUTED,
  SITE_SECTION,
} from "@/components/site-pages/site-page-styles";
import { bodyParagraphs, type ResolvedSitePageCopy } from "@/lib/site-pages";
import { cn } from "@/lib/utils";

type Icon = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

/**
 * Icons for the "Why drive with zomo" cards, by position. The cards are page
 * copy an editor can reorder or extend, so past the fourth the set repeats.
 */
const WHY_ICONS: Icon[] = [CircleCheckBig, Tag, Truck, Building2];

/** The Driver app's features, in order: catalog keys and their icons. */
const APP_FEATURES = [
  { key: "offers", icon: BellRing },
  { key: "loadBoard", icon: MapIcon },
  { key: "returnTrips", icon: Repeat },
  { key: "proof", icon: Camera },
  { key: "orders", icon: CalendarDays },
  { key: "earnings", icon: Landmark },
  { key: "documents", icon: FileText },
  { key: "support", icon: MessageSquare },
] as const satisfies readonly { key: string; icon: Icon }[];

const SECTION = cn(SITE_CONTAINER, SITE_SECTION);

/**
 * The `/drivers` page body. The page copy (Admin → Content → Site pages →
 * Drivers) supplies why drive with zomo, how to join, what you need, how
 * payouts work and the driver FAQ; a section whose list is empty (an editor
 * removed every entry) is left out. The Driver app panel and the payout
 * tiles are fixed catalog copy (`driversPage`).
 */
export async function DriversPageBody({
  copy,
}: {
  copy: ResolvedSitePageCopy;
}) {
  const t = await getTranslations("driversPage");
  const earnings = bodyParagraphs(copy.earningsBody);

  return (
    <>
      {copy.why.length > 0 ? (
        <section className={SECTION} aria-labelledby="drivers-why">
          <h2 id="drivers-why" className={cn(SITE_H2, "mb-8")}>
            {copy.whyTitle}
          </h2>
          <ul className={cn(SITE_GRID, "m-0 list-none p-0")}>
            {copy.why.map((item, index) => {
              const ItemIcon =
                WHY_ICONS[index % WHY_ICONS.length] ?? CircleCheckBig;

              return (
                <li
                  key={`${index}-${item.title}`}
                  className={cn(SITE_CARD, "flex flex-col gap-3")}
                >
                  <span className={SITE_ICON_TILE}>
                    <ItemIcon className="size-[22px]" aria-hidden />
                  </span>
                  <h3 className={SITE_H3}>{item.title}</h3>
                  {item.body ? (
                    <p className={SITE_CARD_BODY}>{item.body}</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section id="app" className={SECTION} aria-labelledby="drivers-app">
        <div
          className={cn(SITE_DARK_PANEL, "flex flex-wrap items-center gap-12")}
        >
          <div className="min-w-0 flex-[1_1_560px]">
            <p className={SITE_EYEBROW_ON_DARK}>{t("app.eyebrow")}</p>
            <h2 id="drivers-app" className={SITE_H2}>
              {t("app.title")}
            </h2>
            <p
              className={cn(
                "m-0 mt-4 max-w-[560px] text-[17px] leading-[1.6] text-pretty",
                SITE_ON_DARK_MUTED,
              )}
            >
              {t("app.intro")}
            </p>
            <ul
              aria-label={t("app.featuresLabel")}
              className="m-0 mt-8 grid list-none gap-x-7 gap-y-5 p-0 [grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))]"
            >
              {APP_FEATURES.map(({ key, icon: FeatureIcon }) => (
                <li key={key} className="flex gap-3.5">
                  <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-home-city text-home-accent">
                    <FeatureIcon className="size-5" aria-hidden />
                  </span>
                  <div>
                    <h3 className="m-0 text-[16px] font-semibold">
                      {t(`app.features.${key}.title`)}
                    </h3>
                    <p className="m-0 mt-1 text-[14px] leading-normal text-[#a9aaa5]">
                      {t(`app.features.${key}.body`)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            <DriverAppStoreBadges className="mt-9" />
          </div>
          <div className="flex-[0_1_300px]">
            <EarningsPhone />
          </div>
        </div>
      </section>

      {copy.steps.length > 0 || copy.requirements.length > 0 ? (
        <section className={cn(SECTION, "flex flex-wrap gap-6")}>
          {copy.steps.length > 0 ? (
            <div
              className={cn(
                SITE_DARK_PANEL,
                "min-w-0 flex-[1_1_520px] p-[clamp(28px,4vw,48px)]",
              )}
            >
              <h2
                id="drivers-steps"
                className="m-0 mb-8 text-[clamp(28px,3vw,36px)] leading-tight font-bold tracking-[-0.02em]"
              >
                {copy.stepsTitle}
              </h2>
              <ol
                aria-labelledby="drivers-steps"
                className="m-0 flex list-none flex-col gap-7 p-0"
              >
                {copy.steps.map((step, index) => (
                  <li key={`${index}-${step.title}`} className="flex gap-5">
                    <span
                      aria-hidden="true"
                      className="grid size-11 shrink-0 place-items-center rounded-full bg-home-accent font-bold text-home-night"
                    >
                      {index + 1}
                    </span>
                    <div>
                      <h3 className="m-0 text-[18px] font-semibold">
                        {step.title}
                      </h3>
                      {step.body ? (
                        <p
                          className={cn(
                            "m-0 mt-1.5 text-[15px] leading-normal",
                            SITE_ON_DARK_MUTED,
                          )}
                        >
                          {step.body}
                        </p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}

          {copy.requirements.length > 0 ? (
            <div
              className={cn(
                SITE_CARD,
                "min-w-0 flex-[1_1_420px] rounded-[28px] p-[clamp(28px,4vw,48px)]",
              )}
            >
              <h2
                id="drivers-requirements"
                className="m-0 mb-7 text-[clamp(28px,3vw,36px)] leading-tight font-bold tracking-[-0.02em]"
              >
                {copy.requirementsTitle}
              </h2>
              <ul
                aria-labelledby="drivers-requirements"
                className="m-0 flex list-none flex-col gap-[18px] p-0"
              >
                {copy.requirements.map((requirement, index) => (
                  <li
                    key={`${index}-${requirement}`}
                    className="flex gap-3.5 text-[16px] leading-normal"
                  >
                    <Check
                      aria-hidden
                      strokeWidth={2.2}
                      className="mt-px size-[22px] shrink-0 text-home-accent-ink"
                    />
                    <span>{requirement}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {earnings.length > 0 ? (
        <section
          className={cn(SECTION, "flex flex-wrap items-center gap-14")}
          aria-labelledby="drivers-earnings"
        >
          <div className="min-w-0 flex-[1_1_460px]">
            <p className={SITE_EYEBROW}>{t("payouts.eyebrow")}</p>
            <h2 id="drivers-earnings" className={SITE_H2}>
              {copy.earningsTitle}
            </h2>
            <div className="mt-5 flex flex-col gap-4">
              {earnings.map((paragraph, index) => (
                <p key={index} className={SITE_BODY}>
                  {paragraph}
                </p>
              ))}
            </div>
          </div>
          <ol
            aria-label={t("payouts.stepsLabel")}
            className="m-0 grid min-w-0 flex-[1_1_420px] list-none grid-cols-3 gap-3 p-0 text-center"
          >
            {(["seePayout", "deliver", "paid"] as const).map((key, index) => {
              const last = index === 2;

              return (
                <li
                  key={key}
                  className={cn(
                    "rounded-[20px] px-3 py-6",
                    last ? "bg-home-accent text-home-night" : "bg-home-surface",
                  )}
                >
                  <p aria-hidden="true" className="m-0 text-[28px] font-bold">
                    {index + 1}
                  </p>
                  <p
                    className={cn(
                      "m-0 mt-2 text-[14px] leading-snug",
                      !last && "text-home-muted",
                    )}
                  >
                    {t(`payouts.${key}`)}
                  </p>
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}

      {copy.faq.length > 0 ? (
        <section
          className={cn(SECTION, "max-w-[880px]")}
          aria-labelledby="drivers-faq"
        >
          <h2 id="drivers-faq" className={cn(SITE_H2, "mb-6")}>
            {copy.faqTitle}
          </h2>
          <div className="flex flex-col gap-2.5">
            {copy.faq.map((item, index) => (
              <details
                key={`${index}-${item.question}`}
                className="group rounded-2xl bg-home-surface px-6 py-5"
              >
                <summary className="flex min-h-7 cursor-pointer list-none items-center justify-between gap-4 text-[17px] font-semibold [&::-webkit-details-marker]:hidden">
                  {item.question}
                  <ChevronDown
                    aria-hidden
                    className="size-5 shrink-0 text-home-muted transition-transform group-open:rotate-180"
                  />
                </summary>
                <p className={cn(SITE_CARD_BODY, "mt-3 leading-[1.6]")}>
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
