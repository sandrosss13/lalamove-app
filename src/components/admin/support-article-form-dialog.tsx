"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { readErrorMessage } from "@/components/admin/read-error-message";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type {
  AdminSupportArticle,
  AdminSupportArticleInput,
} from "@/lib/support-chat/contract";

/** The same caps the API enforces (`@/lib/admin/support-articles`). */
const MAX_TITLE = 200;
const MAX_BODY = 20000;
const MAX_CATEGORY = 60;
const MAX_SORT_ORDER = 9999;

/** Rows each body textarea shows before it starts scrolling. */
const BODY_ROWS = 12;

export type SupportArticleFormTarget =
  | { mode: "create"; defaultCategory: string }
  | { mode: "edit"; article: AdminSupportArticle };

/** One language's title and body, side by side with the other's. */
function LanguageColumn({
  idPrefix,
  heading,
  lang,
  title,
  body,
  onTitle,
  onBody,
}: {
  idPrefix: string;
  heading: string;
  lang: "ka" | "en";
  title: string;
  body: string;
  onTitle: (value: string) => void;
  onBody: (value: string) => void;
}) {
  const t = useTranslations("admin.adminSupportArticles");

  return (
    <fieldset className="flex min-w-0 flex-col gap-3" lang={lang}>
      <legend className="mb-1 text-sm font-medium">{heading}</legend>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-title`}>{t("title")}</Label>
        <Input
          id={`${idPrefix}-title`}
          required
          maxLength={MAX_TITLE}
          value={title}
          onChange={(event) => onTitle(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-body`}>{t("body")}</Label>
        <Textarea
          id={`${idPrefix}-body`}
          required
          maxLength={MAX_BODY}
          rows={BODY_ROWS}
          value={body}
          onChange={(event) => onBody(event.target.value)}
          className="max-h-[50vh] min-h-48 text-sm"
        />
      </div>
    </fieldset>
  );
}

/**
 * Creates or edits one knowledge-base article, Georgian and English side by
 * side so a translator can check one against the other.
 *
 * Holds no `open` state: the parent mounts it only while a target is set
 * (keyed by it), so every field starts from the right values.
 */
export function SupportArticleFormDialog({
  target,
  onClose,
  onSaved,
}: {
  target: SupportArticleFormTarget;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations();
  const existing = target.mode === "edit" ? target.article : null;

  const [category, setCategory] = useState(
    existing?.category ??
      (target.mode === "create" ? target.defaultCategory : ""),
  );
  const [sortOrder, setSortOrder] = useState(String(existing?.sortOrder ?? 0));
  const [published, setPublished] = useState(existing?.published ?? true);
  const [titleKa, setTitleKa] = useState(existing?.titleKa ?? "");
  const [titleEn, setTitleEn] = useState(existing?.titleEn ?? "");
  const [bodyKa, setBodyKa] = useState(existing?.bodyKa ?? "");
  const [bodyEn, setBodyEn] = useState(existing?.bodyEn ?? "");

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const payload: AdminSupportArticleInput = {
      category,
      titleKa,
      titleEn,
      bodyKa,
      bodyEn,
      published,
      sortOrder: Number(sortOrder),
    };

    try {
      const response = await fetch(
        existing
          ? `/api/admin/support-articles/${existing.id}`
          : "/api/admin/support-articles",
        {
          method: existing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );

      if (!response.ok) {
        setError(
          await readErrorMessage(
            response,
            t("admin.adminSupportArticles.couldNotSave"),
          ),
        );
        return;
      }

      onSaved();
    } catch {
      setError(t("common.shared.networkErrorPleaseCheckYourConnection"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-4xl">
        <form onSubmit={handleSubmit} className="contents">
          <DialogHeader>
            <DialogTitle>
              {existing
                ? t("admin.adminSupportArticles.editArticle")
                : t("admin.adminSupportArticles.newArticle")}
            </DialogTitle>
            <DialogDescription>
              {t("admin.adminSupportArticles.formDescription")}{" "}
              {t("admin.adminSupportArticles.bodyHint")}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="support-article-category">
                  {t("admin.adminSupportArticles.category")}
                </Label>
                <Input
                  id="support-article-category"
                  required
                  maxLength={MAX_CATEGORY}
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  placeholder={t(
                    "admin.adminSupportArticles.categoryPlaceholder",
                  )}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="support-article-sort">
                  {t("admin.adminSupportArticles.sortOrder")}
                </Label>
                <Input
                  id="support-article-sort"
                  type="number"
                  required
                  min={0}
                  max={MAX_SORT_ORDER}
                  step={1}
                  value={sortOrder}
                  onChange={(event) => setSortOrder(event.target.value)}
                />
              </div>
              <div className="flex h-9 items-center gap-2">
                <Switch
                  id="support-article-published"
                  checked={published}
                  onCheckedChange={setPublished}
                />
                <Label htmlFor="support-article-published">
                  {t("admin.adminSupportArticles.publishedLabel")}
                </Label>
              </div>
            </div>

            <div className="grid gap-6 sm:grid-cols-2">
              <LanguageColumn
                idPrefix="support-article-ka"
                heading={t("common.shared.georgianKa")}
                lang="ka"
                title={titleKa}
                body={bodyKa}
                onTitle={setTitleKa}
                onBody={setBodyKa}
              />
              <LanguageColumn
                idPrefix="support-article-en"
                heading={t("common.shared.englishEn")}
                lang="en"
                title={titleEn}
                body={bodyEn}
                onTitle={setTitleEn}
                onBody={setBodyEn}
              />
            </div>

            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </div>

          <DialogFooter showCloseButton={false}>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={onClose}
            >
              {t("common.shared.cancel")}
            </Button>
            <Button type="submit" disabled={pending}>
              {pending
                ? t("common.shared.saving")
                : existing
                  ? t("admin.adminSupportArticles.saveChanges")
                  : t("admin.adminSupportArticles.createArticle")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
