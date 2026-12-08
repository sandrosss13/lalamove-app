import { getTranslations } from "next-intl/server";

import {
  SITE_BODY,
  SITE_CONTAINER,
  SITE_DOT,
  SITE_EYEBROW,
  SITE_H2,
  SITE_SECTION,
} from "@/components/site-pages/site-page-styles";
import type { AppLocale } from "@/i18n/routing";
import { cn } from "@/lib/utils";

/**
 * "Transparent pricing": how the quote is built, and a card naming the lines
 * of an itemised price. Deliberately no amounts — the real ones depend on the
 * route and the vehicle type's rates.
 */
export async function HowItWorksPricing({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({
    locale,
    namespace: "howItWorksPage.pricing",
  });

  const points = [t("points.noBidding"), t("points.helpers"), t("points.vat")];
  const lines = [
    { label: t("card.transport"), body: t("card.transportBody") },
    { label: t("card.helpers"), body: t("card.helpersBody") },
  ];

  return (
    <section className={SITE_SECTION} aria-labelledby="hiw-pricing">
      <div
        className={cn(
          SITE_CONTAINER,
          "flex flex-wrap items-center gap-x-16 gap-y-10",
        )}
      >
        <div className="flex-[1_1_440px]">
          <p className={SITE_EYEBROW}>{t("eyebrow")}</p>
          <h2 id="hiw-pricing" className={SITE_H2}>
            {t("title")}
          </h2>
          <p className={cn(SITE_BODY, "mt-5")}>{t("body")}</p>
          <ul className="m-0 mt-7 flex list-none flex-col gap-3 p-0 text-[16px]">
            {points.map((point) => (
              <li key={point} className="flex items-center gap-3">
                <span className={SITE_DOT} aria-hidden="true" />
                {point}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex-[1_1_420px] rounded-3xl bg-home-surface p-8 shadow-home-card">
          <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-home-line pb-5">
            <p className="m-0 text-[17px] font-semibold">{t("card.title")}</p>
            <span className="rounded-full bg-home-chip px-3 py-1.5 text-[13px]">
              {t("card.badge")}
            </span>
          </div>
          <dl className="m-0 flex flex-col gap-4 border-b border-home-line py-5">
            {lines.map((line) => (
              <div key={line.label}>
                <dt className="text-[15px] font-medium">{line.label}</dt>
                <dd className="m-0 mt-1 text-[14px] leading-[1.5] text-home-muted">
                  {line.body}
                </dd>
              </div>
            ))}
          </dl>
          <div className="pt-5">
            <p className="m-0 text-[20px] font-bold tracking-[-0.01em]">
              {t("card.total")}
            </p>
            <p className="m-0 mt-1 text-[14px] leading-[1.5] text-home-muted">
              {t("card.totalBody")}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
