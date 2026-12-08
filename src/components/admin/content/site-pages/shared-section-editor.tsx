"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import type { ContentLocale } from "@prisma/client";

import type { AdminHomePageSectionRow } from "@/app/api/admin/content/home-page-sections/route";
import { SectionContentFields } from "@/components/admin/content/home-page-cms/section-content-fields";
import {
  SECTIONS_ENDPOINT,
  readErrorMessage,
  readSectionRows,
} from "@/components/admin/content/home-page-cms/shared";
import { Button } from "@/components/ui/button";
import {
  parseHomePageSection,
  type HomePageSectionData,
} from "@/lib/admin/home-page-content";

const LOCALES: readonly ContentLocale[] = ["EN", "KA"];

type SharedType = "how_it_works" | "vehicle_types" | "coverage" | "faq";

/** The locale's row of `type`: the first active one, else the first. */
function pickRow(
  rows: AdminHomePageSectionRow[],
  type: SharedType,
): AdminHomePageSectionRow | undefined {
  const ofType = rows.filter((row) => row.type === type);
  return ofType.find((row) => row.isActive) ?? ofType[0];
}

/** The editor for one locale's row, keyed by its `updatedAt` by the parent. */
function RowEditor({
  row,
  onSaved,
}: {
  row: AdminHomePageSectionRow;
  onSaved: (row: AdminHomePageSectionRow) => void;
}) {
  const t = useTranslations("admin.adminContentSitePages");
  const tCms = useTranslations("admin.homePageCms");
  const parsed = parseHomePageSection(row.type, row.content);
  const [draft, setDraft] = useState<HomePageSectionData | null>(
    "error" in parsed ? null : parsed.data,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (draft === null) {
    return (
      <p className="text-sm text-muted-foreground">{t("sharedUnreadable")}</p>
    );
  }

  async function save() {
    if (draft === null) return;
    const validated = parseHomePageSection(draft.type, draft.content);
    if ("error" in validated) {
      setError(validated.error);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`${SECTIONS_ENDPOINT}/${row.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: validated.data.content }),
      });
      if (!response.ok) {
        setError(await readErrorMessage(response, tCms("couldNotSaveSection")));
        return;
      }
      const body = (await response.json()) as {
        section: AdminHomePageSectionRow;
      };
      onSaved(body.section);
    } catch {
      setError(tCms("somethingWentWrong"));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {!row.isActive ? (
        <p className="text-xs text-muted-foreground">
          {t("sharedHiddenOnHomepage")}
        </p>
      ) : null}
      <SectionContentFields data={draft} onChange={setDraft} />
      {error !== null ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div>
        <Button type="button" size="sm" disabled={pending} onClick={save}>
          {pending ? tCms("saving") : tCms("saveChanges")}
        </Button>
      </div>
    </div>
  );
}

/**
 * The content a site page shares with a homepage section (steps, the fleet's
 * framing copy, cities, Q&As), edited in place. It is the very same
 * `HomePageSection` row the Home page editor shows, saved through the same
 * endpoint — editing it here or there is one edit.
 *
 * A locale still rendering the built-in defaults has no row to edit, so —
 * exactly as the Home page editor does on open — the defaults are first
 * materialised into rows.
 */
export function SharedSectionEditor({ type }: { type: SharedType }) {
  const t = useTranslations("admin.adminContentSitePages");
  const tCms = useTranslations("admin.homePageCms");
  const [locale, setLocale] = useState<ContentLocale>("EN");
  const [row, setRow] = useState<AdminHomePageSectionRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    async (signal: AbortSignal) => {
      setLoading(true);
      setError(null);
      setRow(null);
      try {
        const response = await fetch(`${SECTIONS_ENDPOINT}?locale=${locale}`, {
          signal,
        });
        if (!response.ok) {
          setError(
            await readErrorMessage(response, tCms("couldNotLoadSections")),
          );
          return;
        }
        let found = pickRow(readSectionRows(await response.json()), type);
        if (!found) {
          const materialized = await fetch(`${SECTIONS_ENDPOINT}/materialize`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ locale }),
            signal,
          });
          if (!materialized.ok) {
            setError(
              await readErrorMessage(
                materialized,
                tCms("couldNotCreateMissingSections"),
              ),
            );
            return;
          }
          found = pickRow(readSectionRows(await materialized.json()), type);
        }
        setRow(found ?? null);
      } catch {
        if (!signal.aborted) {
          setError(tCms("somethingWentWrong"));
        }
      } finally {
        if (!signal.aborted) {
          setLoading(false);
        }
      }
    },
    [locale, type, tCms],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-sm font-semibold">{t("sharedContent")}</h2>
          <p className="max-w-2xl text-sm text-muted-foreground">
            {t("sharedContentHint")}
          </p>
        </div>
        <div className="inline-flex rounded-md border border-border p-0.5">
          {LOCALES.map((option) => (
            <Button
              key={option}
              type="button"
              size="sm"
              variant={option === locale ? "default" : "ghost"}
              aria-pressed={option === locale}
              onClick={() => setLocale(option)}
            >
              {option === "EN" ? t("english") : t("georgian")}
            </Button>
          ))}
        </div>
      </div>
      {error !== null ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : loading ? (
        <p className="text-sm text-muted-foreground">{t("loading")}</p>
      ) : row ? (
        <RowEditor
          key={`${row.id}:${row.updatedAt}`}
          row={row}
          onSaved={setRow}
        />
      ) : null}
    </section>
  );
}
