import {
  HOME_CARD,
  HOME_CONTAINER,
} from "@/components/landing/landing-home-styles";
import { LandingFaqAccordion } from "@/components/landing/landing-faq-accordion";
import { LandingLink } from "@/components/landing/landing-link";
import { homepageAnchorHref } from "@/lib/admin/home-page-content";
import { LandingStepsPanel } from "@/components/landing/landing-steps-panel";
import { SITE_PAGE_CTA } from "@/components/site-pages/site-page-shell";
import {
  bodyParagraphs,
  hasCta,
  type ResolvedSitePageCopy,
} from "@/lib/site-pages";
import { cn } from "@/lib/utils";

const SUBHEADING =
  "m-0 mb-5 text-[clamp(22px,2.4vw,30px)] leading-tight font-semibold tracking-[-0.03em]";

const SECTION = cn(HOME_CONTAINER, "pt-[clamp(40px,5vw,72px)]");

/**
 * The `/drivers` page body, all of it page copy (Admin → Content → Site
 * pages → Drivers): why drive with zomo, what you need, how to join (the
 * homepage's step layout), how payouts work, and a driver FAQ. A section
 * whose list is empty (an editor removed every entry) is left out.
 */
export function DriversPageBody({ copy }: { copy: ResolvedSitePageCopy }) {
  const earnings = bodyParagraphs(copy.earningsBody);

  return (
    <>
      {hasCta(copy.ctaLabel, copy.ctaHref) ? (
        <div className={cn(HOME_CONTAINER, "pt-6")}>
          <LandingLink
            href={homepageAnchorHref(copy.ctaHref)}
            className={SITE_PAGE_CTA}
          >
            {copy.ctaLabel}
          </LandingLink>
        </div>
      ) : null}

      {copy.why.length > 0 ? (
        <section className={SECTION} aria-labelledby="drivers-why">
          <h2 id="drivers-why" className={SUBHEADING}>
            {copy.whyTitle}
          </h2>
          <ul className="m-0 grid list-none gap-4 p-0 [grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))]">
            {copy.why.map((item, index) => (
              <li
                key={`${index}-${item.title}`}
                className={cn(HOME_CARD, "px-[22px] py-5")}
              >
                <h3 className="m-0 mb-2 text-[17px] font-semibold tracking-[-0.02em]">
                  {item.title}
                </h3>
                {item.body ? (
                  <p className="m-0 text-[14.5px] leading-[1.6] text-pretty text-home-muted">
                    {item.body}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {copy.requirements.length > 0 ? (
        <section className={SECTION} aria-labelledby="drivers-requirements">
          <h2 id="drivers-requirements" className={SUBHEADING}>
            {copy.requirementsTitle}
          </h2>
          <ul className={cn(HOME_CARD, "m-0 flex list-none flex-col p-0")}>
            {copy.requirements.map((requirement, index) => (
              <li
                key={`${index}-${requirement}`}
                className="flex gap-3 border-b border-home-line px-[22px] py-4 text-[15px] leading-normal last:border-b-0"
              >
                <span
                  aria-hidden="true"
                  className="font-semibold text-home-accent-ink"
                >
                  ✓
                </span>
                <span>{requirement}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {copy.steps.length > 0 ? (
        <LandingStepsPanel
          content={{ eyebrow: "", heading: copy.stepsTitle, steps: copy.steps }}
        />
      ) : null}

      {earnings.length > 0 ? (
        <section className={SECTION} aria-labelledby="drivers-earnings">
          <h2 id="drivers-earnings" className={SUBHEADING}>
            {copy.earningsTitle}
          </h2>
          <div className="flex max-w-[70ch] flex-col gap-4">
            {earnings.map((paragraph, index) => (
              <p
                key={index}
                className="m-0 text-[16px] leading-[1.7] text-pretty text-home-muted"
              >
                {paragraph}
              </p>
            ))}
          </div>
        </section>
      ) : null}

      {copy.faq.length > 0 ? (
        <LandingFaqAccordion
          content={{
            eyebrow: "",
            heading: copy.faqTitle,
            intro: "",
            items: copy.faq,
          }}
        />
      ) : null}
    </>
  );
}
