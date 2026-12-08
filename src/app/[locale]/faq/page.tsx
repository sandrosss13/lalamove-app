import type { Metadata } from "next";

import { LandingFaqAccordion } from "@/components/landing/landing-faq-accordion";
import { SitePageShell } from "@/components/site-pages/site-page-shell";
import { resolveRouteLocale, type LocaleRouteParams } from "@/i18n/server";
import { homepageAnchorHref } from "@/lib/admin/home-page-content";
import { loadSitePageContext } from "@/lib/admin/home-page-data";
import { JsonLd } from "@/lib/seo/json-ld";
import {
  loadSitePageCopy,
  sitePageJsonLd,
  sitePageMetadata,
} from "@/lib/site-pages-data";

/** Same bounded-staleness window as `/`; admin edits revalidate at once. */
export const revalidate = 60;

export async function generateMetadata({
  params,
}: {
  params: LocaleRouteParams;
}): Promise<Metadata> {
  return sitePageMetadata("faq", await resolveRouteLocale(params));
}

/**
 * `/{locale}/faq` — every question and answer. The Q&As are the homepage FAQ
 * section's content (add, remove and reorder them under Home page or Site
 * pages); `FAQPage` structured data is built from exactly the items rendered.
 */
export default async function FaqRoute({
  params,
}: {
  params: LocaleRouteParams;
}) {
  const locale = await resolveRouteLocale(params);
  const [copy, context] = await Promise.all([
    loadSitePageCopy("faq", locale),
    loadSitePageContext(locale),
  ]);
  const faq = context.shared.faq;
  const jsonLd = await sitePageJsonLd("faq", locale, copy.heading, faq.items);

  return (
    <>
      <JsonLd data={jsonLd} />
      <SitePageShell pageKey="faq" nav={context.nav} footer={context.footer} copy={copy}>
        <LandingFaqAccordion
          content={{
            ...faq,
            supportLinkHref: faq.supportLinkHref
              ? homepageAnchorHref(faq.supportLinkHref)
              : faq.supportLinkHref,
          }}
        />
      </SitePageShell>
    </>
  );
}
