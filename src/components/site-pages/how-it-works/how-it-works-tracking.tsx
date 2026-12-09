import { getTranslations } from "next-intl/server";

import {
  SITE_CONTAINER,
  SITE_DARK_PANEL,
  SITE_DOT,
  SITE_EYEBROW_ON_DARK,
  SITE_H2,
  SITE_ON_DARK_MUTED,
  SITE_SECTION,
} from "@/components/site-pages/site-page-styles";
import type { AppLocale } from "@/i18n/routing";
import { cn } from "@/lib/utils";

/**
 * "Live tracking" night panel, with an abstract map card: streets, the route,
 * the driven part in orange and a live dot. The labels under it are generic
 * on purpose — no invented driver, plate or arrival time.
 */
export async function HowItWorksTracking({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({
    locale,
    namespace: "howItWorksPage.tracking",
  });

  const points = [
    t("points.live"),
    t("points.driver"),
    t("points.share"),
    t("points.proof"),
    t("points.email"),
  ];

  return (
    <section className={SITE_SECTION} aria-labelledby="hiw-tracking">
      <div className={SITE_CONTAINER}>
        <div
          className={cn(SITE_DARK_PANEL, "flex flex-wrap items-center gap-12")}
        >
          <div className="flex-[1_1_400px]">
            <p className={SITE_EYEBROW_ON_DARK}>{t("eyebrow")}</p>
            <h2
              id="hiw-tracking"
              className={cn(SITE_H2, "text-[clamp(30px,3.4vw,40px)]")}
            >
              {t("title")}
            </h2>
            <p
              className={cn(
                "m-0 mt-5 text-[17px] leading-[1.6] text-pretty",
                SITE_ON_DARK_MUTED,
              )}
            >
              {t("body")}
            </p>
            <ul className="m-0 mt-6 flex list-none flex-col gap-3 p-0 text-[16px]">
              {points.map((point) => (
                <li key={point} className="flex items-start gap-3">
                  <span
                    className={cn(SITE_DOT, "mt-[9px]")}
                    aria-hidden="true"
                  />
                  {point}
                </li>
              ))}
            </ul>
          </div>

          <div className="flex-[1_1_440px] overflow-hidden rounded-[22px] bg-home-city">
            <div className="relative h-[300px] bg-home-slide">
              <svg
                viewBox="0 0 480 300"
                preserveAspectRatio="xMidYMid slice"
                className="absolute inset-0 size-full"
                aria-hidden="true"
              >
                <path
                  d="M0 70 H480 M0 160 H480 M0 240 H480 M90 0 V300 M220 0 V300 M370 0 V300"
                  stroke="#26292b"
                  strokeWidth="10"
                />
                <path
                  d="M60 250 C 120 250, 140 170, 220 160 S 340 90, 420 60"
                  fill="none"
                  stroke="#3a3d40"
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                <path
                  d="M60 250 C 120 250, 140 170, 220 160"
                  fill="none"
                  stroke="#f58220"
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                <circle
                  cx="60"
                  cy="250"
                  r="9"
                  fill="#111315"
                  stroke="#f4f4f2"
                  strokeWidth="4"
                />
                <circle
                  cx="420"
                  cy="60"
                  r="9"
                  fill="#f58220"
                  stroke="#f4f4f2"
                  strokeWidth="3"
                />
                <circle
                  cx="220"
                  cy="160"
                  r="22"
                  fill="#f58220"
                  opacity="0.25"
                  className="motion-safe:animate-pulse"
                />
                <circle
                  cx="220"
                  cy="160"
                  r="11"
                  fill="#f58220"
                  stroke="#08090a"
                  strokeWidth="3"
                />
              </svg>
              <span className="absolute top-4 left-4 flex items-center gap-2 rounded-full bg-home-night px-3 py-2 text-[13px] font-semibold text-home-on-night">
                <span className={SITE_DOT} aria-hidden="true" />
                {t("map.live")}
              </span>
            </div>
            <div className="flex items-center gap-3.5 px-6 py-5">
              <span
                className="grid size-11 shrink-0 place-items-center rounded-full bg-[#3a3d40]"
                aria-hidden="true"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="size-5"
                >
                  <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" />
                </svg>
              </span>
              <div>
                <p className="m-0 font-semibold">{t("map.driver")}</p>
                <p className="m-0 mt-0.5 text-[13px] text-[#a9aaa5]">
                  {t("map.vehicle")} · {t("map.status")}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
