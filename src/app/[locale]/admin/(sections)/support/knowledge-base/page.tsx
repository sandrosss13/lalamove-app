"use client";

import { useEffect, useMemo, useState } from "react";
import { Info, Pencil, Plus, Trash2 } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";

import {
  ConfirmDialog,
  type ConfirmRequest,
} from "@/components/admin/content/home-page-cms/confirm-dialog";
import { readErrorMessage } from "@/components/admin/read-error-message";
import {
  SupportArticleFormDialog,
  type SupportArticleFormTarget,
} from "@/components/admin/support-article-form-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { AdminSupportArticle } from "@/lib/support-chat/contract";

/** The category a new article starts in when the base is empty. */
const DEFAULT_CATEGORY = "General";

/**
 * `/admin/support/knowledge-base` — the articles the website AI assistant
 * answers from, grouped by category in running order. Create and edit open a
 * dialog with both languages side by side; publishing can also be toggled
 * straight from the list; delete asks first.
 */
export default function AdminSupportKnowledgeBasePage() {
  const t = useTranslations("admin.adminSupportArticles");
  const tShared = useTranslations("common.shared");
  const format = useFormatter();
  const locale = useLocale();
  const [articles, setArticles] = useState<AdminSupportArticle[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [formTarget, setFormTarget] = useState<SupportArticleFormTarget | null>(
    null,
  );
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch("/api/admin/support-articles", {
          signal: controller.signal,
        });

        if (!response.ok) {
          setLoadError(await readErrorMessage(response, t("couldNotLoad")));
          return;
        }

        setLoadError(null);
        setArticles((await response.json()) as AdminSupportArticle[]);
      } catch {
        if (!controller.signal.aborted) {
          setLoadError(t("couldNotLoad"));
        }
      }
    }

    void load();

    return () => controller.abort();
  }, [reloadToken, t]);

  /** Categories in name order, each holding its articles in running order. */
  const groups = useMemo(() => {
    const byCategory = new Map<string, AdminSupportArticle[]>();

    for (const article of articles ?? []) {
      const list = byCategory.get(article.category) ?? [];
      list.push(article);
      byCategory.set(article.category, list);
    }

    return [...byCategory.entries()]
      .sort(([a], [b]) => a.localeCompare(b, locale))
      .map(([category, list]) => ({
        category,
        articles: list.sort((a, b) => a.sortOrder - b.sortOrder),
      }));
  }, [articles, locale]);

  const reload = () => setReloadToken((token) => token + 1);

  async function togglePublished(article: AdminSupportArticle) {
    setTogglingId(article.id);
    setActionError(null);

    try {
      const response = await fetch(
        `/api/admin/support-articles/${article.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ published: !article.published }),
        },
      );

      if (!response.ok) {
        setActionError(await readErrorMessage(response, t("couldNotSave")));
        return;
      }

      const updated = (await response.json()) as AdminSupportArticle;
      setArticles(
        (current) =>
          current?.map((row) => (row.id === updated.id ? updated : row)) ??
          null,
      );
    } catch {
      setActionError(t("couldNotSave"));
    } finally {
      setTogglingId(null);
    }
  }

  function askDelete(article: AdminSupportArticle, title: string) {
    setConfirm({
      title: t("deleteTitle"),
      description: t("deleteDescription", { title }),
      confirmLabel: tShared("delete"),
      destructive: true,
      onConfirm: async () => {
        const response = await fetch(
          `/api/admin/support-articles/${article.id}`,
          { method: "DELETE" },
        );

        if (!response.ok) {
          return readErrorMessage(response, t("couldNotDelete"));
        }

        reload();
        return null;
      },
    });
  }

  const publishedCount =
    articles?.filter((article) => article.published).length ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/50 p-3 text-sm">
        <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <p>{t("intro")}</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {articles
            ? `${t("articleCount", { count: articles.length })} · ${t(
                "publishedCount",
                { count: publishedCount },
              )}`
            : null}
        </p>
        <Button
          type="button"
          size="sm"
          onClick={() =>
            setFormTarget({
              mode: "create",
              defaultCategory: groups[0]?.category ?? DEFAULT_CATEGORY,
            })
          }
        >
          <Plus />
          {t("newArticle")}
        </Button>
      </div>

      {actionError ? (
        <p role="alert" className="text-sm text-destructive">
          {actionError}
        </p>
      ) : null}

      {loadError ? (
        <p role="alert" className="py-10 text-center text-sm text-destructive">
          {loadError}
        </p>
      ) : articles === null ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {t("loading")}
        </p>
      ) : articles.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        groups.map((group) => (
          <section key={group.category} className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">{group.category}</h2>
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
              {group.articles.map((article) => {
                const title =
                  locale === "ka" ? article.titleKa : article.titleEn;
                const otherTitle =
                  locale === "ka" ? article.titleEn : article.titleKa;
                const updated = format.dateTime(new Date(article.updatedAt), {
                  dateStyle: "medium",
                  timeStyle: "short",
                });

                return (
                  <li
                    key={article.id}
                    className="flex flex-wrap items-center gap-3 px-4 py-3"
                  >
                    <span className="w-8 shrink-0 text-xs text-muted-foreground tabular-nums">
                      #{article.sortOrder}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{title}</span>
                        <Badge
                          variant={article.published ? "default" : "outline"}
                        >
                          {article.published
                            ? t("published")
                            : t("unpublished")}
                        </Badge>
                      </div>
                      <span className="truncate text-xs text-muted-foreground">
                        {otherTitle}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {article.updatedByName
                          ? t("updatedBy", {
                              date: updated,
                              name: article.updatedByName,
                            })
                          : t("updated", { date: updated })}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Switch
                        checked={article.published}
                        disabled={togglingId === article.id}
                        onCheckedChange={() => void togglePublished(article)}
                        aria-label={t("togglePublished", { title })}
                        className="mr-2"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        // The form sends every field, so opening it on a row
                        // whose publish toggle is still in flight would save
                        // the old value back.
                        disabled={togglingId === article.id}
                        onClick={() => setFormTarget({ mode: "edit", article })}
                      >
                        <Pencil />
                        {tShared("edit")}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={togglingId === article.id}
                        className="text-destructive hover:text-destructive"
                        onClick={() => askDelete(article, title)}
                      >
                        <Trash2 />
                        {tShared("delete")}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      {formTarget ? (
        <SupportArticleFormDialog
          key={formTarget.mode === "edit" ? formTarget.article.id : "new"}
          target={formTarget}
          onClose={() => setFormTarget(null)}
          onSaved={() => {
            setFormTarget(null);
            reload();
          }}
        />
      ) : null}

      {confirm ? (
        <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
      ) : null}
    </div>
  );
}
