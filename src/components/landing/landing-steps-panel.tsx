import {
  HOME_CONTAINER,
  HOME_SECTION_HEADING,
  HOME_SECTION_SPACING,
} from "@/components/landing/landing-home-styles";
import { LandingLink } from "@/components/landing/landing-link";
import { type HowItWorksContent } from "@/lib/admin/home-page-content";
import { cn } from "@/lib/utils";

/**
 * The v4 "How it works" panel: a near-black rounded block in light (per the
 * design) that becomes the surface grey in dark via `--home-panel` — a `#08090a`
 * slab on the grey dark page read as a hole, not a panel — with the heading and a row of numbered steps. The number is the
 * step's position, not authored. Renders nothing without steps.
 */
export function LandingStepsPanel({
  content,
  seeMore,
}: {
  content: HowItWorksContent;
  /** Link to this section's full page; the homepage passes it, the page itself does not. */
  seeMore?: { label: string; href: string };
}) {
  if (content.steps.length === 0) {
    return null;
  }

  return (
    <section
      id="how"
      className={cn(HOME_CONTAINER, HOME_SECTION_SPACING, "scroll-mt-28")}
    >
      <div
        data-reveal
        className="rounded-3xl bg-home-panel p-[clamp(32px,4.5vw,60px)] text-home-on-night"
      >
        <h2 className={cn(HOME_SECTION_HEADING, "mb-[clamp(28px,3.5vw,44px)]")}>
          {content.heading}
        </h2>
        <ol className="m-0 grid list-none gap-[clamp(20px,2.5vw,32px)] p-0 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]">
          {content.steps.map((step, index) => (
            <li
              key={`${index}-${step.title}`}
              className="border-t-2 border-home-on-night/16 pt-5"
            >
              <p className="m-0 mb-3.5 font-price text-[13px] tracking-[0.1em] text-home-accent">
                {String(index + 1).padStart(2, "0")}
              </p>
              <h3 className="m-0 mb-2 text-[19px] font-semibold tracking-[-0.02em]">
                {step.title}
              </h3>
              <p className="m-0 text-[14.5px] leading-[1.6] text-pretty text-home-on-night/60">
                {step.body}
              </p>
            </li>
          ))}
        </ol>
        {seeMore ? (
          <LandingLink
            href={seeMore.href}
            className="mt-[clamp(24px,3vw,36px)] inline-block text-[14.5px] font-semibold text-home-accent transition-colors hover:text-home-on-night"
          >
            {seeMore.label} →
          </LandingLink>
        ) : null}
      </div>
    </section>
  );
}
