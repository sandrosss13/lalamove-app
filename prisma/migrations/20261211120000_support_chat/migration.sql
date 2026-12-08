-- Website support chat (AI assistant): conversations, their turns, and the
-- knowledge-base articles the assistant answers from.
--
-- ADDITIVE ONLY: two new enums and three new tables. Nothing existing is
-- altered, dropped or backfilled.

-- CreateEnum
CREATE TYPE "SupportChatStatus" AS ENUM ('OPEN', 'NEEDS_REVIEW', 'REVIEWED');

-- CreateEnum
CREATE TYPE "SupportChatRole" AS ENUM ('USER', 'ASSISTANT');

-- CreateTable
CREATE TABLE "SupportChatConversation" (
    "id" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "userId" TEXT,
    "locale" "ContentLocale" NOT NULL,
    "status" "SupportChatStatus" NOT NULL DEFAULT 'OPEN',
    "escalationNote" TEXT,
    "escalatedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "messageCount" INTEGER NOT NULL DEFAULT 0,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupportChatConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportChatMessage" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "role" "SupportChatRole" NOT NULL,
    "content" TEXT NOT NULL,
    "apiMessages" JSONB NOT NULL,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportArticle" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'General',
    "titleKa" TEXT NOT NULL,
    "titleEn" TEXT NOT NULL,
    "bodyKa" TEXT NOT NULL,
    "bodyEn" TEXT NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupportArticle_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SupportChatConversation_status_lastMessageAt_idx" ON "SupportChatConversation"("status", "lastMessageAt");

-- CreateIndex
CREATE INDEX "SupportChatConversation_visitorId_idx" ON "SupportChatConversation"("visitorId");

-- CreateIndex
CREATE INDEX "SupportChatConversation_userId_idx" ON "SupportChatConversation"("userId");

-- CreateIndex
CREATE INDEX "SupportChatMessage_conversationId_createdAt_idx" ON "SupportChatMessage"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "SupportArticle_published_sortOrder_idx" ON "SupportArticle"("published", "sortOrder");

-- AddForeignKey
ALTER TABLE "SupportChatConversation" ADD CONSTRAINT "SupportChatConversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportChatConversation" ADD CONSTRAINT "SupportChatConversation_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportChatMessage" ADD CONSTRAINT "SupportChatMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "SupportChatConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportArticle" ADD CONSTRAINT "SupportArticle_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

