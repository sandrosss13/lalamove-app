"use client";

import { useId, useState } from "react";

import { LandingLink } from "@/components/landing/landing-link";
import {
  SITE_CARD_BODY,
  SITE_CONTAINER,
  SITE_SECTION,
} from "@/components/site-pages/site-page-styles";
import {
  filterCoverageCities,
  type CoverageMapCity,
} from "@/components/site-pages/coverage/coverage-cities";
import {
  GEORGIA_MAP_HEIGHT,
  GEORGIA_MAP_WIDTH,
  GEORGIA_OUTLINE_PATH,
} from "@/lib/georgia-map";
import { cn } from "@/lib/utils";

export type CoverageExplorerLabels = {
  mapTitle: string;
  mapAria: string;
  legendCityPage: string;
  legendSelected: string;
  mapCaption: string;
  searchLabel: string;
  searchPlaceholder: string;
  cityPageNote: string;
  openCityPage: string;
  noMatches: string;
  /** Text before the support email link. */
  notListed: string;
  /** Text after the support email link. */
  notListedAfter: string;
};

const CARD = "rounded-[28px] bg-home-surface p-[clamp(20px,3vw,32px)]";

/**
 * "Where we operate": a map of Georgia with a pin per located city beside a
 * searchable city list. Picking a city in either place selects it in both.
 */
export function CoverageExplorer({
  cities,
  labels,
  supportEmail,
}: {
  cities: CoverageMapCity[];
  labels: CoverageExplorerLabels;
  supportEmail: string;
}) {
  const searchId = useId();
  const headingId = useId();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(
    () => (cities.find((city) => city.hasPage) ?? cities[0])?.id ?? null,
  );

  const shown = filterCoverageCities(cities, query);
  const selected = cities.find((city) => city.id === selectedId) ?? null;
  const pinned = cities.filter((city) => city.point);
  // Draw the selected pin last so it sits on top of its neighbours.
  pinned.sort(
    (a, b) =>
      Number(a.id === selectedId) - Number(b.id === selectedId) ||
      Number(a.hasPage) - Number(b.hasPage),
  );

  return (
    <section
      className={cn(SITE_CONTAINER, SITE_SECTION)}
      aria-labelledby={headingId}
    >
      <div className="flex flex-wrap gap-6">
        <div className={cn(CARD, "flex min-w-0 flex-[2_1_620px] flex-col gap-4")}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2
              id={headingId}
              className="m-0 text-[clamp(24px,2.4vw,28px)] leading-tight font-bold tracking-[-0.01em]"
            >
              {labels.mapTitle}
            </h2>
            <div className="flex gap-4 text-[13px] text-home-muted">
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="size-3 rounded-full bg-home-ink" />
                {labels.legendCityPage}
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="size-3 rounded-full bg-home-accent" />
                {labels.legendSelected}
              </span>
            </div>
          </div>

          <div
            role="group"
            aria-label={labels.mapAria}
            className="relative w-full overflow-hidden rounded-[20px] bg-home-page"
            style={{ aspectRatio: `${GEORGIA_MAP_WIDTH} / ${GEORGIA_MAP_HEIGHT}` }}
          >
            <svg
              viewBox={`0 0 ${GEORGIA_MAP_WIDTH} ${GEORGIA_MAP_HEIGHT}`}
              preserveAspectRatio="none"
              className="absolute inset-0 size-full"
              aria-hidden="true"
            >
              <path
                d={GEORGIA_OUTLINE_PATH}
                className="fill-home-slot stroke-home-line"
                strokeWidth={2}
                strokeLinejoin="round"
              />
            </svg>
            {pinned.map((city) => {
              const isSelected = city.id === selectedId;
              const showLabel = isSelected || city.hasPage;
              return (
                <button
                  key={city.id}
                  type="button"
                  onClick={() => setSelectedId(city.id)}
                  aria-label={city.name}
                  aria-pressed={isSelected}
                  className={cn(
                    "absolute flex min-h-11 min-w-11 -translate-x-1/2 -translate-y-1/2 cursor-pointer flex-col items-center justify-center gap-1 border-0 bg-transparent p-0",
                    "rounded-full focus-visible:outline-2 focus-visible:outline-home-accent",
                    isSelected ? "z-20" : city.hasPage ? "z-10" : "z-0",
                  )}
                  style={{
                    left: `${(city.point!.x / GEORGIA_MAP_WIDTH) * 100}%`,
                    top: `${(city.point!.y / GEORGIA_MAP_HEIGHT) * 100}%`,
                  }}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "rounded-full border-[3px] border-home-surface shadow-[0_2px_6px_rgba(8,9,10,0.3)]",
                      isSelected
                        ? "size-5 bg-home-accent"
                        : city.hasPage
                          ? "size-3.5 bg-home-ink"
                          : "size-2.5 bg-home-muted",
                    )}
                  />
                  {showLabel ? (
                    <span
                      aria-hidden="true"
                      className="absolute top-[calc(50%+14px)] rounded-md bg-home-surface px-1.5 py-0.5 text-[12px] font-semibold whitespace-nowrap text-home-ink max-sm:hidden"
                    >
                      {city.name}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <p className="m-0 text-[13px] text-home-muted" aria-live="polite">
            {selected ? (
              <>
                <span className="font-semibold text-home-ink">{selected.name}</span>
                {selected.href ? (
                  <>
                    {" · "}
                    <LandingLink
                      href={selected.href}
                      className="font-semibold text-home-accent-ink hover:text-home-ink"
                    >
                      {labels.openCityPage} →
                    </LandingLink>
                  </>
                ) : null}
              </>
            ) : (
              labels.mapCaption
            )}
          </p>
        </div>

        <div className={cn(CARD, "flex min-w-0 flex-[1_1_340px] flex-col gap-4")}>
          <label htmlFor={searchId} className="text-[20px] font-semibold">
            {labels.searchLabel}
          </label>
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={labels.searchPlaceholder}
            autoComplete="off"
            className="min-h-12 rounded-xl border border-home-line bg-home-field p-3.5 text-[15px] text-home-ink placeholder:text-home-muted focus:border-home-accent focus:outline-none"
          />
          {shown.length > 0 ? (
            <ul className="m-0 flex max-h-[320px] list-none flex-col overflow-y-auto p-0">
              {shown.map((city) => {
                const isSelected = city.id === selectedId;
                const note = city.hasPage ? labels.cityPageNote : city.tier;
                return (
                  <li key={city.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(city.id)}
                      aria-pressed={isSelected}
                      className={cn(
                        "flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 border-0 border-b border-home-line px-2.5 py-3.5 text-left text-[15px] text-home-ink transition-colors",
                        isSelected
                          ? "bg-home-accent/15"
                          : "bg-transparent hover:bg-home-chip",
                      )}
                    >
                      <span className="font-semibold">{city.name}</span>
                      {note ? (
                        <span className="text-[13px] text-home-muted">{note}</span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={SITE_CARD_BODY}>{labels.noMatches}</p>
          )}
          <p className="m-0 mt-auto text-[14px] leading-[1.5] text-home-muted">
            {labels.notListed}{" "}
            <a
              href={`mailto:${supportEmail}`}
              className="font-semibold text-home-accent-ink hover:text-home-ink"
            >
              {supportEmail}
            </a>
            {labels.notListedAfter ? ` ${labels.notListedAfter}` : null}
          </p>
        </div>
      </div>
    </section>
  );
}
