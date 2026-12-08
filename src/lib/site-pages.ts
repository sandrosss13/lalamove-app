/**
 * The public site pages the header nav opens — How it works, Drivers,
 * Vehicles, Coverage, FAQ — and the rules for their admin-editable copy.
 *
 * Free of `server-only` and Prisma imports: the Edge middleware (through
 * `src/lib/seo/site.ts`), the admin client components and
 * `tests/site-pages.spec.ts` all import it.
 *
 * Each page has two kinds of content:
 *
 * - **Page copy** (heading, intro, extra body, CTA, SEO title/description, and
 *   for Drivers its whole body) — one `HomePageSection` row per locale of the
 *   page's own type (`SITE_PAGE_SECTION_TYPES`). Those rows share the
 *   home-page table but are not home-page sections: the home-page loader, the
 *   home-page CMS list and its bulk actions all skip them
 *   (`isSitePageSectionType`). Every field is optional in storage; an empty
 *   string or a `null` list means "use the catalog default".
 * - **Shared content** (steps, vehicles, cities, Q&As) — the homepage section
 *   of `SITE_PAGE_HOME_SECTION`, read from the same row the homepage renders,
 *   so it is edited once.
 */

export const SITE_PAGE_KEYS = [
  "how_it_works",
  "drivers",
  "vehicles",
  "coverage",
  "faq",
] as const;

export type SitePageKey = (typeof SITE_PAGE_KEYS)[number];

export function isSitePageKey(value: string): value is SitePageKey {
  return (SITE_PAGE_KEYS as readonly string[]).includes(value);
}

/** Each page's route, unprefixed and the same in both languages. */
export const SITE_PAGE_PATHS: Record<SitePageKey, string> = {
  how_it_works: "/how-it-works",
  drivers: "/drivers",
  vehicles: "/vehicles",
  coverage: "/coverage",
  faq: "/faq",
};

export const VEHICLES_PAGE_PATH = SITE_PAGE_PATHS.vehicles;

/** The `HomePageSection.type` each page's copy is stored under. */
export const SITE_PAGE_SECTION_TYPES: Record<SitePageKey, string> = {
  how_it_works: "how_it_works_page",
  drivers: "drivers_page",
  vehicles: "vehicles_page",
  coverage: "coverage_page",
  faq: "faq_page",
};

export const ALL_SITE_PAGE_SECTION_TYPES: readonly string[] = Object.values(
  SITE_PAGE_SECTION_TYPES,
);

/** Whether a stored `HomePageSection.type` is a site page's copy row. */
export function isSitePageSectionType(type: string): boolean {
  return ALL_SITE_PAGE_SECTION_TYPES.includes(type);
}

/**
 * The homepage section whose content a page shares (and whose "See more" link
 * opens it). Drivers has none — its body is all page copy.
 */
export const SITE_PAGE_HOME_SECTION = {
  how_it_works: "how_it_works",
  drivers: null,
  vehicles: "vehicle_types",
  coverage: "coverage",
  faq: "faq",
} as const satisfies Record<SitePageKey, string | null>;

// ---------------------------------------------------------------------------
// Copy shape
// ---------------------------------------------------------------------------

export type SitePageItem = { title: string; body: string };
export type SitePageQuestion = { question: string; answer: string };

/** The string fields every page has. */
export const SITE_PAGE_TEXT_FIELDS = [
  "heading",
  "intro",
  "body",
  "ctaLabel",
  "ctaHref",
  "seoTitle",
  "seoDescription",
] as const;

/** The Drivers page's extra string fields (section titles and one body). */
export const DRIVERS_TEXT_FIELDS = [
  "whyTitle",
  "requirementsTitle",
  "stepsTitle",
  "earningsTitle",
  "earningsBody",
  "faqTitle",
] as const;

type SitePageTextField = (typeof SITE_PAGE_TEXT_FIELDS)[number];
type DriversTextField = (typeof DRIVERS_TEXT_FIELDS)[number];

/** Copy as stored and as edited: `""` / `null` mean "use the default". */
export type SitePageCopy = Record<SitePageTextField, string> &
  Partial<Record<DriversTextField, string>> & {
    why?: SitePageItem[] | null;
    requirements?: string[] | null;
    steps?: SitePageItem[] | null;
    faq?: SitePageQuestion[] | null;
  };

/** Copy with every default applied — what a page renders. */
export type ResolvedSitePageCopy = Record<SitePageTextField, string> &
  Record<DriversTextField, string> & {
    why: SitePageItem[];
    requirements: string[];
    steps: SitePageItem[];
    faq: SitePageQuestion[];
  };

/** Length limits, per field. */
export const SITE_PAGE_TEXT_LIMITS: Record<
  SitePageTextField | DriversTextField,
  number
> = {
  heading: 120,
  intro: 600,
  body: 4000,
  ctaLabel: 60,
  ctaHref: 500,
  seoTitle: 70,
  seoDescription: 200,
  whyTitle: 120,
  requirementsTitle: 120,
  stepsTitle: 120,
  earningsTitle: 120,
  earningsBody: 2000,
  faqTitle: 120,
};

/** Most entries a Drivers list may hold, and the per-entry text limit. */
export const MAX_LIST_ENTRIES = 12;
export const MAX_ENTRY_TITLE = 160;
export const MAX_ENTRY_BODY = 1500;

const DRIVERS_LIST_FIELDS = ["why", "requirements", "steps", "faq"] as const;

function textFieldsFor(key: SitePageKey): readonly string[] {
  return key === "drivers"
    ? [...SITE_PAGE_TEXT_FIELDS, ...DRIVERS_TEXT_FIELDS]
    : SITE_PAGE_TEXT_FIELDS;
}

export function emptySitePageCopy(): SitePageCopy {
  return {
    heading: "",
    intro: "",
    body: "",
    ctaLabel: "",
    ctaHref: "",
    seoTitle: "",
    seoDescription: "",
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/** Lenient list read: anything malformed reads as "use the default". */
function readItems(value: unknown): SitePageItem[] | null {
  if (!Array.isArray(value)) return null;
  const items = value.flatMap((entry) => {
    const record = asRecord(entry);
    return record && isNonEmptyString(record.title)
      ? [
          {
            title: record.title.trim(),
            body: typeof record.body === "string" ? record.body.trim() : "",
          },
        ]
      : [];
  });
  return items;
}

function readQuestions(value: unknown): SitePageQuestion[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((entry) => {
    const record = asRecord(entry);
    return record &&
      isNonEmptyString(record.question) &&
      isNonEmptyString(record.answer)
      ? [{ question: record.question.trim(), answer: record.answer.trim() }]
      : [];
  });
}

function readStringList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter(isNonEmptyString).map((entry) => entry.trim());
}

/**
 * Reads a stored row leniently, so a hand-edited row never breaks the page:
 * a missing or non-string field reads as empty (default), a malformed list as
 * `null` (default).
 */
export function readSitePageCopy(
  key: SitePageKey,
  content: unknown,
): SitePageCopy {
  const record = asRecord(content) ?? {};
  const copy = emptySitePageCopy() as Record<string, unknown>;

  for (const field of textFieldsFor(key)) {
    const value = record[field];
    copy[field] = typeof value === "string" ? value.trim() : "";
  }

  if (key === "drivers") {
    copy.why = readItems(record.why);
    copy.steps = readItems(record.steps);
    copy.requirements = readStringList(record.requirements);
    copy.faq = readQuestions(record.faq);
  }

  return copy as SitePageCopy;
}

/** Why a PUT body was refused. */
export type SitePageCopyError =
  | { code: "notString"; field: string }
  | { code: "tooLong"; field: string; max: number }
  | { code: "listInvalid"; field: string; max: number };

function parseItemList(
  value: unknown,
  field: string,
  titleKey: "title" | "question",
  bodyKey: "body" | "answer",
  bodyRequired: boolean,
): { value: unknown[] | null } | { error: SitePageCopyError } {
  const invalid = {
    error: { code: "listInvalid", field, max: MAX_LIST_ENTRIES } as const,
  };
  if (value === null || value === undefined) return { value: null };
  if (!Array.isArray(value) || value.length > MAX_LIST_ENTRIES) return invalid;

  const items: Record<string, string>[] = [];
  for (const entry of value) {
    const record = asRecord(entry);
    if (!record) return invalid;
    const title = record[titleKey];
    const body = record[bodyKey] ?? "";
    if (
      !isNonEmptyString(title) ||
      typeof body !== "string" ||
      (bodyRequired && body.trim() === "") ||
      title.trim().length > MAX_ENTRY_TITLE ||
      body.trim().length > MAX_ENTRY_BODY
    ) {
      return invalid;
    }
    items.push({ [titleKey]: title.trim(), [bodyKey]: body.trim() });
  }
  return { value: items };
}

/**
 * Validates a PUT body strictly. Every text field must be a string when
 * present (empty allowed — it means "use the default") and within its limit;
 * each Drivers list is `null` (default) or an array of complete entries.
 */
export function parseSitePageCopy(
  key: SitePageKey,
  record: Record<string, unknown>,
): { data: SitePageCopy } | { error: SitePageCopyError } {
  const copy = emptySitePageCopy() as Record<string, unknown>;

  for (const field of textFieldsFor(key)) {
    const value = record[field] ?? "";
    if (typeof value !== "string") {
      return { error: { code: "notString", field } };
    }
    const max = SITE_PAGE_TEXT_LIMITS[field as SitePageTextField];
    if (value.trim().length > max) {
      return { error: { code: "tooLong", field, max } };
    }
    copy[field] = value.trim();
  }

  if (key === "drivers") {
    for (const [field, titleKey, bodyKey, bodyRequired] of [
      ["why", "title", "body", false],
      ["steps", "title", "body", false],
      ["faq", "question", "answer", true],
    ] as const) {
      const parsed = parseItemList(
        record[field],
        field,
        titleKey,
        bodyKey,
        bodyRequired,
      );
      if ("error" in parsed) return parsed;
      copy[field] = parsed.value;
    }

    const requirements = record.requirements;
    if (requirements === null || requirements === undefined) {
      copy.requirements = null;
    } else if (
      !Array.isArray(requirements) ||
      requirements.length > MAX_LIST_ENTRIES ||
      !requirements.every(
        (entry) =>
          isNonEmptyString(entry) && entry.trim().length <= MAX_ENTRY_TITLE,
      )
    ) {
      return {
        error: {
          code: "listInvalid",
          field: "requirements",
          max: MAX_LIST_ENTRIES,
        },
      };
    } else {
      copy.requirements = requirements.map((entry: string) => entry.trim());
    }
  } else {
    for (const field of DRIVERS_LIST_FIELDS) {
      delete copy[field];
    }
  }

  return { data: copy as SitePageCopy };
}

/**
 * The copy a page renders: each stored value, or the default where the stored
 * one is empty (strings) or `null` (lists). An empty stored *list* (`[]`) is
 * a deliberate "show no entries" and is kept.
 */
export function resolveSitePageCopy(
  stored: SitePageCopy,
  defaults: ResolvedSitePageCopy,
): ResolvedSitePageCopy {
  const resolved = { ...defaults } as Record<string, unknown>;
  const source = stored as Record<string, unknown>;

  for (const field of [...SITE_PAGE_TEXT_FIELDS, ...DRIVERS_TEXT_FIELDS]) {
    const value = source[field];
    if (typeof value === "string" && value.trim() !== "") {
      resolved[field] = value;
    }
  }
  for (const field of DRIVERS_LIST_FIELDS) {
    const value = source[field];
    if (Array.isArray(value)) {
      resolved[field] = value;
    }
  }

  return resolved as ResolvedSitePageCopy;
}

/** Paragraphs of a body field: split on blank lines, empty ones dropped. */
export function bodyParagraphs(body: string): string[] {
  return body
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "");
}

// ---------------------------------------------------------------------------
// Defaults (from the message catalogs)
// ---------------------------------------------------------------------------

/**
 * Default call-to-action targets. Links are locale-neutral, so they live here
 * rather than in the catalogs (a page with no default button has none).
 */
export const DEFAULT_CTA_HREFS: Record<SitePageKey, string> = {
  how_it_works: "/book",
  drivers: "@driver-sign-up",
  vehicles: "/book",
  coverage: "/book",
  faq: "",
};

/** Catalog keys of the Drivers page's default list entries, in order. */
export const DRIVERS_DEFAULT_KEYS = {
  why: ["w1", "w2", "w3", "w4"],
  requirements: ["r1", "r2", "r3", "r4", "r5"],
  steps: ["s1", "s2", "s3", "s4"],
  faq: ["q1", "q2", "q3", "q4", "q5"],
} as const;

/**
 * A page's default copy, built from `sitePages.<key>` through `lookup`
 * (a resolver over a messages object, e.g. `createMessageLookup`). A key with
 * no message reads as "".
 */
export function defaultSitePageCopy(
  key: SitePageKey,
  lookup: (messageKey: string) => string | undefined,
): ResolvedSitePageCopy {
  const base = `sitePages.${key}`;
  const get = (path: string) => lookup(`${base}.${path}`) ?? "";

  const copy = {} as Record<string, unknown>;
  for (const field of [...SITE_PAGE_TEXT_FIELDS, ...DRIVERS_TEXT_FIELDS]) {
    copy[field] = get(field);
  }
  copy.ctaHref = DEFAULT_CTA_HREFS[key];

  if (key === "drivers") {
    copy.why = DRIVERS_DEFAULT_KEYS.why.map((id) => ({
      title: get(`why.${id}.title`),
      body: get(`why.${id}.body`),
    }));
    copy.requirements = DRIVERS_DEFAULT_KEYS.requirements.map((id) =>
      get(`requirements.${id}`),
    );
    copy.steps = DRIVERS_DEFAULT_KEYS.steps.map((id) => ({
      title: get(`steps.${id}.title`),
      body: get(`steps.${id}.body`),
    }));
    copy.faq = DRIVERS_DEFAULT_KEYS.faq.map((id) => ({
      question: get(`faq.${id}.question`),
      answer: get(`faq.${id}.answer`),
    }));
  } else {
    copy.why = [];
    copy.requirements = [];
    copy.steps = [];
    copy.faq = [];
  }

  return copy as ResolvedSitePageCopy;
}

/**
 * Whether a label/href pair is complete enough to render as a button — the
 * server-side twin of `hasLink` in `landing-link.tsx` (a client module, which
 * server components cannot call).
 */
export function hasCta(label: string, href: string): boolean {
  return label.trim() !== "" && href.trim() !== "";
}
