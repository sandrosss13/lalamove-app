import { getTranslations } from "next-intl/server";

import { cn } from "@/lib/utils";

/**
 * Store listings of the zomo Driver app. Neither is public yet (Android is on
 * internal testing, iOS is pending), so both are `null` and their badges read
 * "Coming soon". Fill a URL in here and that badge becomes a link.
 */
export const DRIVER_APP_STORE_URLS: {
  googlePlay: string | null;
  appStore: string | null;
} = {
  googlePlay: null,
  appStore: null,
};

/** Store names are brands: the same in every language. */
const STORES = [
  { key: "googlePlay", name: "Google Play", lead: "getItOn" },
  { key: "appStore", name: "App Store", lead: "downloadOn" },
] as const;

/**
 * The Google Play / App Store badges, on a night background (the hero and the
 * app panel are both dark in either theme).
 */
export async function DriverAppStoreBadges({
  className,
}: {
  className?: string;
}) {
  const t = await getTranslations("driversPage.app");

  return (
    <ul
      aria-label={t("storesLabel")}
      className={cn("m-0 flex list-none flex-wrap gap-2.5 p-0", className)}
    >
      {STORES.map((store) => {
        const url = DRIVER_APP_STORE_URLS[store.key];
        const badge =
          "flex min-w-[160px] flex-col rounded-xl px-[18px] py-2.5 leading-snug";

        return (
          <li key={store.key}>
            {url ? (
              <a
                href={url}
                rel="noreferrer"
                className={cn(
                  badge,
                  "bg-home-on-night text-home-night transition-opacity hover:opacity-90",
                )}
              >
                <span className="text-[11px] text-[#62665f]">
                  {t(store.lead)}
                </span>
                <span className="font-semibold">{store.name}</span>
              </a>
            ) : (
              <span
                className={cn(
                  badge,
                  "border border-[#3a3d40] text-home-on-night",
                )}
              >
                <span className="text-[11px] text-[#a9aaa5]">{store.name}</span>
                <span className="font-semibold">{t("comingSoon")}</span>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
