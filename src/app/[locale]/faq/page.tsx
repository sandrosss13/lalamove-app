import type { Metadata } from "next";

import { FaqBrowser } from "@/components/site-pages/faq/faq-browser";
import { FaqClosingCards } from "@/components/site-pages/faq/faq-closing-cards";
import { loadFaqEntries } from "@/components/site-pages/faq/faq-entries";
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
  return sitePageMetadata("faq", await resolveRouteLocale(params));
}

/**
 * `/{locale}/faq` — every question and answer, searchable and grouped by
 * category. "General" is the homepage FAQ section's content (add, remove and
 * reorder them under Home page or Site pages); the other categories are this
 * page's catalog (`faqPage.questions`). `FAQPage` structured data is built
 * from exactly the entries rendered.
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
  const { entries, categories } = await loadFaqEntries(
    locale,
    context.shared.faq.items,
  );
  const jsonLd = await sitePageJsonLd(
    "faq",
    locale,
    copy.heading,
    entries.map(({ question, answer }) => ({ question, answer })),
  );

  return (
    <>
      <JsonLd data={jsonLd} />
      <SitePageShell
        pageKey="faq"
        heroAlign="center"
        nav={context.nav}
        footer={context.footer}
        copy={copy}
      >
        <FaqBrowser entries={entries} categories={categories} />
        <FaqClosingCards locale={locale} />
      </SitePageShell>
    </>
  );
}
