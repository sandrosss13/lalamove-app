"use client";

import { useEffect, useId, useState, type KeyboardEvent } from "react";

import { SUPPORT_CHAT_AI_ENABLED } from "@/lib/support-chat/contract";

import { SupportContactForm } from "./contact-form";
import { SupportChat } from "./support-chat";

/**
 * The floating widget's panel: a 380×560 card above the launcher on `sm` and
 * up, full-screen below it. Loaded with `next/dynamic` only once the launcher
 * is first opened, so the chat's code is not part of any page's first paint.
 *
 * Kept mounted (just hidden) after it is closed, so an answer that is still
 * streaming finishes and the conversation is there when it is reopened.
 */
export default function SupportChatPanel({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const titleId = useId();
  // Focusing the input on a phone pops the keyboard over half the chat before
  // the visitor has read anything, so only fine pointers get it.
  const [finePointer] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(pointer: fine)").matches,
  );

  // Full-screen on mobile: stop the page behind from scrolling.
  useEffect(() => {
    if (!open || !window.matchMedia("(max-width: 639px)").matches) return;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, [open]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      hidden={!open}
      onKeyDown={handleKeyDown}
      className="fixed inset-0 z-[60] flex flex-col overflow-hidden bg-ink shadow-[0_24px_60px_-12px_rgba(0,0,0,0.35)] sm:inset-auto sm:right-6 sm:bottom-[calc(var(--support-chat-bottom,1.5rem)+4.25rem)] sm:z-40 sm:h-[min(560px,calc(100dvh-var(--support-chat-bottom,1.5rem)-6rem))] sm:w-[380px] sm:rounded-2xl sm:border sm:border-line-strong"
    >
      {SUPPORT_CHAT_AI_ENABLED ? (
        <SupportChat
          variant="floating"
          onClose={onClose}
          titleId={titleId}
          autoFocusInput={open && finePointer}
          className="h-full"
        />
      ) : (
        <SupportContactForm
          variant="floating"
          onClose={onClose}
          titleId={titleId}
          autoFocusInput={open && finePointer}
          className="h-full"
        />
      )}
    </div>
  );
}
