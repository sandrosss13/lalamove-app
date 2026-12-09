import "server-only";

import { getTranslations } from "next-intl/server";

import type { FaqItem } from "@/lib/admin/home-page-content";
import type { AppLocale } from "@/i18n/routing";

import type { FaqEntry } from "./faq-filter";

/**
 * The `/faq` categories in page order. `general` is the admin-editable
 * homepage FAQ (Admin → Content → Home page); the rest are this page's own
 * catalog (`faqPage.questions.*`).
 */
export const FAQ_CATEGORY_KEYS = [
  "general",
  "prices",
  "booking",
  "vehicles",
  "drivers",
  "tracking",
  "business",
] as const;

export type FaqCategoryKey = (typeof FAQ_CATEGORY_KEYS)[number];

/** Where a catalog answer's optional `link` label points, per category. */
const CATEGORY_LINK_HREF: Partial<Record<FaqCategoryKey, string>> = {
  vehicles: "/vehicles",
};

type CatalogItem = { question?: unknown; answer?: unknown; link?: unknown };

/** A question normalised for duplicate detection (case, spacing, punctuation). */
function questionKey(question: string): string {
  return question
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/**
 * Every question the page shows, in order: the homepage FAQ items first
 * (category `general`), then the catalog categories. Also what the
 * `FAQPage` structured data is built from, so the two cannot drift.
 */
export async function loadFaqEntries(
  locale: AppLocale,
  generalItems: readonly FaqItem[],
): Promise<{
  entries: FaqEntry[];
  categories: { key: FaqCategoryKey; label: string }[];
}> {
  const t = await getTranslations({ locale, namespace: "faqPage" });
  const entries: FaqEntry[] = [];

  generalItems.forEach((item, index) => {
    if (!isText(item.question) || !isText(item.answer)) return;
    entries.push({
      id: `general-${index}`,
      category: "general",
      question: item.question,
      answer: item.answer,
    });
  });

  // A catalog question the admin's General list already asks is left out,
  // so the page never shows the same question twice.
  const asked = new Set(entries.map((entry) => questionKey(entry.question)));

  for (const category of FAQ_CATEGORY_KEYS) {
    if (category === "general") continue;
    const items = t.raw(`questions.${category}`) as Record<string, CatalogItem>;
    const href = CATEGORY_LINK_HREF[category];

    for (const [key, item] of Object.entries(items ?? {})) {
      if (!isText(item.question) || !isText(item.answer)) continue;
      if (asked.has(questionKey(item.question))) continue;
      entries.push({
        id: `${category}-${key}`,
        category,
        question: item.question,
        answer: item.answer,
        ...(href && isText(item.link)
          ? { link: { label: item.link, href } }
          : {}),
      });
    }
  }

  const categories = FAQ_CATEGORY_KEYS.filter((key) =>
    entries.some((entry) => entry.category === key),
  ).map((key) => ({ key, label: t(`categories.${key}`) }));

  return { entries, categories };
}
