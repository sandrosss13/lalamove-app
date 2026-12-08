"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * zomo's staff answer on Messenger and Instagram. Neither link can pre-fill a
 * message, so a click copies the visitor's last question first and tells them
 * to paste it. The link opens in a new tab so a half-filled booking survives.
 */
export const HUMAN_CONTACT_LINKS = {
  messenger: "https://m.me/61595019787280",
  instagram: "https://ig.me/m/zomo.ge",
} as const;

type Channel = keyof typeof HUMAN_CONTACT_LINKS;

const CHANNELS: readonly Channel[] = ["messenger", "instagram"];

/** How long the "copied" note stays, in ms. */
const NOTE_MS = 8000;

export function HumanContact({
  lastQuestion,
  className,
}: {
  /** The visitor's latest message, copied before the link opens. */
  lastQuestion: string | null;
  className?: string;
}) {
  const t = useTranslations("supportChat.human");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), NOTE_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleClick = () => {
    const text = lastQuestion?.trim();
    if (!text || !navigator.clipboard) return;
    // Not awaited: the browser has to open the link inside this click, and a
    // failed copy only means the visitor types the question again.
    navigator.clipboard.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span>{t("label")}</span>
        {CHANNELS.map((channel) => (
          <a
            key={channel}
            href={HUMAN_CONTACT_LINKS[channel]}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleClick}
            className="inline-flex items-center rounded-full border border-line-strong px-2.5 py-0.5 font-medium text-subtle transition-colors hover:border-line-stronger hover:text-paper focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
          >
            {t(channel)}
          </a>
        ))}
      </div>
      <p aria-live="polite" className={cn(!copied && "sr-only")}>
        {copied ? t("copied") : ""}
      </p>
    </div>
  );
}
