// Validation and serialization for the support-chat knowledge base's admin
// routes. Pulls in Prisma types only, but is shared by two route handlers, so
// it stays server-side like the rest of `@/lib/admin`.
import "server-only";

import type { SupportArticle } from "@prisma/client";
import { z } from "zod";

import type { RequestTranslator } from "@/i18n/request-locale";
import type {
  AdminSupportArticle,
  AdminSupportArticleInput,
} from "@/lib/support-chat/contract";

/** Longest title, in characters — a heading, not a paragraph. */
export const SUPPORT_ARTICLE_MAX_TITLE = 200;
/** Longest body. Every published article goes into the assistant's prompt. */
export const SUPPORT_ARTICLE_MAX_BODY = 20000;
/** Longest category label — a short grouping word like "Payments". */
export const SUPPORT_ARTICLE_MAX_CATEGORY = 60;
/** Ordering bounds, the same ones the banner and catalogue editors use. */
export const SUPPORT_ARTICLE_MIN_SORT_ORDER = 0;
export const SUPPORT_ARTICLE_MAX_SORT_ORDER = 9999;

/** A required, trimmed, length-capped string. */
function requiredText(max: number) {
  return z.string().trim().min(1).max(max);
}

const articleInputSchema = z.object({
  category: requiredText(SUPPORT_ARTICLE_MAX_CATEGORY),
  titleKa: requiredText(SUPPORT_ARTICLE_MAX_TITLE),
  titleEn: requiredText(SUPPORT_ARTICLE_MAX_TITLE),
  bodyKa: requiredText(SUPPORT_ARTICLE_MAX_BODY),
  bodyEn: requiredText(SUPPORT_ARTICLE_MAX_BODY),
  published: z.boolean(),
  sortOrder: z
    .number()
    .int()
    .min(SUPPORT_ARTICLE_MIN_SORT_ORDER)
    .max(SUPPORT_ARTICLE_MAX_SORT_ORDER),
});

const articlePatchSchema = articleInputSchema.partial();

/**
 * The first problem zod found, as one sentence in the caller's language.
 * Only the first: the form fixes one field at a time, and a list of every
 * issue reads like a stack trace.
 */
function describeIssue(error: z.ZodError, t: RequestTranslator): string {
  const issue = error.issues[0];
  const field = issue?.path.join(".") ?? "";

  if (!issue || field === "") {
    return t("common.shared.requestBodyMustBeAJson");
  }

  if (field === "sortOrder") {
    return t("common.shared.sortOrderMustBeIntegerBetween", {
      min: SUPPORT_ARTICLE_MIN_SORT_ORDER,
      max: SUPPORT_ARTICLE_MAX_SORT_ORDER,
    });
  }

  if (field === "published") {
    return t("admin.adminSupportArticles.publishedMustBeBoolean");
  }

  if (issue.code === "too_big" && typeof issue.maximum === "number") {
    return t("common.shared.fieldMaxLength", {
      field,
      max: issue.maximum,
    });
  }

  return t("admin.adminSupportArticles.fieldRequired", { field });
}

/** A create body → the full input, or the message explaining why not. */
export function parseSupportArticleCreate(
  body: unknown,
  t: RequestTranslator,
): { data: AdminSupportArticleInput } | { error: string } {
  const parsed = articleInputSchema.safeParse(body);

  return parsed.success
    ? { data: parsed.data }
    : { error: describeIssue(parsed.error, t) };
}

/**
 * A patch body → the fields to change. An absent key means "leave it"; a body
 * that changes nothing at all is rejected rather than bumping `updatedAt`.
 */
export function parseSupportArticlePatch(
  body: unknown,
  t: RequestTranslator,
): { data: Partial<AdminSupportArticleInput> } | { error: string } {
  const parsed = articlePatchSchema.safeParse(body);

  if (!parsed.success) {
    return { error: describeIssue(parsed.error, t) };
  }

  if (Object.values(parsed.data).every((value) => value === undefined)) {
    return { error: t("common.shared.noEditableFieldsWereProvided") };
  }

  return { data: parsed.data };
}

/** The relation the list and every write read back, for `updatedByName`. */
export const SUPPORT_ARTICLE_INCLUDE = {
  updatedBy: { select: { name: true } },
} as const;

/** A row (with its editor) → the wire shape in the contract. */
export function toAdminSupportArticle(
  article: SupportArticle & { updatedBy: { name: string } | null },
): AdminSupportArticle {
  return {
    id: article.id,
    category: article.category,
    titleKa: article.titleKa,
    titleEn: article.titleEn,
    bodyKa: article.bodyKa,
    bodyEn: article.bodyEn,
    published: article.published,
    sortOrder: article.sortOrder,
    updatedAt: article.updatedAt.toISOString(),
    updatedByName: article.updatedBy?.name ?? null,
  };
}
