import type { Metadata } from "next";

import { LandingStepsPanel } from "@/components/landing/landing-steps-panel";
import { SitePageShell } from "@/components/site-pages/site-page-shell";
import { resolveRouteLocale, type LocaleRouteParams } from "@/i18n/server";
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
  return sitePageMetadata("how_it_works", await resolveRouteLocale(params));
}

/**
 * `/{locale}/how-it-works` — the full version of the homepage's How it works
 * section. The steps are the homepage section's own content (edited once,
 * under Home page or Site pages); the heading, intro, extra paragraphs and
 * call to action are this page's copy.
 */
export default async function HowItWorksRoute({
  params,
}: {
  params: LocaleRouteParams;
}) {
  const locale = await resolveRouteLocale(params);
  const [copy, context] = await Promise.all([
    loadSitePageCopy("how_it_works", locale),
    loadSitePageContext(locale),
  ]);
  const jsonLd = await sitePageJsonLd("how_it_works", locale, copy.heading);
  const content = context.shared.how_it_works;

  return (
    <>
      <JsonLd data={jsonLd} />
      <SitePageShell pageKey="how_it_works" nav={context.nav} footer={context.footer} copy={copy}>
        <LandingStepsPanel content={content} />
      </SitePageShell>
    </>
  );
}
