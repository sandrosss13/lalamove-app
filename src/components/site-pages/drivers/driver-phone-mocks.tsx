import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";

import { cn } from "@/lib/utils";

/**
 * Illustrative phone screens of the zomo Driver app. They carry no real
 * amounts or addresses — places are city names only and every amount is a
 * neutral "₾ —" — and each is one `role="img"` with a text description, so a
 * screen reader hears the description rather than the mock's fragments.
 *
 * The screens use fixed light colours in both themes: they picture the app,
 * and they sit on a night background either way.
 */

const NO_AMOUNT = "₾ —";

function PhoneFrame({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex justify-center">
      <div
        role="img"
        aria-label={label}
        className={cn(
          "rounded-[40px] bg-home-city p-3.5 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.6)]",
          className,
        )}
      >
        <div className="flex flex-col gap-3.5 rounded-[28px] bg-[#f4f4f2] p-5 text-[#08090a]">
          {children}
        </div>
      </div>
    </div>
  );
}

/** The hero's phone: a job offer with its route, cargo and fixed payout. */
export async function JobOfferPhone() {
  const t = await getTranslations("driversPage.jobOffer");

  return (
    <PhoneFrame label={t("label")} className="w-[min(300px,100%)]">
      <p className="m-0 text-[12px] tracking-[0.08em] text-[#62665f] uppercase">
        {t("newOffer")}
      </p>
      <div className="flex flex-col gap-3 rounded-[18px] bg-white p-4">
        <div className="flex items-start gap-2.5">
          <span className="mt-1 size-2.5 shrink-0 rounded-full border-2 border-[#08090a]" />
          <div>
            <p className="m-0 text-[12px] text-[#62665f]">{t("pickup")}</p>
            <p className="m-0 mt-0.5 text-[14px] font-semibold">
              {t("pickupPlace")}
            </p>
          </div>
        </div>
        <div className="flex items-start gap-2.5">
          <span className="mt-1 size-2.5 shrink-0 rounded-full bg-home-accent" />
          <div>
            <p className="m-0 text-[12px] text-[#62665f]">{t("dropOff")}</p>
            <p className="m-0 mt-0.5 text-[14px] font-semibold">
              {t("dropOffPlace")}
            </p>
          </div>
        </div>
        <p className="m-0 text-[13px] text-[#62665f]">{t("cargo")}</p>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] text-[#62665f]">{t("fixedPayout")}</span>
        <span className="text-[30px] font-bold tracking-[-0.02em]">
          {NO_AMOUNT}
        </span>
      </div>
      <div className="flex gap-2">
        <span className="flex-1 rounded-full border border-[#e4e4e1] p-3 text-center text-[14px] font-semibold">
          {t("decline")}
        </span>
        <span className="flex-1 rounded-full bg-[#08090a] p-3 text-center text-[14px] font-semibold text-[#f4f4f2]">
          {t("accept")}
        </span>
      </div>
    </PhoneFrame>
  );
}

/** Relative bar heights of the decorative weekly chart (no values behind them). */
const WEEK_BARS = ["40%", "70%", "55%", "90%", "30%"];

/**
 * The app panel's phone: the earnings screen. Payouts go straight to the
 * driver's bank account, so there is no balance or withdraw button.
 */
export async function EarningsPhone() {
  const t = await getTranslations("driversPage.earningsPhone");

  return (
    <PhoneFrame label={t("label")} className="w-[min(270px,100%)] p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="font-bold">{t("earnings")}</span>
        <span className="rounded-full bg-home-accent px-2.5 py-1 text-[12px] font-semibold">
          {t("online")}
        </span>
      </div>
      <div className="rounded-[18px] bg-[#08090a] p-[18px] text-[#f4f4f2]">
        <p className="m-0 text-[12px] text-[#a9aaa5]">{t("paidOut")}</p>
        <p className="m-0 mt-1 text-[28px] font-bold">{NO_AMOUNT}</p>
        <p className="m-0 mt-2.5 text-[12px] text-[#cfcfcb]">{t("bankNote")}</p>
      </div>
      <p className="m-0 mt-1 text-[12px] tracking-[0.06em] text-[#62665f] uppercase">
        {t("thisWeek")}
      </p>
      <div className="flex h-[70px] items-end gap-2">
        {WEEK_BARS.map((height, index) => (
          <span
            key={index}
            style={{ height }}
            className={cn(
              "flex-1 rounded",
              index === 3 ? "bg-[#08090a]" : "bg-[#e4e4e1]",
            )}
          />
        ))}
      </div>
      {[t("tripOne"), t("tripTwo")].map((trip) => (
        <div
          key={trip}
          className="flex justify-between gap-3 rounded-[14px] bg-white px-3.5 py-3 text-[13px]"
        >
          <span>{trip}</span>
          <strong>{NO_AMOUNT}</strong>
        </div>
      ))}
    </PhoneFrame>
  );
}
