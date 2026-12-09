/**
 * The `/faq` search and category filter: pure functions over plain objects,
 * so `tests/faq-page-filter.spec.ts` can run them without a browser.
 */

/** One question as the page renders it. */
export type FaqEntry = {
  /** Stable within the page: `${category}-${index}`. */
  id: string;
  /** Category key (`general`, `prices`, …). */
  category: string;
  question: string;
  answer: string;
  /** An optional link under the answer (e.g. to `/vehicles`). */
  link?: { label: string; href: string };
};

/** The category nav's "every category" choice. */
export const ALL_CATEGORIES = "all";

/** With a search running, results up to this many all open at once. */
export const OPEN_ALL_MAX = 3;

/** The query's words, lower-cased; blank input means no search. */
export function searchTerms(query: string): string[] {
  return query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
}

/** Whether every search word appears in the question or its answer. */
export function entryMatches(
  entry: FaqEntry,
  terms: readonly string[],
): boolean {
  if (terms.length === 0) return true;
  const haystack = `${entry.question} ${entry.answer}`.toLocaleLowerCase();
  return terms.every((term) => haystack.includes(term));
}

export type FaqFilterResult = {
  /** Every entry matching the search, in page order (all categories). */
  matches: FaqEntry[];
  /** `matches` narrowed to the chosen category: what the list shows. */
  visible: FaqEntry[];
  /** How many matches each category holds, plus `all`. */
  counts: Record<string, number>;
  /** Whether a search is running (a non-blank query). */
  searching: boolean;
};

/**
 * Applies the search box and the category nav. Counts follow the search, so
 * the nav says how many results each category would show.
 */
export function filterFaq(
  entries: readonly FaqEntry[],
  query: string,
  category: string,
): FaqFilterResult {
  const terms = searchTerms(query);
  const matches = entries.filter((entry) => entryMatches(entry, terms));
  const visible =
    category === ALL_CATEGORIES
      ? matches
      : matches.filter((entry) => entry.category === category);
  const counts: Record<string, number> = { [ALL_CATEGORIES]: matches.length };
  for (const entry of matches) {
    counts[entry.category] = (counts[entry.category] ?? 0) + 1;
  }

  return { matches, visible, counts, searching: terms.length > 0 };
}

/**
 * Whether an item's answer is shown: the one the reader opened, or — while
 * searching with only a few results — all of them.
 */
export function isEntryOpen(
  entry: FaqEntry,
  openId: string | null,
  result: Pick<FaqFilterResult, "visible" | "searching">,
): boolean {
  return (
    entry.id === openId ||
    (result.searching && result.visible.length <= OPEN_ALL_MAX)
  );
}
