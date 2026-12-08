"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import type { ContentLocale } from "@prisma/client";

import type { AdminSitePagePutResponse } from "@/app/api/admin/content/site-pages/[page]/route";
import type {
  AdminSitePageCopyEntry,
  AdminSitePagesResponse,
} from "@/app/api/admin/content/site-pages/route";
import { readApiError } from "@/components/admin/content/vehicle-type-details-editor";
import {
  FieldGrid,
  RepeatableList,
  TextAreaField,
  TextField,
} from "@/components/admin/content/home-page-cms/fields";
import { Button } from "@/components/ui/button";
import {
  MAX_LIST_ENTRIES,
  SITE_PAGE_PATHS,
  type ResolvedSitePageCopy,
  type SitePageCopy,
  type SitePageItem,
  type SitePageKey,
  type SitePageQuestion,
} from "@/lib/site-pages";

export const SITE_PAGES_ENDPOINT = "/api/admin/content/site-pages";

const LOCALES: readonly ContentLocale[] = ["EN", "KA"];

type ListField = "why" | "requirements" | "steps" | "faq";

/** The Drivers lists' editable state: the items shown, and whether they are still the default. */
type Lists = {
  why: SitePageItem[];
  requirements: { text: string }[];
  steps: SitePageItem[];
  faq: SitePageQuestion[];
};

function initialLists(
  stored: SitePageCopy,
  defaults: ResolvedSitePageCopy,
): Lists {
  return {
    why: (stored.why ?? defaults.why).map((item) => ({ ...item })),
    requirements: (stored.requirements ?? defaults.requirements).map(
      (text) => ({ text }),
    ),
    steps: (stored.steps ?? defaults.steps).map((item) => ({ ...item })),
    faq: (stored.faq ?? defaults.faq).map((item) => ({ ...item })),
  };
}

function initialCustomised(stored: SitePageCopy): Record<ListField, boolean> {
  return {
    why: Array.isArray(stored.why),
    requirements: Array.isArray(stored.requirements),
    steps: Array.isArray(stored.steps),
    faq: Array.isArray(stored.faq),
  };
}

/** One locale's form for one page. */
function CopyForm({
  page,
  locale,
  stored,
  defaults,
  onSaved,
}: {
  page: SitePageKey;
  locale: ContentLocale;
  stored: SitePageCopy;
  defaults: ResolvedSitePageCopy;
  onSaved: (entry: AdminSitePageCopyEntry) => void;
}) {
  const t = useTranslations("admin.adminContentSitePages");
  const tShared = useTranslations("common.shared");
  const [copy, setCopy] = useState<SitePageCopy>(stored);
  const [lists, setLists] = useState<Lists>(() =>
    initialLists(stored, defaults),
  );
  const [customised, setCustomised] = useState(() => initialCustomised(stored));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const isDrivers = page === "drivers";
  const id = (field: string) => `site-page-${page}-${locale}-${field}`;

  const text = (
    field: keyof ResolvedSitePageCopy & string,
    label: string,
    options: { area?: boolean; rows?: number; wide?: boolean } = {},
  ) => {
    const value = (copy as Record<string, unknown>)[field];
    const props = {
      id: id(field),
      label,
      value: typeof value === "string" ? value : "",
      placeholder: String(defaults[field] ?? ""),
      disabled: pending,
      onChange: (next: string) => {
        setSaved(false);
        setCopy((current) => ({ ...current, [field]: next }));
      },
    };
    return options.area ? (
      <TextAreaField key={field} rows={options.rows ?? 3} {...props} />
    ) : (
      <TextField key={field} wide={options.wide} {...props} />
    );
  };

  function setList<Field extends ListField>(field: Field, next: Lists[Field]) {
    setSaved(false);
    setLists((current) => ({ ...current, [field]: next }));
    setCustomised((current) => ({ ...current, [field]: true }));
  }

  function resetList(field: ListField) {
    setSaved(false);
    setLists((current) => ({
      ...current,
      [field]: initialLists({ ...copy, [field]: null }, defaults)[field],
    }));
    setCustomised((current) => ({ ...current, [field]: false }));
  }

  const resetButton = (field: ListField) =>
    customised[field] ? (
      <div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => resetList(field)}
        >
          {t("resetList")}
        </Button>
      </div>
    ) : (
      <p className="text-xs text-muted-foreground">{t("listIsDefault")}</p>
    );

  async function save() {
    setPending(true);
    setError(null);
    setSaved(false);

    const body: Record<string, unknown> = { ...copy, locale };
    if (isDrivers) {
      body.why = customised.why ? lists.why : null;
      body.steps = customised.steps ? lists.steps : null;
      body.faq = customised.faq ? lists.faq : null;
      body.requirements = customised.requirements
        ? lists.requirements.map((entry) => entry.text)
        : null;
    }

    try {
      const response = await fetch(`${SITE_PAGES_ENDPOINT}/${page}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        setError(await readApiError(response, t("couldNotSave")));
        return;
      }
      setSaved(true);
      onSaved(((await response.json()) as AdminSitePagePutResponse).page);
    } catch {
      setError(tShared("somethingWentWrongPleaseTryAgain"));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-4 rounded-xl border border-border p-4">
      <h3 className="text-sm font-semibold">
        {locale === "EN" ? t("english") : t("georgian")}
      </h3>
      <FieldGrid>
        {text("heading", t("heading"), { wide: true })}
        {text("intro", t("intro_field"), { area: true })}
        {text("body", t("body"), { area: true, rows: 5 })}
        {text("ctaLabel", t("ctaLabel"))}
        {text("ctaHref", t("ctaHref"))}
        {text("seoTitle", t("seoTitle"), { wide: true })}
        {text("seoDescription", t("seoDescription"), { area: true, rows: 2 })}
      </FieldGrid>
      <p className="text-xs text-muted-foreground">{t("bodyHint")}</p>

      {isDrivers ? (
        <div className="flex flex-col gap-6 border-t border-border pt-4">
          <div className="flex flex-col gap-3">
            <FieldGrid>
              {text("whyTitle", t("whyTitle"), { wide: true })}
            </FieldGrid>
            <RepeatableList
              label={t("whyItems")}
              addLabel={t("addItem")}
              items={lists.why}
              max={MAX_LIST_ENTRIES}
              blank={() => ({ title: "", body: "" })}
              titleOf={(item) => item.title}
              onChange={(next) => setList("why", next)}
              renderFields={(item, index, update) => (
                <>
                  <TextField
                    id={id(`why-${index}-title`)}
                    label={t("itemTitle")}
                    wide
                    value={item.title}
                    onChange={(title) => update({ ...item, title })}
                  />
                  <TextAreaField
                    id={id(`why-${index}-body`)}
                    label={t("itemBody")}
                    rows={2}
                    value={item.body}
                    onChange={(body) => update({ ...item, body })}
                  />
                </>
              )}
            />
            {resetButton("why")}
          </div>

          <div className="flex flex-col gap-3">
            <FieldGrid>
              {text("requirementsTitle", t("requirementsTitle"), {
                wide: true,
              })}
            </FieldGrid>
            <RepeatableList
              label={t("requirementItems")}
              addLabel={t("addItem")}
              items={lists.requirements}
              max={MAX_LIST_ENTRIES}
              blank={() => ({ text: "" })}
              titleOf={(item) => item.text}
              onChange={(next) => setList("requirements", next)}
              renderFields={(item, index, update) => (
                <TextField
                  id={id(`requirement-${index}`)}
                  label={t("itemTitle")}
                  wide
                  value={item.text}
                  onChange={(value) => update({ text: value })}
                />
              )}
            />
            {resetButton("requirements")}
          </div>

          <div className="flex flex-col gap-3">
            <FieldGrid>
              {text("stepsTitle", t("stepsTitle"), { wide: true })}
            </FieldGrid>
            <RepeatableList
              label={t("stepItems")}
              addLabel={t("addItem")}
              items={lists.steps}
              max={MAX_LIST_ENTRIES}
              blank={() => ({ title: "", body: "" })}
              titleOf={(item) => item.title}
              onChange={(next) => setList("steps", next)}
              renderFields={(item, index, update) => (
                <>
                  <TextField
                    id={id(`step-${index}-title`)}
                    label={t("itemTitle")}
                    wide
                    value={item.title}
                    onChange={(title) => update({ ...item, title })}
                  />
                  <TextAreaField
                    id={id(`step-${index}-body`)}
                    label={t("itemBody")}
                    rows={2}
                    value={item.body}
                    onChange={(body) => update({ ...item, body })}
                  />
                </>
              )}
            />
            {resetButton("steps")}
          </div>

          <FieldGrid>
            {text("earningsTitle", t("earningsTitle"), { wide: true })}
            {text("earningsBody", t("earningsBody"), { area: true, rows: 4 })}
          </FieldGrid>

          <div className="flex flex-col gap-3">
            <FieldGrid>
              {text("faqTitle", t("faqTitle"), { wide: true })}
            </FieldGrid>
            <RepeatableList
              label={t("faqItems")}
              addLabel={t("addItem")}
              items={lists.faq}
              max={MAX_LIST_ENTRIES}
              blank={() => ({ question: "", answer: "" })}
              titleOf={(item) => item.question}
              onChange={(next) => setList("faq", next)}
              renderFields={(item, index, update) => (
                <>
                  <TextField
                    id={id(`faq-${index}-question`)}
                    label={t("question")}
                    wide
                    value={item.question}
                    onChange={(question) => update({ ...item, question })}
                  />
                  <TextAreaField
                    id={id(`faq-${index}-answer`)}
                    label={t("answer")}
                    rows={2}
                    value={item.answer}
                    onChange={(answer) => update({ ...item, answer })}
                  />
                </>
              )}
            />
            {resetButton("faq")}
          </div>
        </div>
      ) : null}

      {error !== null ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : saved ? (
        <p role="status" className="text-xs text-muted-foreground">
          {t("saved")}
        </p>
      ) : null}
      <div>
        <Button type="button" size="sm" disabled={pending} onClick={save}>
          {pending ? tShared("saving") : t("save")}
        </Button>
      </div>
    </div>
  );
}

/**
 * A site page's own copy in both languages — heading, intro, extra
 * paragraphs, call to action, search title and description, and for Drivers
 * its whole body. Empty fields show their default as a placeholder and fall
 * back to it on the page. Loads its own data, so it can sit on the Site pages
 * screen and on the Vehicles screen alike.
 */
export function SitePageCopyEditor({ page }: { page: SitePageKey }) {
  const t = useTranslations("admin.adminContentSitePages");
  const [entry, setEntry] = useState<AdminSitePageCopyEntry | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setEntry(null);
    fetch(SITE_PAGES_ENDPOINT, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          setError(await readApiError(response, t("couldNotLoad")));
          return;
        }
        const body = (await response.json()) as AdminSitePagesResponse;
        setEntry(body.pages[page]);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(t("couldNotLoad"));
        }
      });
    return () => controller.abort();
  }, [page, t]);

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="text-sm font-semibold">{t("pageCopy")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("pageCopyHint", { path: SITE_PAGE_PATHS[page] })}
        </p>
      </div>
      {error !== null ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : entry === null ? null : (
        <div className="grid gap-4 xl:grid-cols-2">
          {LOCALES.map((locale) => (
            <CopyForm
              key={`${page}:${locale}`}
              page={page}
              locale={locale}
              stored={entry.stored[locale]}
              defaults={entry.defaults[locale]}
              onSaved={setEntry}
            />
          ))}
        </div>
      )}
    </section>
  );
}
