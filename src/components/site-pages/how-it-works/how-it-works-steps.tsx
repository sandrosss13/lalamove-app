import {
  HowItWorksIcon,
  type HowItWorksIconName,
} from "@/components/site-pages/how-it-works/how-it-works-icons";
import {
  SITE_CONTAINER,
  SITE_CARD_BODY,
} from "@/components/site-pages/site-page-styles";
import type { HowItWorksContent } from "@/lib/admin/home-page-content";
import { cn } from "@/lib/utils";

/** One icon per position; a fifth or later step reuses them in order. */
const STEP_ICONS = [
  "pin",
  "truck",
  "tag",
  "eye",
] as const satisfies readonly HowItWorksIconName[];

/**
 * The numbered step cards that pull up over the hero (`-mt-12`; the shell's
 * `overlapNext` leaves room for it). The steps are the homepage's admin-edited
 * How it works steps (`context.shared.how_it_works`); the number is the
 * position, not a field. Renders nothing without steps.
 */
export function HowItWorksSteps({
  content,
  label,
}: {
  content: HowItWorksContent;
  label: string;
}) {
  if (content.steps.length === 0) {
    return null;
  }

  return (
    <section
      className={cn(SITE_CONTAINER, "relative -mt-12")}
      aria-label={label}
    >
      <ol className="m-0 grid list-none gap-4 p-0 [grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr))]">
        {content.steps.map((step, index) => (
          <li
            key={`${index}-${step.title}`}
            className="flex min-h-[230px] flex-col gap-3.5 rounded-[20px] bg-home-surface p-7 shadow-home-card"
          >
            <div className="flex items-center justify-between">
              <span className="font-price text-[15px] text-home-accent-ink">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="grid size-11 place-items-center rounded-xl bg-home-chip text-home-ink">
                <HowItWorksIcon
                  name={STEP_ICONS[index % STEP_ICONS.length] ?? "pin"}
                />
              </span>
            </div>
            <h2 className="m-0 text-[22px] leading-[1.2] font-semibold tracking-[-0.01em]">
              {step.title}
            </h2>
            {step.body ? <p className={SITE_CARD_BODY}>{step.body}</p> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
