/**
 * The city list the `/coverage` map and search show: the homepage coverage
 * section's admin-authored cities first, then every city landing page not
 * already among them. Pure (no React, no i18n runtime) so a spec can load it.
 */

import { georgiaMapPoint, type MapPoint } from "@/lib/georgia-map";

/** A city the catalog knows, with its names in every language. */
export type KnownCity = {
  /** `cities.georgianCities` key, e.g. `"tbilisi"`. */
  key: string;
  /** Name in the reader's language. */
  name: string;
  /** Its names in every locale (used to match authored names and for search). */
  names: readonly string[];
};

/** One admin-authored coverage city (`context.shared.coverage.cities`). */
export type AuthoredCoverageCity = {
  name: string;
  tier?: string;
  /** Already resolved (`homepageAnchorHref`), or empty for none. */
  href?: string;
};

export type CoverageMapCity = {
  /** Stable id: the catalog key when matched, else `custom-<index>`. */
  id: string;
  name: string;
  /** Lower-cased names to search by (every language known). */
  search: string[];
  /** Where the city links: the authored href, else its city landing page. */
  href?: string;
  /** Whether it has a city landing page. */
  hasPage: boolean;
  /** The authored tier ("Citywide", …), if any. */
  tier?: string;
  /** Map position, or `null` when its coordinates are unknown. */
  point: MapPoint | null;
};

export function normalizeCityName(name: string): string {
  return name.trim().toLowerCase();
}

export function buildCoverageCities({
  authored,
  known,
  landingPages,
}: {
  authored: readonly AuthoredCoverageCity[];
  known: readonly KnownCity[];
  /** Catalog key → city landing page path. */
  landingPages: ReadonlyMap<string, string>;
}): CoverageMapCity[] {
  const byName = new Map<string, KnownCity>();
  for (const city of known) {
    for (const name of city.names) {
      byName.set(normalizeCityName(name), city);
    }
  }
  const byKey = new Map(known.map((city) => [city.key, city]));

  const seen = new Set<string>();
  const result: CoverageMapCity[] = [];

  authored.forEach((city, index) => {
    const name = city.name.trim();
    if (!name) return;
    const match = byName.get(normalizeCityName(name));
    if (match && seen.has(match.key)) return;
    if (match) seen.add(match.key);

    const page = match ? landingPages.get(match.key) : undefined;
    result.push({
      id: match ? match.key : `custom-${index}`,
      name,
      search: unique([name, ...(match?.names ?? [])].map(normalizeCityName)),
      href: city.href?.trim() ? city.href.trim() : page,
      hasPage: page !== undefined,
      tier: city.tier?.trim() || undefined,
      point: match ? georgiaMapPoint(match.key) : null,
    });
  });

  for (const [key, href] of landingPages) {
    if (seen.has(key)) continue;
    const match = byKey.get(key);
    if (!match) continue;
    seen.add(key);
    result.push({
      id: key,
      name: match.name,
      search: unique(match.names.map(normalizeCityName)),
      href,
      hasPage: true,
      point: georgiaMapPoint(key),
    });
  }

  return result;
}

/** The cities whose search names contain the query (all when blank). */
export function filterCoverageCities(
  cities: readonly CoverageMapCity[],
  query: string,
): CoverageMapCity[] {
  const needle = normalizeCityName(query);
  if (!needle) return [...cities];
  return cities.filter((city) =>
    city.search.some((name) => name.includes(needle)),
  );
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}
