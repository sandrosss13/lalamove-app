"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";

import { ZomoSymbol } from "@/components/brand/zomo-logo";
import { cn } from "@/lib/utils";

import { HUMAN_CONTACT_LINKS } from "./human-contact";

type Channel = keyof typeof HUMAN_CONTACT_LINKS;

const CHANNELS: readonly Channel[] = ["messenger", "instagram"];

const ICON_BUTTON =
  "inline-flex size-9 items-center justify-center rounded-full text-subtle transition-colors hover:bg-surface-sunken hover:text-paper focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none";

/**
 * Support without the AI assistant: the visitor writes their question, picks
 * Messenger or Instagram, and staff answer there. Neither link can pre-fill a
 * message, so the click copies the question first and the form tells them to
 * paste it. The link opens in a new tab so a half-filled booking survives.
 */
export function SupportContactForm({
  variant,
  onClose,
  titleId,
  autoFocusInput = false,
  className,
}: {
  variant: "floating" | "embedded";
  onClose?: () => void;
  titleId?: string;
  autoFocusInput?: boolean;
  className?: string;
}) {
  const t = useTranslations("supportChat");
  const fallbackTitleId = useId();
  const headingId = titleId ?? fallbackTitleId;
  const inputId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"idle" | "copied" | "copyFailed">(
    "idle",
  );

  useEffect(() => {
    if (autoFocusInput) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [autoFocusInput]);

  const handleClick = () => {
    const text = message.trim();
    if (!text) return;
    if (!navigator.clipboard) {
      setStatus("copyFailed");
      return;
    }
    // Not awaited: the browser must open the link inside this click.
    navigator.clipboard.writeText(text).then(
      () => setStatus("copied"),
      () => setStatus("copyFailed"),
    );
  };

  const empty = message.trim().length === 0;

  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "flex min-h-0 flex-col bg-ink font-body text-paper",
        className,
      )}
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-line-hairline px-4 py-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface ring-1 ring-line-hairline">
          <ZomoSymbol decorative className="size-5" />
        </span>
        <h2
          id={headingId}
          className="min-w-0 flex-1 truncate font-display text-[15px] leading-tight font-semibold tracking-[-0.01em]"
        >
          {t("header.title")}
        </h2>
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

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-5">
        <label
          htmlFor={inputId}
          className="font-display text-lg leading-snug font-semibold tracking-[-0.02em]"
        >
          {t("empty.greeting")}
        </label>
        <textarea
          ref={inputRef}
          id={inputId}
          value={message}
          onChange={(event) => {
            setMessage(event.target.value);
            setStatus("idle");
          }}
          rows={5}
          maxLength={2000}
          placeholder={t("composer.placeholder")}
          className="min-h-32 w-full resize-y rounded-2xl border border-line-strong bg-surface-raised px-3.5 py-3 text-base leading-6 text-paper outline-none transition-colors placeholder:text-faintest focus:border-accent sm:text-sm"
        />

        <div className="flex flex-col gap-2">
          <p className="text-sm text-subtle">{t("contact.channelLabel")}</p>
          <div className="grid grid-cols-2 gap-2">
            {CHANNELS.map((channel) => (
              <a
                key={channel}
                href={empty ? undefined : HUMAN_CONTACT_LINKS[channel]}
                target="_blank"
                rel="noopener noreferrer"
                aria-disabled={empty}
                onClick={handleClick}
                className={cn(
                  "inline-flex items-center justify-center rounded-full px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:outline-none",
                  empty
                    ? "cursor-not-allowed bg-surface-sunken text-faintest"
                    : "bg-accent text-on-accent hover:bg-accent-hover",
                )}
              >
                {t(`human.${channel}`)}
              </a>
            ))}
          </div>
        </div>

        <p
          aria-live="polite"
          className={cn(
            "text-[13px] leading-snug",
            status === "copyFailed" ? "text-accent" : "text-faint",
          )}
        >
          {status === "copied"
            ? t("human.copied")
            : status === "copyFailed"
              ? t("contact.copyFailed")
              : t("contact.hint")}
        </p>
      </div>
    </section>
  );
}
