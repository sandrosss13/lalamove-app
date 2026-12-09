"use client";

import {
  ArrowUp,
  Loader2,
  MessageCirclePlus,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import { ZomoSymbol } from "@/components/brand/zomo-logo";
import { isAppLocale } from "@/i18n/routing";
import {
  SUPPORT_CHAT_MAX_MESSAGE_LENGTH,
  type ChatLocale,
} from "@/lib/support-chat/contract";
import { cn } from "@/lib/utils";

import { HumanContact } from "./human-contact";
import { MessageContent } from "./message-content";
import {
  useSupportChat,
  type ChatMessage,
  type SupportChatError,
} from "./use-support-chat";

/** Errors that end the conversation: the fix is a new one, not a retry. */
const RESTART_ERRORS: ReadonlySet<SupportChatError> = new Set([
  "conversation_full",
  "not_found",
]);

/** The counter appears once a message is this close to the limit. */
const COUNTER_THRESHOLD = Math.floor(SUPPORT_CHAT_MAX_MESSAGE_LENGTH * 0.8);

/** Tallest the input grows before it scrolls, in px (about six lines). */
const COMPOSER_MAX_HEIGHT = 144;

const ICON_BUTTON =
  "inline-flex size-9 items-center justify-center rounded-full text-subtle transition-colors hover:bg-surface-sunken hover:text-paper focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40";

export type SupportChatProps = {
  /**
   * `floating` — the widget panel (header with a close button).
   * `embedded` — the `/support` page (no close button, fills its container).
   */
  variant: "floating" | "embedded";
  /** Floating only: closes the panel. */
  onClose?: () => void;
  /** Focus the input on mount (desktop) — the panel opening is a user action. */
  autoFocusInput?: boolean;
  /** For the enclosing dialog's `aria-labelledby`. */
  titleId?: string;
  className?: string;
};

export function SupportChat({
  variant,
  onClose,
  autoFocusInput = false,
  titleId,
  className,
}: SupportChatProps) {
  const t = useTranslations("supportChat");
  const rawLocale = useLocale();
  const locale: ChatLocale = isAppLocale(rawLocale) ? rawLocale : "ka";
  const chat = useSupportChat(locale);

  const fallbackTitleId = useId();
  const headingId = titleId ?? fallbackTitleId;
  const inputId = useId();

  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Whether the list should follow new content. Off once the reader scrolls
  // up to re-read something; back on when they send or scroll to the end.
  const stickToBottom = useRef(true);

  const streaming = chat.status === "streaming";
  const restoring = chat.status === "restoring";
  const isEmpty = chat.messages.length === 0;
  const lastQuestion =
    chat.messages.findLast((message) => message.role === "user")?.content ??
    null;

  const focusInput = useCallback(() => {
    // After the current render, so a just-enabled input can take focus.
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  useEffect(() => {
    if (autoFocusInput) focusInput();
  }, [autoFocusInput, focusInput]);

  // Auto-grow the input. Measured in JS rather than `field-sizing: content`,
  // which Firefox and older Safari do not support.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, COMPOSER_MAX_HEIGHT)}px`;
  }, [draft]);

  // Follow the conversation as it streams.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && stickToBottom.current) list.scrollTop = list.scrollHeight;
  }, [chat.messages, chat.activity, chat.error, streaming, restoring]);

  const handleScroll = () => {
    const list = listRef.current;
    if (!list) return;
    stickToBottom.current =
      list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  };

  const submit = async (text: string) => {
    if (streaming || restoring || !chat.canContinue || !text.trim()) return;
    stickToBottom.current = true;
    setDraft("");
    const accepted = await chat.send(text);
    // Rejected before the server took it: give the text back to edit/retry.
    if (!accepted) setDraft((current) => (current === "" ? text : current));
    focusInput();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      void submit(draft);
    }
  };

  const startNew = () => {
    chat.reset();
    setDraft("");
    stickToBottom.current = true;
    focusInput();
  };

  const showCounter = draft.length >= COUNTER_THRESHOLD;
  const sendDisabled =
    streaming || restoring || !chat.canContinue || draft.trim() === "";

  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "flex min-h-0 flex-col bg-ink font-body text-paper",
        className,
      )}
    >
      {/* Header */}
      <header className="flex shrink-0 items-center gap-3 border-b border-line-hairline px-4 py-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface ring-1 ring-line-hairline">
          <ZomoSymbol decorative className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2
            id={headingId}
            className="truncate font-display text-[15px] leading-tight font-semibold tracking-[-0.01em]"
          >
            {t("header.title")}
          </h2>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-faint">
            <Sparkles aria-hidden className="size-3 text-accent" />
            {t("header.subtitle")}
          </p>
        </div>
        <button
          type="button"
          onClick={startNew}
          disabled={isEmpty && !chat.error}
          className={ICON_BUTTON}
          aria-label={t("header.newConversation")}
          title={t("header.newConversation")}
        >
          <MessageCirclePlus aria-hidden className="size-[18px]" />
        </button>
        {variant === "floating" && onClose ? (
          <button
            type="button"
            onClick={onClose}
            className={ICON_BUTTON}
            aria-label={t("header.close")}
            title={t("header.close")}
          >
            <X aria-hidden className="size-[18px]" />
          </button>
        ) : null}
      </header>

      {/* Messages */}
      <div
        ref={listRef}
        onScroll={handleScroll}
        role="log"
        aria-label={t("messages.listLabel")}
        aria-live="polite"
        // Announce a finished answer once, not every streamed fragment.
        aria-busy={streaming || restoring}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"
      >
        {restoring ? (
          <p className="flex items-center justify-center gap-2 py-10 text-sm text-faint">
            <Loader2 aria-hidden className="size-4 animate-spin" />
            {t("messages.restoring")}
          </p>
        ) : isEmpty ? (
          <EmptyState />
        ) : (
          <ol className="flex flex-col gap-3">
            {chat.messages.map((message, index) => (
              <MessageBubble
                key={message.id}
                message={message}
                pending={
                  streaming &&
                  index === chat.messages.length - 1 &&
                  message.role === "assistant"
                }
                activity={chat.activity ? t(`activity.${chat.activity}`) : null}
              />
            ))}
          </ol>
        )}

        {chat.error ? (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-line-accent bg-surface px-3.5 py-3 text-sm text-paper"
          >
            <MessageContent
              content={t(`errors.${chat.error}`, {
                max: SUPPORT_CHAT_MAX_MESSAGE_LENGTH,
              })}
            />
            <div className="mt-2.5 flex flex-wrap gap-2">
              {RESTART_ERRORS.has(chat.error) ? (
                <button
                  type="button"
                  onClick={startNew}
                  className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:outline-none"
                >
                  <RotateCcw aria-hidden className="size-3.5" />
                  {t("errors.startNew")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={chat.dismissError}
                  className="rounded-full border border-line-strong px-3 py-1 text-[13px] text-subtle transition-colors hover:border-line-stronger hover:text-paper focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                >
                  {t("errors.dismiss")}
                </button>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* Composer */}
      {chat.canContinue ? (
        <form
          className="shrink-0 border-t border-line-hairline px-3 pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(draft);
          }}
        >
          <label htmlFor={inputId} className="sr-only">
            {t("composer.label")}
          </label>
          <div className="flex items-end gap-2 rounded-2xl border border-line-strong bg-surface-raised py-1.5 pr-1.5 pl-3.5 transition-colors focus-within:border-accent">
            <textarea
              ref={inputRef}
              id={inputId}
              rows={1}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleKeyDown}
              maxLength={SUPPORT_CHAT_MAX_MESSAGE_LENGTH}
              placeholder={t("composer.placeholder")}
              enterKeyHint="send"
              className="max-h-36 min-h-9 flex-1 resize-none bg-transparent py-1.5 text-base leading-6 text-paper outline-none placeholder:text-faintest sm:text-sm"
            />
            <button
              type="submit"
              disabled={sendDisabled}
              aria-label={t("composer.send")}
              title={t("composer.send")}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent transition-colors hover:bg-accent-hover focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-surface-sunken disabled:text-faintest"
            >
              {streaming ? (
                <Loader2 aria-hidden className="size-4 animate-spin" />
              ) : (
                <ArrowUp aria-hidden className="size-[18px]" />
              )}
            </button>
          </div>
          {showCounter ? (
            <div className="flex min-h-6 items-center justify-end px-1 pt-1 text-[11px] text-faintest">
              <span
                aria-live="polite"
                className={cn(
                  "tabular-nums",
                  draft.length >= SUPPORT_CHAT_MAX_MESSAGE_LENGTH &&
                    "font-semibold text-accent",
                )}
              >
                {t("composer.counter", {
                  count: draft.length,
                  max: SUPPORT_CHAT_MAX_MESSAGE_LENGTH,
                })}
              </span>
            </div>
          ) : null}
        </form>
      ) : null}

      {/* Staff contact */}
      <footer
        className={cn(
          "shrink-0 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] text-[11px] leading-snug text-faint",
          chat.canContinue ? "pt-2.5" : "border-t border-line-hairline pt-3",
        )}
      >
        <HumanContact lastQuestion={lastQuestion} />
      </footer>
    </section>
  );
}

function EmptyState() {
  const t = useTranslations("supportChat");
  return (
    <p className="py-2 font-display text-lg leading-snug font-semibold tracking-[-0.02em]">
      {t("empty.greeting")}
    </p>
  );
}

function MessageBubble({
  message,
  pending,
  activity,
}: {
  message: ChatMessage;
  pending: boolean;
  activity: string | null;
}) {
  const t = useTranslations("supportChat");
  const isUser = message.role === "user";

  return (
    <li className={cn("flex", isUser ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
          isUser
            ? "rounded-br-md bg-accent text-on-accent [&_a]:text-on-accent [&_a]:underline"
            : "rounded-bl-md border border-line-hairline bg-surface text-paper",
        )}
      >
        <span className="sr-only">
          {isUser ? t("messages.you") : t("messages.assistant")}:{" "}
        </span>
        {message.content ? <MessageContent content={message.content} /> : null}
        {pending && (!message.content || activity) ? (
          <div
            className={cn(
              "flex items-center gap-2 text-xs text-faint",
              message.content && "mt-2",
            )}
          >
            {message.content ? null : (
              <TypingDots label={t("messages.typing")} />
            )}
            {activity ? <span>{activity}</span> : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function TypingDots({ label }: { label: string }) {
  return (
    <span role="status" aria-label={label} className="flex gap-1 py-1.5">
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          aria-hidden
          className="size-1.5 animate-bounce rounded-full bg-faint"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </span>
  );
}
