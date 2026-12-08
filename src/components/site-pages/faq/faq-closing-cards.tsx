import { getTranslations } from "next-intl/server";

import { LandingLink } from "@/components/landing/landing-link";
import {
  SITE_BUTTON_OUTLINE_ON_DARK,
  SITE_CONTAINER,
  SITE_ON_DARK_MUTED,
} from "@/components/site-pages/site-page-styles";
import type { AppLocale } from "@/i18n/routing";
import { cn } from "@/lib/utils";

/** The support inbox (the reply-to address on zomo's order emails). */
const SUPPORT_EMAIL = "support@zomo.ge";

const CARD =
  "flex flex-col items-start gap-3.5 rounded-3xl p-[clamp(28px,3vw,36px)]";
const CARD_TITLE = "m-0 text-[28px] leading-tight font-bold tracking-[-0.01em]";

/**
 * The two cards `/faq` ends on: a dark "still have a question?" card with
 * the support email, and the orange "ready when you are" card to `/book`.
 */
export async function FaqClosingCards({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "faqPage" });

  return (
    <section className={cn(SITE_CONTAINER, "pt-[clamp(56px,7vw,80px)]")}>
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))]">
        <div className={cn(CARD, "bg-home-panel text-home-on-night")}>
          <h2 className={CARD_TITLE}>{t("help.title")}</h2>
          <p
            className={cn(
              "m-0 text-[16px] leading-[1.6] text-pretty",
              SITE_ON_DARK_MUTED,
            )}
          >
            {t("help.text")}
          </p>
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className={cn(SITE_BUTTON_OUTLINE_ON_DARK, "mt-1.5")}
          >
            {SUPPORT_EMAIL}
          </a>
        </div>
        <div className={cn(CARD, "bg-home-accent text-home-night")}>
          <h2 className={CARD_TITLE}>{t("ready.title")}</h2>
          <p className="m-0 text-[16px] leading-[1.6] text-pretty">
            {t("ready.text")}
          </p>
          <LandingLink
            href="/book"
            className="mt-1.5 inline-flex min-h-12 items-center justify-center rounded-full bg-home-night px-7 py-3.5 text-[16px] font-semibold text-home-on-night transition-opacity hover:opacity-90"
          >
            {t("ready.cta")}
          </LandingLink>
        </div>
      </div>
    </section>
  );
}
