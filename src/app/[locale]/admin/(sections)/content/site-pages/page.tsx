"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { SharedSectionEditor } from "@/components/admin/content/site-pages/shared-section-editor";
import { SitePageCopyEditor } from "@/components/admin/content/site-pages/site-page-copy-editor";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import {
  SITE_PAGE_HOME_SECTION,
  SITE_PAGE_KEYS,
  SITE_PAGE_PATHS,
  type SitePageKey,
} from "@/lib/site-pages";

/**
 * `/admin/content/site-pages` — the pages the public header opens: How it
 * works, Drivers, Vehicles, Coverage and FAQ.
 *
 * For each: its own copy in both languages (heading, intro, extra paragraphs,
 * call to action, search title and description; Drivers' whole body), and —
 * for the four that share content with a homepage section — that section's
 * content, the very row the Home page editor edits. Vehicle types themselves
 * (photos, specs, which are listed) stay under Content → Vehicles.
 *
 * Every endpoint behind this page re-checks the admin role (`SUPER_ADMIN`,
 * `CONTENT_MANAGER`) and writes an audit entry.
 */
export default function AdminSitePagesPage() {
  const t = useTranslations("admin.adminContentSitePages");
  const [page, setPage] = useState<SitePageKey>("how_it_works");
  const shared = SITE_PAGE_HOME_SECTION[page];

  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-3xl text-sm text-muted-foreground">{t("intro")}</p>

      <div
        role="tablist"
        aria-label={t("pages")}
        className="flex flex-wrap gap-2"
      >
        {SITE_PAGE_KEYS.map((key) => (
          <Button
            key={key}
            type="button"
            role="tab"
            aria-selected={key === page}
            variant={key === page ? "default" : "outline"}
            size="sm"
            onClick={() => setPage(key)}
          >
            {t(`pageNames.${key}`)}
            <span className="ml-2 font-mono text-[11px] opacity-70">
              {SITE_PAGE_PATHS[key]}
            </span>
          </Button>
        ))}
      </div>

      <div role="tabpanel" className="flex flex-col gap-6">
        <SitePageCopyEditor key={page} page={page} />
        {shared !== null ? (
          <SharedSectionEditor key={`shared-${page}`} type={shared} />
        ) : null}
        {page === "vehicles" ? (
          <p className="text-sm text-muted-foreground">
            {t.rich("vehiclesNote", {
              link: (chunks) => (
                <Link
                  href="/admin/content/vehicle-photos"
                  className="underline underline-offset-2"
                >
                  {chunks}
                </Link>
              ),
            })}
          </p>
        ) : null}
      </div>
    </div>
  );
}
