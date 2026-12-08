/**
 * The website support chat's wire contract — the one file the public widget,
 * the chat API and the admin pages all agree on. Types and constants only: no
 * server imports, so client components can import it freely.
 *
 * ## Public endpoints (anyone; signed-in users get order lookups too)
 *
 * `POST /api/support-chat` — send one message. JSON body {@link ChatSendRequest}.
 *   Replies `text/event-stream`. Each SSE frame is `data: <JSON>\n\n` where the
 *   JSON is a {@link ChatStreamEvent}. Errors that happen before streaming
 *   starts come back as plain JSON {@link ChatErrorBody} with status 400/404/429/503.
 *   The server sets the `zomo_chat_vid` httpOnly cookie (random visitor id,
 *   1 year) on first use; a conversation is only ever readable/writable by the
 *   same visitor cookie, or by the signed-in user who owns it.
 *
 * `GET /api/support-chat` — restore the widget. Query `?conversationId=` is
 *   optional; without it, the visitor's most recent conversation (updated in
 *   the last 7 days) is returned. Replies {@link ChatHistoryResponse}
 *   (`conversation: null` when there is none).
 *
 * ## Admin endpoints (roles SUPER_ADMIN, SUPPORT, CONTENT_MANAGER)
 *
 * `GET    /api/admin/support-articles`        → {@link AdminSupportArticle}[] (all, published or not)
 * `POST   /api/admin/support-articles`        body {@link AdminSupportArticleInput} → {@link AdminSupportArticle}
 * `PATCH  /api/admin/support-articles/[id]`   body Partial<{@link AdminSupportArticleInput}> → {@link AdminSupportArticle}
 * `DELETE /api/admin/support-articles/[id]`   → 204
 *
 * `GET   /api/admin/support-chats?status=OPEN|NEEDS_REVIEW|REVIEWED&page=` → {@link AdminSupportChatListResponse}
 * `GET   /api/admin/support-chats/[id]`       → {@link AdminSupportChatDetail}
 * `PATCH /api/admin/support-chats/[id]`       body `{ status: "REVIEWED" | "NEEDS_REVIEW" }` → {@link AdminSupportChatDetail}
 */

/** Cookie holding the anonymous visitor id. */
export const SUPPORT_CHAT_VISITOR_COOKIE = "zomo_chat_vid";

/** Longest message a visitor may send, in characters. */
export const SUPPORT_CHAT_MAX_MESSAGE_LENGTH = 2000;

/** Visitor turns allowed in one conversation before it must be restarted. */
export const SUPPORT_CHAT_MAX_USER_TURNS = 30;

export type ChatLocale = "ka" | "en";

export type ChatSendRequest = {
  /** Omit (or null) to start a new conversation. */
  conversationId?: string | null;
  message: string;
  locale: ChatLocale;
};

/** What the assistant is doing while it uses a tool — the widget shows a hint. */
export type ChatActivity =
  "looking_up_orders" | "estimating_price" | "searching_help";

export type ChatStreamEvent =
  /** First frame: the conversation this turn belongs to (new or existing). */
  | { type: "meta"; conversationId: string; userMessageId: string }
  /** A piece of the assistant's visible answer, to append. */
  | { type: "delta"; text: string }
  | { type: "activity"; activity: ChatActivity }
  /** Last frame on success. `needsReview`: the assistant flagged it couldn't help. */
  | { type: "done"; assistantMessageId: string; needsReview: boolean }
  /** Last frame on failure mid-stream. */
  | { type: "error"; code: ChatErrorCode };

export type ChatErrorCode =
  | "invalid_request"
  | "too_long"
  | "rate_limited"
  | "conversation_full"
  | "not_found"
  | "unavailable";

export type ChatErrorBody = { error: ChatErrorCode };

export type ChatMessageView = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};

export type ChatHistoryResponse = {
  conversation: {
    id: string;
    messages: ChatMessageView[];
    /** False once SUPPORT_CHAT_MAX_USER_TURNS is reached. */
    canContinue: boolean;
  } | null;
};

// ---------- admin ----------

export type AdminSupportArticleInput = {
  category: string;
  titleKa: string;
  titleEn: string;
  bodyKa: string;
  bodyEn: string;
  published: boolean;
  sortOrder: number;
};

export type AdminSupportArticle = AdminSupportArticleInput & {
  id: string;
  updatedAt: string;
  updatedByName: string | null;
};

export type SupportChatStatusValue = "OPEN" | "NEEDS_REVIEW" | "REVIEWED";

export type AdminSupportChatRow = {
  id: string;
  status: SupportChatStatusValue;
  locale: ChatLocale;
  /** First visitor message, truncated to 140 chars. */
  firstMessagePreview: string;
  escalationNote: string | null;
  messageCount: number;
  lastMessageAt: string;
  /** Signed-in owner, when there was one. */
  user: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
  } | null;
};

export type AdminSupportChatListResponse = {
  items: AdminSupportChatRow[];
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
  /** NEEDS_REVIEW across all pages — the backlog. */
  needsReviewCount: number;
};

export type AdminSupportChatDetail = Omit<
  AdminSupportChatRow,
  "firstMessagePreview"
> & {
  createdAt: string;
  reviewedAt: string | null;
  reviewedByName: string | null;
  messages: ChatMessageView[];
};

/**
 * Whether the floating widget and `/support` show the AI assistant. Off by
 * default: they show the Messenger / Instagram contact form instead
 * (`contact-form.tsx`). Set `NEXT_PUBLIC_SUPPORT_CHAT_AI=true` (with
 * `ANTHROPIC_API_KEY`) and redeploy to switch the assistant on.
 */
export const SUPPORT_CHAT_AI_ENABLED =
  process.env.NEXT_PUBLIC_SUPPORT_CHAT_AI === "true";
