"use client";

import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import {
  formatKg,
  loadBucketLimits,
  vehiclesFittingLoad,
} from "@/lib/vehicles-page";

/**
 * The interactive layer of `/vehicles`: the hero's "Which vehicle do I need?"
 * helper, the duty-class filter and each card's highlight. The cards
 * themselves are server-rendered (the whole catalogue stays in the HTML);
 * these components only share one bit of state — the picked load and class —
 * through `VehiclesFitProvider`, which wraps the page so the hero aside and
 * the grid below it can see each other.
 */

/** What the client layer knows about one vehicle type. */
export type FitVehicle = {
  code: string;
  /** Localized display name, resolved on the server. */
  name: string;
  maxPayloadKg: number;
  category: string;
};

type VehiclesFitState = {
  vehicles: FitVehicle[];
  /** The picked "Up to N kg" limit, or `null` while none is picked. */
  loadKg: number | null;
  setLoadKg: (value: number | null) => void;
  /** The duty class shown, or `null` for all of them. */
  category: string | null;
  setCategory: (value: string | null) => void;
  fitCodes: ReadonlySet<string>;
};

const VehiclesFitContext = createContext<VehiclesFitState | null>(null);

export function VehiclesFitProvider({
  vehicles,
  children,
}: {
  vehicles: FitVehicle[];
  children: ReactNode;
}) {
  const [loadKg, setLoadKg] = useState<number | null>(null);
  const [category, setCategory] = useState<string | null>(null);

  const value = useMemo<VehiclesFitState>(() => {
    const fitting =
      loadKg === null ? [] : vehiclesFittingLoad(vehicles, loadKg);
    return {
      vehicles,
      loadKg,
      setLoadKg,
      category,
      setCategory,
      fitCodes: new Set(fitting.map((vehicle) => vehicle.code)),
    };
  }, [vehicles, loadKg, category]);

  return (
    <VehiclesFitContext.Provider value={value}>
      {children}
    </VehiclesFitContext.Provider>
  );
}

function useVehiclesFit(): VehiclesFitState | null {
  return useContext(VehiclesFitContext);
}

/**
 * The hero aside: weight choices taken from the real payloads on the page.
 * Picking one highlights the cards rated for it and names them; picking it
 * again clears the pick.
 */
export function WhichVehicleHelper() {
  const fit = useVehiclesFit();
  const t = useTranslations("vehiclesCatalogue.helper");
  const format = useFormatter();
  const locale = useLocale();

  if (!fit || fit.vehicles.length === 0) {
    return null;
  }

  const limits = loadBucketLimits(
    fit.vehicles.map((vehicle) => vehicle.maxPayloadKg),
  );
  const suggested = fit.vehicles
    .filter((vehicle) => fit.fitCodes.has(vehicle.code))
    .map((vehicle) => vehicle.name);

  return (
    <div className="flex flex-col gap-3.5 rounded-[20px] bg-home-city p-6 text-home-on-night">
      <p className="m-0 text-[17px] font-semibold">{t("title")}</p>
      <p id="vehicles-load-question" className="m-0 text-[14px] text-[#a9aaa5]">
        {t("question")}
      </p>
      <div
        role="group"
        aria-labelledby="vehicles-load-question"
        className="flex flex-wrap gap-2"
      >
        {limits.map((limit) => {
          const on = fit.loadKg === limit;
          return (
            <button
              key={limit}
              type="button"
              aria-pressed={on}
              onClick={() => fit.setLoadKg(on ? null : limit)}
              className={cn(
                "min-h-11 cursor-pointer rounded-full border border-[#3a3d40] px-4 py-2.5 text-[14px] transition-colors",
                on
                  ? "bg-home-on-night text-home-night"
                  : "bg-transparent text-home-on-night hover:border-home-on-night",
              )}
            >
              {t("upTo", { kg: formatKg(limit, locale) })}
            </button>
          );
        })}
      </div>
      <p aria-live="polite" className="m-0 text-[15px]">
        {suggested.length > 0 ? (
          <>
            {t("suggest")}{" "}
            <strong className="font-semibold text-home-accent">
              {format.list(suggested, { type: "disjunction" })}
            </strong>
          </>
        ) : (
          <span className="text-[#a9aaa5]">{t("prompt")}</span>
        )}
      </p>
    </div>
  );
}

/**
 * The sticky "Jump to a duty class" bar: All plus each class on the page.
 * Filters the grid in place; every card stays in the HTML.
 */
export function DutyClassFilter({
  label,
  classes,
}: {
  label: string;
  classes: { category: string; title: string }[];
}) {
  const fit = useVehiclesFit();
  const t = useTranslations("vehiclesCatalogue");

  if (!fit || classes.length < 2) {
    return null;
  }

  const options: { value: string | null; title: string }[] = [
    { value: null, title: t("allClasses") },
    ...classes.map((entry) => ({ value: entry.category, title: entry.title })),
  ];

  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap items-center gap-2.5"
    >
      <span aria-hidden="true" className="mr-1.5 text-[14px] text-home-muted">
        {label}
      </span>
      {options.map((option) => {
        const on = fit.category === option.value;
        return (
          <button
            key={option.value ?? "all"}
            type="button"
            aria-pressed={on}
            onClick={() => fit.setCategory(option.value)}
            className={cn(
              "min-h-11 cursor-pointer rounded-full px-[18px] py-2.5 text-[14px] font-semibold transition-colors",
              on
                ? "bg-home-btn-bg text-home-btn-fg"
                : "bg-home-surface text-home-ink hover:bg-home-chip",
            )}
          >
            {option.title}
          </button>
        );
      })}
    </div>
  );
}

/**
 * One card's `<li>`: hidden when the filter leaves its class out, ringed in
 * orange with a "Fits your load" badge when the helper picks it. The card's
 * content is server-rendered and passed in as `children`.
 */
export function VehicleCardFrame({
  code,
  category,
  className,
  children,
}: {
  code: string;
  category: string;
  className?: string;
  children: ReactNode;
}) {
  const fit = useVehiclesFit();
  const t = useTranslations("vehiclesCatalogue");
  const hidden = fit?.category != null && fit.category !== category;
  const fits = fit?.fitCodes.has(code) ?? false;

  return (
    <li
      hidden={hidden}
      data-fits-load={fits ? "" : undefined}
      className={cn(
        "relative",
        className,
        fits &&
          "outline-[3px] -outline-offset-[3px] outline-home-accent outline-solid",
      )}
    >
      {children}
      {fits ? (
        <span className="absolute top-4 right-4 rounded-full bg-home-accent px-2.5 py-1.5 text-[12px] font-semibold text-home-night">
          {t("fitsBadge")}
        </span>
      ) : null}
    </li>
  );
}
