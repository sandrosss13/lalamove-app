"use client";

import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";

import { readErrorMessage } from "@/components/admin/read-error-message";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Link } from "@/i18n/navigation";
import type {
  AdminSupportChatDetail,
  ChatLocale,
  SupportChatStatusValue,
} from "@/lib/support-chat/contract";
import { cn } from "@/lib/utils";

/** Message path of each conversation status's name. */
export const SUPPORT_CHAT_STATUS_LABEL_KEYS: Record<
  SupportChatStatusValue,
  string
> = {
  OPEN: "admin.adminSupportChats.statusOpen",
  NEEDS_REVIEW: "admin.adminSupportChats.statusNeedsReview",
  REVIEWED: "admin.adminSupportChats.statusReviewed",
};

/** Badge style per status: the backlog stands out, the rest recede. */
export const SUPPORT_CHAT_STATUS_VARIANTS: Record<
  SupportChatStatusValue,
  "default" | "secondary" | "outline"
> = {
  NEEDS_REVIEW: "default",
  OPEN: "outline",
  REVIEWED: "secondary",
};

/** Message path of the language a conversation was held in. */
export const CHAT_LOCALE_LABEL_KEYS: Record<ChatLocale, string> = {
  ka: "common.shared.georgian",
  en: "common.shared.english",
};

/** Where the "fill the gap" hint points. */
const KNOWLEDGE_BASE_HREF = "/admin/support/knowledge-base";

/**
 * One support-chat conversation in full: who it was (if signed in), the
 * assistant's own note on what it could not answer, the transcript, and the
 * one action — mark reviewed, or reopen.
 *
 * Transcript text is rendered as text, never HTML: it is whatever a visitor
 * typed and whatever the model wrote back.
 */
export function SupportChatDetailDialog({
  chatId,
  onClose,
  onChanged,
}: {
  chatId: string;
  onClose: () => void;
  /** Called after the status changes, so the list behind can re-fetch. */
  onChanged: () => void;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const [data, setData] = useState<AdminSupportChatDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch(`/api/admin/support-chats/${chatId}`, {
          signal: controller.signal,
        });

        if (!response.ok) {
          setLoadError(
            await readErrorMessage(
              response,
              t("admin.adminSupportChats.couldNotLoadChat"),
            ),
          );
          return;
        }

        setData((await response.json()) as AdminSupportChatDetail);
      } catch {
        if (!controller.signal.aborted) {
          setLoadError(t("admin.adminSupportChats.couldNotLoadChat"));
        }
      }
    }

    void load();

    return () => controller.abort();
  }, [chatId, t]);

  async function setStatus(status: "REVIEWED" | "NEEDS_REVIEW") {
    setPending(true);
    setError(null);

    try {
      const response = await fetch(`/api/admin/support-chats/${chatId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });

      if (!response.ok) {
        setError(
          await readErrorMessage(
            response,
            t("admin.adminSupportChats.couldNotUpdate"),
          ),
        );
        return;
      }

      setData((await response.json()) as AdminSupportChatDetail);
      onChanged();
    } catch {
      setError(t("admin.adminSupportChats.couldNotUpdate"));
    } finally {
      setPending(false);
    }
  }

  const dateTime = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) {
          onClose();
        }
      }}
    >
      <DialogContent className="flex max-h-[calc(100vh-2rem)] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {data?.user?.name ?? t("admin.adminSupportChats.chatTitle")}
            {data ? (
              <Badge variant={SUPPORT_CHAT_STATUS_VARIANTS[data.status]}>
                {t(SUPPORT_CHAT_STATUS_LABEL_KEYS[data.status])}
              </Badge>
            ) : null}
          </DialogTitle>
          <DialogDescription>
            {data
              ? [
                  data.user === null
                    ? t("admin.adminSupportChats.guest")
                    : [data.user.phone, data.user.email]
                        .filter((part) => part !== null)
                        .join(" · "),
                  t(CHAT_LOCALE_LABEL_KEYS[data.locale]),
                  t("admin.adminSupportChats.started", {
                    date: dateTime(data.createdAt),
                  }),
                ]
                  .filter((part) => part !== "")
                  .join(" · ")
              : (loadError ?? t("admin.adminSupportChats.loadingChat"))}
          </DialogDescription>
        </DialogHeader>

        {loadError !== null ? (
          <p role="alert" className="text-sm text-destructive">
            {loadError}
          </p>
        ) : null}

        {data ? (
          <>
            {data.escalationNote !== null ? (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                <p className="text-xs font-medium tracking-wide uppercase">
                  {t("admin.adminSupportChats.escalationHeading")}
                </p>
                <p className="mt-1 break-words whitespace-pre-wrap">
                  {data.escalationNote}
                </p>
              </div>
            ) : null}

            <ol className="-mx-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1 py-1">
              {data.messages.length === 0 ? (
                <li className="text-sm text-muted-foreground">
                  {t("admin.adminSupportChats.noMessages")}
                </li>
              ) : (
                data.messages.map((message) => {
                  const fromVisitor = message.role === "user";

                  return (
                    <li
                      key={message.id}
                      className={cn(
                        "flex max-w-[85%] flex-col gap-0.5",
                        fromVisitor ? "self-end items-end" : "self-start",
                      )}
                    >
                      <span className="text-xs text-muted-foreground">
                        {fromVisitor
                          ? t("admin.adminSupportChats.visitor")
                          : t("admin.adminSupportChats.assistant")}{" "}
                        · {dateTime(message.createdAt)}
                      </span>
                      <p
                        className={cn(
                          "rounded-2xl px-3 py-2 text-sm break-words whitespace-pre-wrap",
                          fromVisitor
                            ? "rounded-br-sm bg-primary text-primary-foreground"
                            : "rounded-bl-sm bg-muted",
                        )}
                      >
                        {message.content}
                      </p>
                    </li>
                  );
                })
              )}
            </ol>

            {error !== null ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}

            <DialogFooter className="items-center gap-3 sm:justify-between">
              <p className="text-xs text-muted-foreground">
                {data.status === "REVIEWED" && data.reviewedByName !== null
                  ? t("admin.adminSupportChats.reviewedBy", {
                      name: data.reviewedByName,
                    })
                  : t.rich("admin.adminSupportChats.fillGapHint", {
                      link: (chunks) => (
                        <Link
                          href={KNOWLEDGE_BASE_HREF}
                          className="font-medium text-foreground underline underline-offset-2"
                        >
                          {chunks}
                        </Link>
                      ),
                    })}
              </p>
              {data.status === "REVIEWED" ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => void setStatus("NEEDS_REVIEW")}
                >
                  {pending
                    ? t("common.shared.saving")
                    : t("admin.adminSupportChats.reopen")}
                </Button>
              ) : (
                <Button
                  type="button"
                  disabled={pending}
                  onClick={() => void setStatus("REVIEWED")}
                >
                  {pending
                    ? t("common.shared.saving")
                    : t("admin.adminSupportChats.markReviewed")}
                </Button>
              )}
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
