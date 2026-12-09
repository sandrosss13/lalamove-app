"use client";

import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";

import { readErrorMessage } from "@/components/admin/read-error-message";
import {
  CHAT_LOCALE_LABEL_KEYS,
  SUPPORT_CHAT_STATUS_LABEL_KEYS,
  SUPPORT_CHAT_STATUS_VARIANTS,
  SupportChatDetailDialog,
} from "@/components/admin/support-chat-detail-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  AdminSupportChatListResponse,
  SupportChatStatusValue,
} from "@/lib/support-chat/contract";

/** Columns in the table, so the full-width state rows can span all of them. */
const COLUMN_COUNT = 6;

/** Placeholder for a cell with nothing to show. */
const EMPTY_VALUE = "—";

/** `"ALL"` is this page's own value — the absence of a `?status=` param. */
type ChatFilter = SupportChatStatusValue | "ALL";

/** The page opens on the backlog: the chats the assistant couldn't answer. */
const FILTER_ORDER: readonly ChatFilter[] = [
  "NEEDS_REVIEW",
  "OPEN",
  "REVIEWED",
  "ALL",
];

const FILTERS: Record<ChatFilter, { labelKey: string; emptyKey: string }> = {
  NEEDS_REVIEW: {
    labelKey: SUPPORT_CHAT_STATUS_LABEL_KEYS.NEEDS_REVIEW,
    emptyKey: "admin.adminSupportChats.emptyNeedsReview",
  },
  OPEN: {
    labelKey: SUPPORT_CHAT_STATUS_LABEL_KEYS.OPEN,
    emptyKey: "admin.adminSupportChats.emptyOpen",
  },
  REVIEWED: {
    labelKey: SUPPORT_CHAT_STATUS_LABEL_KEYS.REVIEWED,
    emptyKey: "admin.adminSupportChats.emptyReviewed",
  },
  ALL: {
    labelKey: "common.shared.all",
    emptyKey: "admin.adminSupportChats.emptyAll",
  },
};

/**
 * `/admin/support/chats` — the website AI assistant's conversations, led by
 * the ones it flagged as unanswerable. Each row opens the transcript with the
 * "mark reviewed" action and a pointer to the knowledge base.
 *
 * A client component reading the list endpoint, like Driver messages beside
 * it. The tab's layout gates viewing; the endpoint re-checks the role.
 */
export default function AdminSupportChatsPage() {
  const t = useTranslations("admin.adminSupportChats");
  const tShared = useTranslations("common.shared");
  const tRoot = useTranslations();
  const format = useFormatter();
  const [filter, setFilter] = useState<ChatFilter>("NEEDS_REVIEW");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminSupportChatListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openChatId, setOpenChatId] = useState<string | null>(null);
  // Bumped after a status change, purely to re-run the fetch below.
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    setLoading(true);
    setError(null);

    const params = new URLSearchParams({ page: String(page) });
    if (filter !== "ALL") {
      params.set("status", filter);
    }

    async function load() {
      try {
        const response = await fetch(
          `/api/admin/support-chats?${params.toString()}`,
          { signal: controller.signal },
        );

        if (!response.ok) {
          setError(await readErrorMessage(response, t("couldNotLoadChats")));
          setLoading(false);
          return;
        }

        setData((await response.json()) as AdminSupportChatListResponse);
        setLoading(false);
      } catch {
        if (controller.signal.aborted) {
          return;
        }

        setError(t("couldNotLoadChats"));
        setLoading(false);
      }
    }

    void load();

    return () => controller.abort();
  }, [filter, page, reloadToken, t]);

  const items = data?.items ?? [];

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t("intro")}</p>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_ORDER.map((candidate) => {
            const active = candidate === filter;

            return (
              <Button
                key={candidate}
                type="button"
                size="sm"
                variant={active ? "secondary" : "outline"}
                aria-pressed={active}
                onClick={() => {
                  setFilter(candidate);
                  setPage(1);
                }}
              >
                {tRoot(FILTERS[candidate].labelKey)}
                {candidate === "NEEDS_REVIEW" &&
                data !== null &&
                data.needsReviewCount > 0 ? (
                  <Badge className="ml-1 h-5 min-w-5 px-1.5">
                    {data.needsReviewCount}
                  </Badge>
                ) : null}
              </Button>
            );
          })}
        </div>
        {data ? (
          <p className="text-sm text-muted-foreground">
            {t("chatCount", { count: data.total })} ·{" "}
            {t("needsReviewCount", { count: data.needsReviewCount })}
          </p>
        ) : null}
      </div>

      <div className="overflow-hidden rounded-xl border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("lastMessage")}</TableHead>
              <TableHead>{t("firstMessage")}</TableHead>
              <TableHead>{t("escalationNote")}</TableHead>
              <TableHead>{tShared("language")}</TableHead>
              <TableHead>{t("user")}</TableHead>
              <TableHead className="text-right">{t("messages")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {error ? (
              <TableRow>
                <TableCell
                  colSpan={COLUMN_COUNT}
                  className="py-10 text-center text-destructive"
                >
                  <span role="alert">{error}</span>
                </TableCell>
              </TableRow>
            ) : loading && data === null ? (
              <TableRow>
                <TableCell
                  colSpan={COLUMN_COUNT}
                  className="py-10 text-center text-muted-foreground"
                >
                  {t("loadingChats")}
                </TableCell>
              </TableRow>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={COLUMN_COUNT}
                  className="py-10 text-center text-muted-foreground"
                >
                  {tRoot(FILTERS[filter].emptyKey)}
                </TableCell>
              </TableRow>
            ) : (
              items.map((chat) => {
                const open = openChatId === chat.id;

                return (
                  <TableRow
                    key={chat.id}
                    data-state={open ? "selected" : undefined}
                    className="cursor-pointer"
                    onClick={() => setOpenChatId(chat.id)}
                  >
                    <TableCell className="align-top whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        {/* The row is the mouse target; this button makes the
                            same action reachable from the keyboard. */}
                        <button
                          type="button"
                          className="text-left font-medium hover:underline focus-visible:underline focus-visible:outline-none"
                          aria-haspopup="dialog"
                          aria-expanded={open}
                        >
                          {format.dateTime(new Date(chat.lastMessageAt), {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </button>
                        <Badge
                          variant={SUPPORT_CHAT_STATUS_VARIANTS[chat.status]}
                        >
                          {tRoot(SUPPORT_CHAT_STATUS_LABEL_KEYS[chat.status])}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[18rem] align-top">
                      <span className="line-clamp-2 text-sm whitespace-normal">
                        {chat.firstMessagePreview || EMPTY_VALUE}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-[18rem] align-top">
                      {chat.escalationNote ? (
                        <span className="line-clamp-2 text-sm whitespace-normal text-amber-800">
                          {chat.escalationNote}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">
                          {EMPTY_VALUE}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="align-top">
                      {tRoot(CHAT_LOCALE_LABEL_KEYS[chat.locale])}
                    </TableCell>
                    <TableCell className="align-top">
                      {chat.user === null ? (
                        <span className="text-muted-foreground">
                          {t("guest")}
                        </span>
                      ) : (
                        <div className="flex flex-col">
                          <span>{chat.user.name}</span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {chat.user.phone ?? chat.user.email ?? ""}
                          </span>
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right align-top tabular-nums">
                      {chat.messageCount}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {data && data.pageCount > 1 ? (
        <div className="flex items-center justify-end gap-3">
          <span className="text-sm text-muted-foreground">
            {tShared("pageOf", {
              page: data.page,
              pageCount: data.pageCount,
            })}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={loading || data.page <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            {tShared("previous")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={loading || data.page >= data.pageCount}
            onClick={() => setPage((current) => current + 1)}
          >
            {tShared("next")}
          </Button>
        </div>
      ) : null}

      {openChatId ? (
        <SupportChatDetailDialog
          chatId={openChatId}
          onClose={() => setOpenChatId(null)}
          onChanged={() => setReloadToken((token) => token + 1)}
        />
      ) : null}
    </div>
  );
}
