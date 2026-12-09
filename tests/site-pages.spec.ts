/**
 * The site pages the header opens (`/how-it-works`, `/drivers`, `/vehicles`,
 * `/coverage`, `/faq`): legacy nav href mapping, page-copy parsing and
 * default fallback, the catalog defaults in both languages, and indexing.
 *
 * Pure functions over plain objects and the message catalogs; no server.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import {
  createMessageLookup,
  homepageAnchorHref,
  migrateLegacyNavHref,
  parseHomePageSection,
  DEFAULT_HOME_PAGE_CONTENT,
} from "@/lib/admin/home-page-content";
import { isIndexablePath } from "@/lib/seo/site";
import {
  SITE_PAGE_KEYS,
  SITE_PAGE_PATHS,
  bodyParagraphs,
  defaultSitePageCopy,
  emptySitePageCopy,
  isSitePageSectionType,
  parseSitePageCopy,
  readSitePageCopy,
  resolveSitePageCopy,
} from "@/lib/site-pages";

/** A locale's whole catalog, read the way `tests/i18n-catalogs.spec.ts` does. */
function loadCatalog(locale: string): Record<string, unknown> {
  const dir = join(process.cwd(), "src", "messages", locale);
  return Object.fromEntries(
    readdirSync(dir)
      .filter((file) => file.endsWith(".json"))
      .map((file) => [
        file.replace(/\.json$/, ""),
        JSON.parse(readFileSync(join(dir, file), "utf8")) as unknown,
      ]),
  );
}

const en = loadCatalog("en");
const ka = loadCatalog("ka");

test.describe("migrateLegacyNavHref", () => {
  test("old homepage anchors open their pages in the nav and the footer", () => {
    for (const context of ["nav", "footer"] as const) {
      expect(migrateLegacyNavHref("#how", context)).toBe("/how-it-works");
      expect(migrateLegacyNavHref("#vehicles", context)).toBe("/vehicles");
      expect(migrateLegacyNavHref("#coverage", context)).toBe("/coverage");
      expect(migrateLegacyNavHref(" #faq ", context)).toBe("/faq");
    }
  });

  test("the driver sign-up becomes /drivers in the header nav only", () => {
    expect(migrateLegacyNavHref("@driver-sign-up", "nav")).toBe("/drivers");
    expect(migrateLegacyNavHref("@driver-sign-up", "footer")).toBe(
      "@driver-sign-up",
    );
  });

  test("everything else is left alone", () => {
    for (const href of ["#price-a-load", "#", "/sign-up", "https://x.ge"]) {
      expect(migrateLegacyNavHref(href, "nav")).toBe(href);
    }
  });

  test("the default nav already points at the pages", () => {
    expect(
      DEFAULT_HOME_PAGE_CONTENT.nav.links.map((link) => link.href),
    ).toEqual(["/how-it-works", "/drivers", "/vehicles", "/coverage", "/faq"]);
  });
});

test.describe("homepageAnchorHref", () => {
  test("turns an in-page anchor into a homepage link", () => {
    expect(homepageAnchorHref("#price-a-load")).toBe("/#price-a-load");
    expect(homepageAnchorHref("#")).toBe("#");
    expect(homepageAnchorHref("/faq")).toBe("/faq");
  });
});

test.describe("site page copy", () => {
  const defaults = defaultSitePageCopy("drivers", createMessageLookup(en));

  test("stored empty fields and null lists fall back to the defaults", () => {
    const stored = { ...emptySitePageCopy(), heading: "Custom", why: null };
    const resolved = resolveSitePageCopy(stored, defaults);
    expect(resolved.heading).toBe("Custom");
    expect(resolved.intro).toBe(defaults.intro);
    expect(resolved.why).toEqual(defaults.why);
  });

  test("an empty stored list is kept (the section is hidden)", () => {
    const stored = { ...emptySitePageCopy(), faq: [] };
    expect(resolveSitePageCopy(stored, defaults).faq).toEqual([]);
  });

  test("a malformed stored row reads as all-default", () => {
    const read = readSitePageCopy("drivers", { heading: 5, why: "nope" });
    expect(read.heading).toBe("");
    expect(read.why).toBeNull();
    expect(resolveSitePageCopy(read, defaults)).toEqual(defaults);
  });

  test("parsing trims, enforces limits and validates lists", () => {
    const ok = parseSitePageCopy("drivers", {
      heading: "  Drive ",
      requirements: [" Licence "],
      faq: [{ question: "Q?", answer: "A." }],
      why: null,
    });
    expect(ok).toMatchObject({
      data: {
        heading: "Drive",
        requirements: ["Licence"],
        faq: [{ question: "Q?", answer: "A." }],
        why: null,
      },
    });

    expect(parseSitePageCopy("faq", { seoTitle: "x".repeat(71) })).toEqual({
      error: { code: "tooLong", field: "seoTitle", max: 70 },
    });
    expect(parseSitePageCopy("faq", { heading: 3 })).toEqual({
      error: { code: "notString", field: "heading" },
    });
    expect(
      parseSitePageCopy("drivers", { faq: [{ question: "Q?", answer: "" }] }),
    ).toMatchObject({ error: { code: "listInvalid", field: "faq" } });
    expect(
      parseSitePageCopy("drivers", { requirements: ["", "x"] }),
    ).toMatchObject({ error: { code: "listInvalid", field: "requirements" } });
  });

  test("non-driver pages carry no lists", () => {
    const parsed = parseSitePageCopy("faq", { why: [{ title: "x" }] });
    expect("data" in parsed && "why" in parsed.data).toBe(false);
  });

  test("body paragraphs split on blank lines", () => {
    expect(bodyParagraphs("One\nline\n\n  \nTwo\n\n")).toEqual([
      "One\nline",
      "Two",
    ]);
  });

  test("copy rows are recognised by type", () => {
    expect(isSitePageSectionType("drivers_page")).toBe(true);
    expect(isSitePageSectionType("vehicles_page")).toBe(true);
    expect(isSitePageSectionType("faq")).toBe(false);
  });
});

test.describe("catalog defaults", () => {
  for (const [name, messages] of [
    ["en", en],
    ["ka", ka],
  ] as const) {
    test(`every page has a heading, intro and SEO copy in ${name}`, () => {
      const lookup = createMessageLookup(messages);
      for (const key of SITE_PAGE_KEYS) {
        const copy = defaultSitePageCopy(key, lookup);
        expect(copy.heading, `${key}.heading`).not.toBe("");
        expect(copy.intro, `${key}.intro`).not.toBe("");
        expect(copy.seoTitle, `${key}.seoTitle`).not.toBe("");
        expect(copy.seoDescription, `${key}.seoDescription`).not.toBe("");
      }
      expect(lookup("landing.sitePageLinks.seeMore")).toBeTruthy();
    });

    test(`the drivers page defaults are complete in ${name}`, () => {
      const copy = defaultSitePageCopy(
        "drivers",
        createMessageLookup(messages),
      );
      expect(copy.ctaHref).toBe("@driver-sign-up");
      for (const item of [...copy.why, ...copy.steps]) {
        expect(item.title).not.toBe("");
        expect(item.body).not.toBe("");
      }
      for (const item of copy.faq) {
        expect(item.question).not.toBe("");
        expect(item.answer).not.toBe("");
      }
      expect(copy.requirements.every((entry) => entry !== "")).toBe(true);
      expect(copy.earningsBody).not.toBe("");
    });
  }
});

test.describe("homepage sections", () => {
  test("seeMoreLabel is optional and round-trips", () => {
    const parsed = parseHomePageSection("faq", {
      ...DEFAULT_HOME_PAGE_CONTENT.faq,
      seeMoreLabel: " All questions ",
    });
    expect(parsed).toMatchObject({
      data: { content: { seeMoreLabel: "All questions" } },
    });
    expect(
      parseHomePageSection(
        "how_it_works",
        DEFAULT_HOME_PAGE_CONTENT.how_it_works,
      ),
    ).not.toHaveProperty("error");
  });
});

test.describe("indexing", () => {
  test("every site page is indexable on the client host once ungated", () => {
    for (const path of Object.values(SITE_PAGE_PATHS)) {
      expect(isIndexablePath("CLIENT", path, false), path).toBe(true);
      expect(isIndexablePath("CLIENT", path, true), path).toBe(false);
      expect(isIndexablePath("MERCHANT", path, false), path).toBe(false);
    }
  });
});
