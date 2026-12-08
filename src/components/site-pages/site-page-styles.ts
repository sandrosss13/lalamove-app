/**
 * Class strings for the designed site pages (`/how-it-works`, `/vehicles`,
 * `/drivers`, `/coverage`, `/faq`). Design reference: the "zomo site pages —
 * design templates" canvas. Built on the homepage's `home-*` tokens so light
 * and dark themes both work; the night hero, dark panels and the orange band
 * use the fixed `home-night` / `home-accent` colours.
 */

/** The content column (wider gutter than the homepage's 1280px column). */
export const SITE_CONTAINER =
  "mx-auto w-full max-w-[1280px] px-[clamp(20px,4vw,40px)]";

/** Space above a page section. */
export const SITE_SECTION = "pt-[clamp(64px,8vw,112px)]";

/** Small orange caps label above a section heading. */
export const SITE_EYEBROW =
  "m-0 mb-3 text-[13px] font-semibold tracking-[0.08em] uppercase text-home-accent-ink";

/** The same label on a dark panel. */
export const SITE_EYEBROW_ON_DARK =
  "m-0 mb-3 text-[13px] font-semibold tracking-[0.08em] uppercase text-home-accent";

/** Section `h2`. */
export const SITE_H2 =
  "m-0 text-[clamp(30px,3.6vw,44px)] leading-[1.08] font-bold tracking-[-0.02em] text-balance";

/** Card `h3`. */
export const SITE_H3 = "m-0 text-[20px] leading-tight font-semibold";

/** Muted body paragraph. */
export const SITE_BODY =
  "m-0 text-[17px] leading-[1.6] text-pretty text-home-muted";

/** Muted small paragraph inside cards. */
export const SITE_CARD_BODY =
  "m-0 text-[15px] leading-[1.55] text-pretty text-home-muted";

/** White (dark-grey in dark mode) rounded card. */
export const SITE_CARD = "rounded-[20px] bg-home-surface p-7";

/** Night panel (stays dark in both themes). */
export const SITE_DARK_PANEL =
  "rounded-[28px] bg-home-night p-[clamp(28px,4.5vw,56px)] text-home-on-night";

/** Muted text on a night panel. */
export const SITE_ON_DARK_MUTED = "text-[#cfcfcb]";

/** 44px rounded icon tile with an orange-ink stroke icon inside. */
export const SITE_ICON_TILE =
  "grid size-11 shrink-0 place-items-center rounded-xl bg-home-accent/15 text-home-accent-ink";

/** Pill button, orange. */
export const SITE_BUTTON_ACCENT =
  "inline-flex min-h-12 items-center justify-center rounded-full bg-home-accent px-7 py-3.5 text-[16px] font-semibold text-home-night transition-colors hover:bg-home-accent-hover";

/** Pill button, night (inverts in dark mode via the btn tokens). */
export const SITE_BUTTON_DARK =
  "inline-flex min-h-12 items-center justify-center rounded-full bg-home-btn-bg px-7 py-3.5 text-[16px] font-semibold text-home-btn-fg transition-opacity hover:opacity-90";

/** Outline pill button for use on a night background. */
export const SITE_BUTTON_OUTLINE_ON_DARK =
  "inline-flex min-h-12 items-center justify-center rounded-full border border-[#3a3d40] px-6 py-3 text-[15px] text-home-on-night transition-colors hover:border-home-on-night";

/** Orange bullet dot for feature lists. */
export const SITE_DOT = "size-2 shrink-0 rounded-full bg-home-accent";

/** Responsive auto-fit card grid. */
export const SITE_GRID =
  "grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr))]";

/** Subtler text on a night panel (breadcrumb, captions). */
export const SITE_ON_DARK_SUBTLE = "text-[#a9aaa5]";

/** Large night pill button, for use on the orange band. */
export const SITE_BUTTON_NIGHT =
  "inline-flex min-h-14 items-center justify-center rounded-full bg-home-night px-8 py-4 text-[17px] font-semibold text-home-on-night transition-opacity hover:opacity-90";

/**
 * Pulls a page's first section up over the hero; pair it with the shell's
 * `overlapNext` (which adds the same 48px to the hero's bottom padding).
 */
export const SITE_OVERLAP_HERO = "-mt-12";
