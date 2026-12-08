"use client";

import { MessageCircle, X } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { isSupportChatHost, isSupportChatLauncherPath } from "./visibility";

const loadPanel = () => import("./support-chat-panel");

/** Not server-rendered and not fetched until the button is first used. */
const SupportChatPanel = dynamic(loadPanel, { ssr: false });

/**
 * Fixed bars at the bottom of a page (the booking form's price/submit bar)
 * mark themselves with this attribute; the button sits above the tallest one
 * rather than covering its "Book" button.
 */
const AVOID_SELECTOR = "[data-support-chat-avoid]";

/** Gap between the button and the viewport edge (or a bar), in px. */
const EDGE_GAP = 24;
const BAR_GAP = 12;

/** Height of whatever fixed bar is pinned to the bottom of the viewport. */
function measureBottomBars(): number {
  let tallest = 0;
  for (const element of document.querySelectorAll<HTMLElement>(
    AVOID_SELECTOR,
  )) {
    const rect = element.getBoundingClientRect();
    if (rect.height > 0 && rect.bottom >= window.innerHeight - 1) {
      tallest = Math.max(tallest, rect.height);
    }
  }
  return tallest;
}

/**
 * The floating "chat with support" button and its panel, mounted once in the
 * locale layout. Decides for itself whether to show (see `visibility.ts`):
 * hidden in the back office, the driver hub, on `/support` and on the
 * merchant/admin hosts.
 */
export function SupportChatLauncher() {
  const t = useTranslations("supportChat.launcher");
  const pathname = usePathname();
  const buttonRef = useRef<HTMLButtonElement>(null);

  // The host is only known in the browser; rendering nothing until then also
  // keeps the server HTML (shared between visitors by ISR) free of it.
  const [hostAllowed, setHostAllowed] = useState(false);
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const [bottom, setBottom] = useState(EDGE_GAP);

  useEffect(() => {
    setHostAllowed(isSupportChatHost(window.location.hostname));
  }, []);

  const visible = hostAllowed && isSupportChatLauncherPath(pathname);

  // Following a link from the full-screen (mobile) panel should show the page
  // it leads to, so a navigation closes it there. Desktop keeps it open.
  useEffect(() => {
    if (window.matchMedia("(max-width: 639px)").matches) setOpen(false);
  }, [pathname]);

  // Track bottom bars as the page changes (the booking form renders its bar
  // after hydration, and can grow it).
  useEffect(() => {
    if (!visible) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const bar = measureBottomBars();
        setBottom(bar > 0 ? bar + BAR_GAP : EDGE_GAP);
      });
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [visible, pathname]);

  const close = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => buttonRef.current?.focus());
  }, []);

  if (!visible) return null;

  const toggle = () => {
    setEverOpened(true);
    setOpen((current) => !current);
  };

  return (
    <div
      style={{ "--support-chat-bottom": `${bottom}px` } as React.CSSProperties}
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        // Warm the panel's chunk as soon as the visitor shows intent.
        onPointerEnter={() => void loadPanel()}
        onFocus={() => void loadPanel()}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={open ? t("close") : t("open")}
        title={open ? t("close") : t("open")}
        className={cn(
          "fixed right-4 bottom-[var(--support-chat-bottom)] z-40 inline-flex size-14 items-center justify-center rounded-full bg-accent text-on-accent shadow-[0_10px_30px_rgba(255,90,31,0.35)] transition-[transform,background-color] duration-200 hover:-translate-y-0.5 hover:bg-accent-hover focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-ink focus-visible:outline-none sm:right-6",
          // Full-screen on mobile: the panel's own close button takes over.
          open && "max-sm:hidden",
        )}
      >
        {open ? (
          <X aria-hidden className="size-6" />
        ) : (
          <MessageCircle aria-hidden className="size-6" />
        )}
      </button>
      {everOpened ? <SupportChatPanel open={open} onClose={close} /> : null}
    </div>
  );
}
