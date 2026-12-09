"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";

import { LandingLink } from "@/components/landing/landing-link";
import { SITE_CONTAINER } from "@/components/site-pages/site-page-styles";
import { cn } from "@/lib/utils";

import {
  ALL_CATEGORIES,
  filterFaq,
  isEntryOpen,
  type FaqEntry,
} from "./faq-filter";

/**
 * The `/faq` body: a search box, the category nav (with match counts) and
 * the accordion. The first question starts open; typing a search closes it,
 * and a search with three results or fewer opens them all.
 */
export function FaqBrowser({
  entries,
  categories,
}: {
  entries: FaqEntry[];
  categories: { key: string; label: string }[];
}) {
  const t = useTranslations("faqPage");
  const baseId = useId();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>(ALL_CATEGORIES);
  const [openId, setOpenId] = useState<string | null>(entries[0]?.id ?? null);

  const result = filterFaq(entries, query, category);
  const labels = new Map(categories.map((c) => [c.key, c.label]));
  const navItems = [
    { key: ALL_CATEGORIES, label: t("allQuestions") },
    ...categories,
  ];
  const searchId = `${baseId}-search`;

  return (
    <section className={cn(SITE_CONTAINER, "pt-[clamp(32px,4vw,56px)]")}>
      <div className="relative mx-auto max-w-[620px]">
        <label htmlFor={searchId} className="sr-only">
          {t("searchLabel")}
        </label>
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-[22px] -translate-y-1/2 text-home-muted"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-4-4" />
        </svg>
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpenId(null);
          }}
          placeholder={t("searchPlaceholder")}
          autoComplete="off"
          className="min-h-[60px] w-full rounded-full border border-home-line bg-home-surface py-5 pr-6 pl-14 text-[17px] text-home-ink placeholder:text-home-muted focus:border-home-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-home-accent/40"
        />
      </div>

      <div className="mt-[clamp(32px,4vw,56px)] flex flex-col gap-8 md:flex-row md:items-start">
        <nav
          aria-label={t("categoriesLabel")}
          className="flex flex-wrap gap-2 md:sticky md:top-28 md:w-[260px] md:shrink-0 md:flex-col md:gap-1.5"
        >
          {navItems.map((item) => {
            const active = category === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(item.key)}
                className={cn(
                  "flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-[14px] px-[18px] py-3 text-left text-[15px] font-semibold transition-colors",
                  active
                    ? "bg-home-btn-bg text-home-btn-fg"
                    : "bg-home-surface text-home-ink hover:bg-home-chip md:bg-transparent md:hover:bg-home-surface",
                )}
              >
                <span>{item.label}</span>
                <span className="text-[13px] font-medium opacity-70">
                  {result.counts[item.key] ?? 0}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          {result.visible.map((entry) => {
            const open = isEntryOpen(entry, openId, result);
            const buttonId = `${baseId}-${entry.id}-q`;
            const panelId = `${baseId}-${entry.id}-a`;

            return (
              <div
                key={entry.id}
                className="overflow-hidden rounded-[18px] bg-home-surface"
              >
                <h3 className="m-0">
                  <button
                    id={buttonId}
                    type="button"
                    aria-expanded={open}
                    aria-controls={panelId}
                    onClick={() => setOpenId(open ? null : entry.id)}
                    className="flex min-h-14 w-full cursor-pointer items-center justify-between gap-4 px-6 py-[22px] text-left text-[17px] font-semibold text-home-ink"
                  >
                    <span>
                      <span className="mb-1 block text-[12px] font-semibold tracking-[0.06em] text-home-accent-ink uppercase">
                        {labels.get(entry.category) ?? entry.category}
                      </span>
                      {entry.question}
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "grid size-8 flex-none place-items-center rounded-full text-[20px] leading-none",
                        open
                          ? "bg-home-accent text-home-night"
                          : "bg-home-chip text-home-ink",
                      )}
                    >
                      {open ? "−" : "+"}
                    </span>
                  </button>
                </h3>
                {open ? (
                  <div
                    id={panelId}
                    role="region"
                    aria-labelledby={buttonId}
                    className="px-6 pb-6"
                  >
                    <p className="m-0 max-w-[720px] text-[16px] leading-[1.65] text-pretty whitespace-pre-line text-home-muted">
                      {entry.answer}
                    </p>
                    {entry.link ? (
                      <LandingLink
                        href={entry.link.href}
                        className="mt-3 inline-block text-[15px] font-semibold text-home-accent-ink underline-offset-4 hover:underline"
                      >
                        {entry.link.label} →
                      </LandingLink>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
          {result.visible.length === 0 ? (
            <p
              role="status"
              className="m-0 rounded-[18px] bg-home-surface p-6 text-[16px] text-home-muted"
            >
              {t("noResults", { query: query.trim() })}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
