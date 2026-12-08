import { LandingLink } from "@/components/landing/landing-link";
import {
  SITE_BODY,
  SITE_CARD_BODY,
  SITE_CONTAINER,
  SITE_H2,
  SITE_SECTION,
} from "@/components/site-pages/site-page-styles";
import { cn } from "@/lib/utils";

export type CityPageTile = {
  href: string;
  name: string;
  /** Small orange line above the name (region, "Capital"); omitted when unknown. */
  tag?: string;
  /** "Cargo delivery in <city>". */
  linkText: string;
};

/** "City pages": a dark tile per city landing page. */
export function CoverageCityPages({
  title,
  intro,
  tiles,
}: {
  title: string;
  intro: string;
  tiles: CityPageTile[];
}) {
  if (tiles.length === 0) return null;

  return (
    <section
      className={cn(SITE_CONTAINER, SITE_SECTION)}
      aria-labelledby="city-pages-heading"
    >
      <h2 id="city-pages-heading" className={SITE_H2}>
        {title}
      </h2>
      <p className={cn(SITE_BODY, "mt-2 mb-7 max-w-[60ch]")}>{intro}</p>
      <ul className="m-0 grid list-none gap-4 p-0 [grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr))]">
        {tiles.map((tile) => (
          <li key={tile.href}>
            <LandingLink
              href={tile.href}
              className="flex h-full min-h-[180px] flex-col justify-between gap-6 rounded-[22px] bg-home-night p-7 text-home-on-night no-underline transition-transform hover:-translate-y-0.5"
            >
              <span className="text-[13px] font-semibold text-home-accent">
                {tile.tag ?? ""}
              </span>
              <span>
                <span className="block text-[30px] leading-tight font-bold tracking-[-0.02em]">
                  {tile.name}
                </span>
                <span className="mt-1.5 block text-[14px] text-[#a9aaa5]">
                  {tile.linkText} →
                </span>
              </span>
            </LandingLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The "Within a city" / "Between cities" pair. */
export function CoverageRouteKinds({
  cards,
}: {
  cards: { title: string; text: string }[];
}) {
  return (
    <section className={cn(SITE_CONTAINER, SITE_SECTION)}>
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))]">
        {cards.map((card) => (
          <div key={card.title} className="rounded-[22px] bg-home-surface p-8">
            <h3 className="m-0 text-[22px] leading-tight font-semibold">
              {card.title}
            </h3>
            <p className={cn(SITE_CARD_BODY, "mt-2.5 leading-[1.6]")}>
              {card.text}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
