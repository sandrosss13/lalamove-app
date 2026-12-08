import type { ReactNode } from "react";

import {
  HOME_CONTAINER,
  HOME_SECTION_HEADING,
  HOME_SECTION_INTRO,
  HOME_SECTION_SPACING,
} from "@/components/landing/landing-home-styles";
import { LandingLink } from "@/components/landing/landing-link";
import { homepageAnchorHref } from "@/lib/admin/home-page-content";
import { LandingScrollReveal } from "@/components/landing/landing-scroll-reveal";
import { LandingSiteFooter } from "@/components/landing/landing-site-footer";
import { LandingSiteHeader } from "@/components/landing/landing-site-header";
import type { FooterContent, NavContent } from "@/lib/admin/home-page-content";
import {
  bodyParagraphs,
  hasCta,
  type ResolvedSitePageCopy,
  type SitePageKey,
} from "@/lib/site-pages";
import { cn } from "@/lib/utils";

/** The filled call-to-action button the site pages end on. */
export const SITE_PAGE_CTA =
  "inline-flex items-center justify-center rounded-full bg-home-accent px-[22px] py-3 text-[15px] font-semibold text-home-night transition-colors hover:bg-home-accent-hover";

/**
 * The frame every site page (`/how-it-works`, `/drivers`, `/vehicles`,
 * `/coverage`, `/faq`) renders in: the homepage's own utility bar, sticky
 * header and footer and its light/dark tokens (hiding the root layout's
 * global header the way `LandingPage` does), an `h1` with the page intro, the
 * page's own body, then the admin-authored extra paragraphs and call to
 * action.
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
  nav,
  footer,
  copy,
  children,
}: SitePageShellProps) {
  const paragraphs = bodyParagraphs(copy.body);
  const showCta = hasCta(copy.ctaLabel, copy.ctaHref);

  return (
    <div
      data-landing-page=""
      data-home-page=""
      data-hide-site-header=""
      className="flex min-h-screen flex-col overflow-x-clip bg-home-page font-body text-home-ink antialiased"
    >
      <LandingScrollReveal />
      <LandingSiteHeader content={nav} onSubpage />
      <main className="flex-1 pb-[clamp(56px,7vw,96px)]">
        <header className={cn(HOME_CONTAINER, HOME_SECTION_SPACING)}>
          <h1
            className={cn(
              HOME_SECTION_HEADING,
              "mb-3 text-[clamp(32px,4.4vw,56px)] leading-[1.05]",
            )}
          >
            {copy.heading}
          </h1>
          {copy.intro ? (
            <p className={cn(HOME_SECTION_INTRO, "max-w-[64ch] text-[17px]")}>
              {copy.intro}
            </p>
          ) : null}
        </header>

        {children}

        {paragraphs.length > 0 || showCta ? (
          <section className={cn(HOME_CONTAINER, "pt-[clamp(40px,5vw,72px)]")}>
            <div className="flex max-w-[70ch] flex-col gap-4">
              {paragraphs.map((paragraph, index) => (
                <p
                  key={index}
                  className="m-0 text-[16px] leading-[1.7] text-pretty whitespace-pre-line text-home-muted"
                >
                  {paragraph}
                </p>
              ))}
              {showCta ? (
                <div className="pt-2">
                  <LandingLink
                    href={homepageAnchorHref(copy.ctaHref)}
                    className={SITE_PAGE_CTA}
                  >
                    {copy.ctaLabel}
                  </LandingLink>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}
      </main>
      <LandingSiteFooter content={footer} onSubpage />
    </div>
  );
}
