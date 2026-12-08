// Reads through Prisma, so it must never reach a browser bundle.
import "server-only";

import { ContentLocale } from "@prisma/client";
import type { Metadata } from "next";
import { getMessages, getTranslations } from "next-intl/server";

import {
  fromContentLocale,
  toContentLocale,
  type AppLocale,
} from "@/i18n/routing";
import { createMessageLookup } from "@/lib/admin/home-page-content";
import { clientOrigin } from "@/lib/host";
import { prisma } from "@/lib/prisma";
import {
  breadcrumbJsonLd,
  faqPageJsonLd,
  organizationJsonLd,
  websiteJsonLd,
  type JsonLdNode,
} from "@/lib/seo/json-ld";
import { alternatesFor, localeUrl } from "@/lib/seo/urls";
import {
  SITE_PAGE_PATHS,
  SITE_PAGE_SECTION_TYPES,
  defaultSitePageCopy,
  emptySitePageCopy,
  readSitePageCopy,
  resolveSitePageCopy,
  type ResolvedSitePageCopy,
  type SitePageCopy,
  type SitePageKey,
} from "@/lib/site-pages";

/** The stored copy row of one page in one locale, newest first. */
export function findSitePageCopyRow(key: SitePageKey, locale: ContentLocale) {
  return prisma.homePageSection.findFirst({
    where: { type: SITE_PAGE_SECTION_TYPES[key], locale },
    orderBy: { updatedAt: "desc" },
    select: { id: true, content: true, isActive: true },
  });
}

/** The stored (unresolved) copy of one page in one locale. */
export async function loadStoredSitePageCopy(
  key: SitePageKey,
  locale: ContentLocale,
): Promise<SitePageCopy> {
  const row = await findSitePageCopyRow(key, locale);
  return row && row.isActive
    ? readSitePageCopy(key, row.content)
    : emptySitePageCopy();
}

/** A page's catalog defaults in `locale`. */
export async function loadSitePageDefaults(
  key: SitePageKey,
  locale: AppLocale,
): Promise<ResolvedSitePageCopy> {
  const messages = await getMessages({ locale });
  return defaultSitePageCopy(key, createMessageLookup(messages));
}

/** The copy a page renders in `locale`: stored values over the defaults. */
export async function loadSitePageCopy(
  key: SitePageKey,
  locale: AppLocale,
): Promise<ResolvedSitePageCopy> {
  const [stored, defaults] = await Promise.all([
    loadStoredSitePageCopy(key, toContentLocale(locale)),
    loadSitePageDefaults(key, locale),
  ]);
  return resolveSitePageCopy(stored, defaults);
}

/**
 * A site page's metadata. The title is relative — the layout's `"%s | zomo"`
 * template appends the brand; `openGraph` is left to the layout, as on the
 * city and service pages.
 */
export async function sitePageMetadata(
  key: SitePageKey,
  locale: AppLocale,
): Promise<Metadata> {
  const copy = await loadSitePageCopy(key, locale);
  return {
    title: copy.seoTitle,
    description: copy.seoDescription,
    alternates: alternatesFor(clientOrigin(), SITE_PAGE_PATHS[key], locale),
  };
}

/**
 * Organisation and website (shared with `/`), a breadcrumb Home → page, and —
 * when `faq` is given — a `FAQPage` built from exactly the Q&As the page
 * renders.
 */
export async function sitePageJsonLd(
  key: SitePageKey,
  locale: AppLocale,
  heading: string,
  faq?: ReadonlyArray<{ question: string; answer: string }>,
): Promise<JsonLdNode> {
  const origin = clientOrigin();
  const pageUrl = localeUrl(origin, locale, SITE_PAGE_PATHS[key]);
  const [tSeo, tShared] = await Promise.all([
    getTranslations({ locale, namespace: "common.seo" }),
    getTranslations({ locale, namespace: "cityLanding.shared" }),
  ]);

  return {
    "@context": "https://schema.org",
    "@graph": [
      organizationJsonLd(origin, tSeo("home.description")),
      websiteJsonLd(origin, locale),
      breadcrumbJsonLd([
        {
          name: tShared("breadcrumbHome"),
          url: localeUrl(origin, locale, "/"),
        },
        { name: heading, url: pageUrl },
      ]),
      ...(faq && faq.length > 0 ? [faqPageJsonLd(pageUrl, faq)] : []),
    ],
  };
}

const CONTENT_LOCALES = Object.values(ContentLocale);

/** One page's copy as the admin editor needs it, per locale. */
export type AdminSitePageCopyEntry = {
  /** What is stored; `""` / `null` mean "use the default". */
  stored: Record<ContentLocale, SitePageCopy>;
  /** The catalog defaults, shown as placeholders and "reset" values. */
  defaults: Record<ContentLocale, ResolvedSitePageCopy>;
};

export type AdminSitePagesResponse = {
  pages: Record<SitePageKey, AdminSitePageCopyEntry>;
};

/** One page's stored copy and defaults in every locale. */
export async function readSitePageEntry(
  key: SitePageKey,
): Promise<AdminSitePageCopyEntry> {
  const [stored, defaults] = await Promise.all([
    Promise.all(
      CONTENT_LOCALES.map((locale) => loadStoredSitePageCopy(key, locale)),
    ),
    Promise.all(
      CONTENT_LOCALES.map((locale) =>
        loadSitePageDefaults(key, fromContentLocale(locale) ?? "ka"),
      ),
    ),
  ]);

  return {
    stored: Object.fromEntries(
      CONTENT_LOCALES.map((locale, index) => [locale, stored[index]]),
    ) as Record<ContentLocale, SitePageCopy>,
    defaults: Object.fromEntries(
      CONTENT_LOCALES.map((locale, index) => [locale, defaults[index]]),
    ) as Record<ContentLocale, ResolvedSitePageCopy>,
  };
}
