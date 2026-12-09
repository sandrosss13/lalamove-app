import "server-only";

import { prisma } from "@/lib/prisma";

export type PublishedSupportArticle = {
  id: string;
  category: string;
  titleKa: string;
  titleEn: string;
  bodyKa: string;
  bodyEn: string;
};

/** How long the published set is reused before the database is asked again. */
const CACHE_TTL_MS = 60_000;

let cached: { at: number; articles: PublishedSupportArticle[] } | null = null;

/**
 * Every published knowledge-base article, in a deterministic order (sortOrder,
 * then id) so the system prompt built from them is byte-identical between
 * requests and its prompt cache keeps hitting. Cached in memory for ~60s, so an
 * edit in admin reaches the assistant within a minute.
 */
export async function loadPublishedArticles(): Promise<
  PublishedSupportArticle[]
> {
  const now = Date.now();
  if (cached && now - cached.at < CACHE_TTL_MS) {
    return cached.articles;
  }

  const articles = await prisma.supportArticle.findMany({
    where: { published: true },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    select: {
      id: true,
      category: true,
      titleKa: true,
      titleEn: true,
      bodyKa: true,
      bodyEn: true,
    },
  });

  cached = { at: now, articles };
  return articles;
}
