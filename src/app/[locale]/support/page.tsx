import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { resolveRouteLocale, type LocaleRouteParams } from "@/i18n/server";
import { MessageContent } from "@/components/support-chat/message-content";
import { SupportContactForm } from "@/components/support-chat/contact-form";
import { SupportChat } from "@/components/support-chat/support-chat";
import { SUPPORT_CHAT_AI_ENABLED } from "@/lib/support-chat/contract";

export async function generateMetadata({
  params,
}: {
  params: LocaleRouteParams;
}): Promise<Metadata> {
  const locale = await resolveRouteLocale(params);
  const t = await getTranslations({ locale, namespace: "supportChat.page" });

  return {
    title: t("metaTitle"),
    description: t(
      SUPPORT_CHAT_AI_ENABLED ? "description" : "contactDescription",
    ),
    // A conversation, not content: nothing here for a search result to show.
    // The middleware's `X-Robots-Tag` says the same.
    robots: { index: false, follow: true },
  };
}

/**
 * `/support` — the support chat as a page of its own, for a link from an email,
 * the footer or an answer the assistant gives. The same `SupportChat` the
 * floating widget opens, embedded; the floating button hides itself here
 * (`src/components/support-chat/visibility.ts`).
 *
 * Exempt from the pre-launch gate (`isUnderConstructionExempt`), so it works
 * while the rest of the client site shows "coming soon".
 */
export default async function SupportPage({
  params,
}: {
  params: LocaleRouteParams;
}) {
  const locale = await resolveRouteLocale(params);
  const t = await getTranslations({ locale, namespace: "supportChat.page" });

  return (
    <main
      data-landing-page=""
      className="flex min-h-[calc(100dvh-4rem)] flex-col bg-ink font-body text-paper"
    >
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6 sm:py-10">
        <div className="flex flex-col gap-2">
          <p className="font-price text-[11px] tracking-[.18em] text-accent uppercase">
            {t("title")}
          </p>
          {/* `leading-[1.15]`: Mkhedruli descenders touch the next line at 1. */}
          <h1 className="font-display text-[clamp(26px,4vw,40px)] leading-[1.15] font-semibold tracking-[-0.035em]">
            {t("heading")}
          </h1>
          <div className="max-w-xl text-[15px] leading-relaxed text-subtle">
            <MessageContent
              content={t(SUPPORT_CHAT_AI_ENABLED ? "intro" : "contactIntro")}
            />
          </div>
        </div>
        {SUPPORT_CHAT_AI_ENABLED ? (
          <SupportChat
            variant="embedded"
            className="h-[calc(100dvh-20rem)] max-h-[720px] min-h-[440px] overflow-hidden rounded-2xl border border-line-strong shadow-[0_24px_60px_-24px_rgba(0,0,0,0.25)]"
          />
        ) : (
          <SupportContactForm
            variant="embedded"
            className="overflow-hidden rounded-2xl border border-line-strong shadow-[0_24px_60px_-24px_rgba(0,0,0,0.25)]"
          />
        )}
      </div>
    </main>
  );
}
