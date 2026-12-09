import type { ReactNode } from "react";
import { useTranslations } from "next-intl";

import { LandingLink } from "@/components/landing/landing-link";
import { LandingScrollReveal } from "@/components/landing/landing-scroll-reveal";
import { LandingSiteFooter } from "@/components/landing/landing-site-footer";
import { LandingSiteHeader } from "@/components/landing/landing-site-header";
import {
  SITE_BODY,
  SITE_BUTTON_NIGHT,
  SITE_CONTAINER,
  SITE_ON_DARK_MUTED,
  SITE_ON_DARK_SUBTLE,
  SITE_SECTION,
} from "@/components/site-pages/site-page-styles";
import { Link } from "@/i18n/navigation";
import {
  homepageAnchorHref,
  type FooterContent,
  type NavContent,
} from "@/lib/admin/home-page-content";
import {
  bodyParagraphs,
  hasCta,
  SITE_PAGE_PATHS,
  type ResolvedSitePageCopy,
  type SitePageKey,
} from "@/lib/site-pages";
import { cn } from "@/lib/utils";

/**
 * The filled orange call-to-action pill. The shell itself now closes on the
 * orange band; kept exported for page bodies that still use it.
 */
export const SITE_PAGE_CTA =
  "inline-flex items-center justify-center rounded-full bg-home-accent px-[22px] py-3 text-[15px] font-semibold text-home-night transition-colors hover:bg-home-accent-hover";

/**
 * The frame every site page (`/how-it-works`, `/drivers`, `/vehicles`,
 * `/coverage`, `/faq`) renders in: the homepage's own utility bar, sticky
 * header (with this page's link marked current) and footer and its light/dark
 * tokens (hiding the root layout's global header the way `LandingPage` does),
 * a full-bleed night hero (breadcrumb, `h1`, intro, optional actions and
 * aside), the page's own body, the admin-authored extra paragraphs, then the
 * orange closing band carrying the page's call to action.
 *
 * `onSubpage` on the chrome turns any remaining in-page anchor in the nav and
 * footer (`#price-a-load`) into a link to that section of the homepage, since
 * this page has no such section.
 */
export type SitePageShellProps = {
  /** Which page this is: drives the breadcrumb and the active header link. */
  pageKey: SitePageKey;
  nav: NavContent;
  footer: FooterContent;
  copy: ResolvedSitePageCopy;
  children: ReactNode;
  /** Buttons under the hero intro. */
  heroActions?: ReactNode;
  /** Right-hand column of the hero (stacks below the text on narrow screens). */
  heroAside?: ReactNode;
  /** Centre the hero text (FAQ). Default "start". */
  heroAlign?: "start" | "center";
  /**
   * Extra bottom padding on the hero so the first body section can pull up
   * over it with `-mt-12` (How it works step cards).
   */
  overlapNext?: boolean;
  /**
   * The orange closing band. Its button is the page copy's CTA
   * (`copy.ctaLabel` / `copy.ctaHref`); with no CTA the band is left out.
   */
  ctaBand?: { title: string; text?: string } | null;
};

export function SitePageShell({
  pageKey,
  nav,
  footer,
  copy,
  children,
  heroActions,
  heroAside,
  heroAlign = "start",
  overlapNext = false,
  ctaBand,
}: SitePageShellProps) {
  const t = useTranslations("sitePageShell");
  const paragraphs = bodyParagraphs(copy.body);
  const band = ctaBand && hasCta(copy.ctaLabel, copy.ctaHref) ? ctaBand : null;
  const centered = heroAlign === "center";

  return (
    <div
      data-landing-page=""
      data-home-page=""
      data-hide-site-header=""
      className="flex min-h-screen flex-col overflow-x-clip bg-home-page font-body text-home-ink antialiased"
    >
      <LandingScrollReveal />
      <LandingSiteHeader
        content={nav}
        onSubpage
        activeHref={SITE_PAGE_PATHS[pageKey]}
      />
      <main className="flex-1 pb-[clamp(64px,8vw,112px)]">
        <section
          className={cn(
            "bg-home-night pt-[clamp(32px,4vw,48px)] text-home-on-night",
            overlapNext
              ? "pb-[clamp(104px,calc(7vw+48px),120px)]"
              : "pb-[clamp(56px,7vw,72px)]",
          )}
        >
          <div
            className={cn(
              SITE_CONTAINER,
              "flex flex-wrap items-end gap-x-16 gap-y-10",
              centered && "justify-center",
            )}
          >
            <div
              className={cn(
                "min-w-0",
                centered
                  ? "max-w-[880px] flex-[1_1_100%] text-center"
                  : "flex-[1_1_560px]",
              )}
            >
              <nav aria-label={t("breadcrumbLabel")}>
                <ol
                  className={cn(
                    "m-0 mb-5 flex list-none flex-wrap items-center gap-x-2 p-0 text-[14px]",
                    SITE_ON_DARK_SUBTLE,
                    centered && "justify-center",
                  )}
                >
                  <li>
                    <Link
                      href="/"
                      className="text-inherit transition-colors hover:text-home-on-night"
                    >
                      {t("breadcrumbHome")}
                    </Link>
                  </li>
                  <li aria-hidden="true">/</li>
                  <li aria-current="page">{copy.heading}</li>
                </ol>
              </nav>
              <h1
                className={cn(
                  "m-0 max-w-[900px] text-[clamp(34px,4.6vw,56px)] leading-[1.05] font-bold tracking-[-0.03em] text-balance",
                  centered && "mx-auto",
                )}
              >
                {copy.heading}
              </h1>
              {copy.intro ? (
                <p
                  className={cn(
                    "m-0 mt-5 max-w-[640px] text-[clamp(16px,1.3vw,18px)] leading-normal text-pretty",
                    SITE_ON_DARK_MUTED,
                    centered && "mx-auto",
                  )}
                >
                  {copy.intro}
                </p>
              ) : null}
              {heroActions ? (
                <div
                  className={cn(
                    "mt-8 flex flex-wrap gap-3",
                    centered && "justify-center",
                  )}
                >
                  {heroActions}
                </div>
              ) : null}
            </div>
            {heroAside ? (
              <div className="min-w-0 flex-[1_1_360px]">{heroAside}</div>
            ) : null}
          </div>
        </section>

        {children}

        {paragraphs.length > 0 ? (
          <section className={cn(SITE_CONTAINER, SITE_SECTION)}>
            <div className="flex max-w-[70ch] flex-col gap-4">
              {paragraphs.map((paragraph, index) => (
                <p key={index} className={cn(SITE_BODY, "whitespace-pre-line")}>
                  {paragraph}
                </p>
              ))}
            </div>
          </section>
        ) : null}

        {band ? (
          <section className={cn(SITE_CONTAINER, SITE_SECTION)}>
            <div className="flex flex-wrap items-center justify-between gap-6 rounded-[28px] bg-home-accent p-[clamp(28px,4.5vw,56px)] text-home-night">
              <div className="min-w-0 flex-[1_1_480px]">
                <h2 className="m-0 text-[clamp(28px,3.4vw,40px)] leading-[1.1] font-bold tracking-[-0.02em] text-balance">
                  {band.title}
                </h2>
                {band.text ? (
                  <p className="m-0 mt-3 text-[17px] leading-normal text-pretty">
                    {band.text}
                  </p>
                ) : null}
              </div>
              <LandingLink
                href={homepageAnchorHref(copy.ctaHref)}
                className={SITE_BUTTON_NIGHT}
              >
                {copy.ctaLabel}
              </LandingLink>
            </div>
          </section>
        ) : null}
      </main>
      <LandingSiteFooter content={footer} onSubpage />
    </div>
  );
}
