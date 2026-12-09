import { getTranslations } from "next-intl/server";

import { LandingLink } from "@/components/landing/landing-link";
import {
  HowItWorksIcon,
  type HowItWorksIconName,
} from "@/components/site-pages/how-it-works/how-it-works-icons";
import {
  SITE_BODY,
  SITE_BUTTON_DARK,
  SITE_CARD,
  SITE_CARD_BODY,
  SITE_CONTAINER,
  SITE_EYEBROW,
  SITE_H2,
  SITE_H3,
  SITE_ICON_TILE,
  SITE_SECTION,
} from "@/components/site-pages/site-page-styles";
import type { AppLocale } from "@/i18n/routing";
import { accountTypeParam, roleParam } from "@/lib/auth-flow";
import { cn } from "@/lib/utils";

/**
 * Client sign-up with the "A registered company with a VAT ID" account type
 * preselected (the wizard reads `?role=` / `?type=`, see `src/lib/auth-flow.ts`).
 */
const BUSINESS_SIGN_UP_HREF = `/sign-up?role=${roleParam("CLIENT")}&type=${accountTypeParam("BUSINESS")}`;

const CARDS: readonly { key: string; icon: HowItWorksIconName }[] = [
  { key: "account", icon: "building" },
  { key: "invoice", icon: "document" },
  { key: "history", icon: "history" },
  { key: "proof", icon: "check" },
  { key: "tracking", icon: "share" },
  { key: "support", icon: "chat" },
];

/** A grey placeholder line in the document illustration. */
function DocLine({ width }: { width: string }) {
  return (
    <span className="h-1.5 rounded-[3px] bg-home-line" style={{ width }} />
  );
}

/**
 * `#business` — what a business client gets (company account, the order
 * details / invoice PDF, history, proof of delivery, tracking link, support),
 * then a wide card with a document illustration and the company sign-up link.
 */
export async function HowItWorksBusiness({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({
    locale,
    namespace: "howItWorksPage.business",
  });

  return (
    <section
      id="business"
      className={cn(SITE_SECTION, "scroll-mt-28")}
      aria-labelledby="hiw-business"
    >
      <div className={SITE_CONTAINER}>
        <div className="mb-9 flex flex-wrap items-end gap-x-16 gap-y-6">
          <div className="flex-[1_1_520px]">
            <p className={SITE_EYEBROW}>{t("eyebrow")}</p>
            <h2 id="hiw-business" className={SITE_H2}>
              {t("title")}
            </h2>
          </div>
          <p className={cn(SITE_BODY, "flex-[1_1_380px]")}>{t("intro")}</p>
        </div>

        <ul className="m-0 grid list-none gap-4 p-0 [grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr))]">
          {CARDS.map(({ key, icon }) => (
            <li key={key} className={cn(SITE_CARD, "flex flex-col gap-3")}>
              <span className={SITE_ICON_TILE}>
                <HowItWorksIcon name={icon} />
              </span>
              <h3 className={SITE_H3}>{t(`cards.${key}`)}</h3>
              <p className={SITE_CARD_BODY}>{t(`cards.${key}Body`)}</p>
            </li>
          ))}
        </ul>

        <div className="mt-4 flex flex-wrap items-center gap-8 rounded-3xl bg-home-surface p-8">
          <div
            aria-hidden="true"
            className="flex h-[260px] w-[200px] flex-none flex-col gap-2 rounded-lg border border-home-line bg-home-field p-[18px] shadow-home-lift"
          >
            <p className="m-0 text-[13px] font-bold">
              zomo<span className="text-home-accent">.</span>
            </p>
            <p className="m-0 mt-1.5 text-[11px] font-semibold">
              {t("document.label")}
            </p>
            <DocLine width="80%" />
            <DocLine width="60%" />
            <DocLine width="70%" />
            <span className="mt-2 h-10 rounded bg-home-chip" />
            <DocLine width="90%" />
            <span className="mt-auto self-end text-[11px] font-bold">
              {t("document.total")}
            </span>
          </div>
          <div className="flex-[1_1_400px]">
            <h3 className="m-0 text-[26px] leading-tight font-semibold tracking-[-0.01em]">
              {t("wide.title")}
            </h3>
            <p className="m-0 mt-3 text-[16px] leading-[1.6] text-pretty text-home-muted">
              {t("wide.body")}
            </p>
            <div className="mt-5">
              <LandingLink
                href={BUSINESS_SIGN_UP_HREF}
                className={SITE_BUTTON_DARK}
              >
                {t("wide.button")}
              </LandingLink>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
