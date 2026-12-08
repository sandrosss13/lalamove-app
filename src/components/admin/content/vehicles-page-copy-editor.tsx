"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import type { AdminVehiclesPageCopyResponse } from "@/app/api/admin/content/vehicles-page/route";
import { readApiError } from "@/components/admin/content/vehicle-type-details-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  VEHICLES_PAGE_COPY_LIMITS,
  VEHICLES_PAGE_PATH,
  type VehiclesPageCopy,
} from "@/lib/vehicles-page";

const ENDPOINT = "/api/admin/content/vehicles-page";

type Locale = "EN" | "KA";

const LOCALES: readonly Locale[] = ["EN", "KA"];

/** One locale's form, seeded once from the stored copy. */
function CopyForm({
  locale,
  initial,
  onSaved,
}: {
  locale: Locale;
  initial: VehiclesPageCopy;
  onSaved: (body: AdminVehiclesPageCopyResponse) => void;
}) {
  const t = useTranslations("admin.adminContentVehiclePhotos");
  const tShared = useTranslations("common.shared");
  const [copy, setCopy] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const field = (key: keyof VehiclesPageCopy) =>
    `vehicles-page-${locale}-${key}`;
  const set = (key: keyof VehiclesPageCopy) => (value: string) => {
    setSaved(false);
    setCopy((current) => ({ ...current, [key]: value }));
  };

  async function save() {
    setPending(true);
    setError(null);
    setSaved(false);
    try {
      const response = await fetch(ENDPOINT, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale, ...copy }),
      });
      if (!response.ok) {
        setError(await readApiError(response, t("couldNotSavePageCopy")));
        return;
      }
      setSaved(true);
      onSaved((await response.json()) as AdminVehiclesPageCopyResponse);
    } catch {
      setError(tShared("somethingWentWrongPleaseTryAgain"));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border p-4">
      <h3 className="text-sm font-semibold">
        {locale === "EN" ? t("copyEnglish") : t("copyGeorgian")}
      </h3>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={field("heading")}>{t("pageHeading")}</Label>
        <Input
          id={field("heading")}
          value={copy.heading}
          maxLength={VEHICLES_PAGE_COPY_LIMITS.heading}
          disabled={pending}
          onChange={(event) => set("heading")(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={field("intro")}>{t("pageIntro")}</Label>
        <Textarea
          id={field("intro")}
          value={copy.intro}
          rows={3}
          maxLength={VEHICLES_PAGE_COPY_LIMITS.intro}
          disabled={pending}
          onChange={(event) => set("intro")(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={field("seoTitle")}>{t("seoTitle")}</Label>
        <Input
          id={field("seoTitle")}
          value={copy.seoTitle}
          maxLength={VEHICLES_PAGE_COPY_LIMITS.seoTitle}
          disabled={pending}
          onChange={(event) => set("seoTitle")(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={field("seoDescription")}>{t("seoDescription")}</Label>
        <Textarea
          id={field("seoDescription")}
          value={copy.seoDescription}
          rows={2}
          maxLength={VEHICLES_PAGE_COPY_LIMITS.seoDescription}
          disabled={pending}
          onChange={(event) => set("seoDescription")(event.target.value)}
        />
      </div>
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
          {pending ? tShared("saving") : t("savePageCopy")}
        </Button>
      </div>
    </div>
  );
}

/**
 * The `/vehicles` page's own copy — heading, intro, SEO title and description
 * — in both languages. Empty fields fall back to the built-in default text.
 */
export function VehiclesPageCopyEditor() {
  const t = useTranslations("admin.adminContentVehiclePhotos");
  const [data, setData] = useState<AdminVehiclesPageCopyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(ENDPOINT, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          setError(await readApiError(response, t("couldNotLoadPageCopy")));
          return;
        }
        setData((await response.json()) as AdminVehiclesPageCopyResponse);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(t("couldNotLoadPageCopy"));
        }
      });
    return () => controller.abort();
  }, [t]);

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="text-sm font-semibold">{t("pageCopySection")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("pageCopyHint", { path: VEHICLES_PAGE_PATH })}
        </p>
      </div>
      {error !== null ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : data === null ? null : (
        <div className="grid gap-4 lg:grid-cols-2">
          {LOCALES.map((locale) => (
            <CopyForm
              key={locale}
              locale={locale}
              initial={data.copy[locale]}
              onSaved={setData}
            />
          ))}
        </div>
      )}
    </section>
  );
}
