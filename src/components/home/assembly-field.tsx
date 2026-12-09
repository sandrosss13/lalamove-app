"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";

import { formatGel } from "@/components/home/booking-format";
import {
  PICK_CARD_IDLE_CLASSES,
  PICK_CARD_SELECTED_CLASSES,
} from "@/components/home/booking-form-primitives";
import type { AssemblyEligibleLine } from "@/components/home/item-list-lines";
import {
  ASSEMBLY_SERVICE_KINDS,
  type AssemblyServiceKind,
} from "@/lib/orders/assembly";

/**
 * Step 7's furniture disassembly / assembly block, under the helpers. One row
 * per eligible item line (`assemblyEligibleLines`): None (default),
 * Disassembly, Assembly, or Disassembly & reassembly, each with its per-unit
 * price. The prices are a preview from the catalogue; the quote below is the
 * server's own figure. Native radios behind cells, like the helper picker.
 *
 * Renders nothing when no listed item offers the service.
 */

const OPTION_CLASSES =
  "relative flex min-h-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-1.5 text-center transition-colors has-[:focus-visible]:border-accent has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-accent/20";

const OPTION_KEYS: Record<AssemblyServiceKind | "NONE", string> = {
  NONE: "assemblyNone",
  DISASSEMBLY: "assemblyDisassembly",
  ASSEMBLY: "assemblyAssembly",
  DISASSEMBLY_REASSEMBLY: "assemblyBoth",
};

export function AssemblyField({
  lines,
  onChange,
  disabled = false,
}: {
  lines: readonly AssemblyEligibleLine[];
  onChange: (lineId: string, service: AssemblyServiceKind | null) => void;
  disabled?: boolean;
}): React.ReactElement | null {
  const t = useTranslations("home.bookingForm");

  if (lines.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-3" data-assembly-field="">
      <p className="text-[0.8125rem] font-medium text-paper">
        {t("assemblyTitle")}
      </p>
      <div className="flex flex-col gap-3">
        {lines.map((line) => (
          <AssemblyLine
            key={line.id}
            line={line}
            disabled={disabled}
            onChange={(service) => onChange(line.id, service)}
          />
        ))}
      </div>
      <p className="text-xs leading-snug text-muted">{t("assemblyHint")}</p>
    </div>
  );
}

function AssemblyLine({
  line,
  onChange,
  disabled,
}: {
  line: AssemblyEligibleLine;
  onChange: (service: AssemblyServiceKind | null) => void;
  disabled: boolean;
}) {
  const t = useTranslations("home.bookingForm");
  const groupName = useId();
  const title =
    line.quantity > 1 ? `${line.label} × ${line.quantity}` : line.label;
  const options: (AssemblyServiceKind | null)[] = [
    null,
    ...ASSEMBLY_SERVICE_KINDS,
  ];
  const lineTotal =
    line.selected === null
      ? null
      : Math.round(line.prices[line.selected] * line.quantity * 100) / 100;

  return (
    <fieldset
      className="flex flex-col gap-2.5 rounded-xl border border-line px-3 py-3"
      disabled={disabled}
      data-assembly-line={line.id}
    >
      <legend className="sr-only">{`${t("assemblyTitle")} — ${title}`}</legend>
      <div
        aria-hidden="true"
        className="flex items-baseline justify-between gap-3"
      >
        <p className="min-w-0 truncate text-[0.8125rem] font-medium text-paper">
          {title}
        </p>
        {lineTotal !== null ? (
          <p className="shrink-0 font-price text-xs font-semibold text-accent tabular-nums">
            {formatGel(lineTotal)}
          </p>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {options.map((option) => {
          const selected = option === line.selected;
          const name = t(OPTION_KEYS[option ?? "NONE"]);
          const price = option === null ? null : line.prices[option];
          return (
            <label
              key={option ?? "NONE"}
              className={`${OPTION_CLASSES} ${
                selected
                  ? `${PICK_CARD_SELECTED_CLASSES} text-accent`
                  : `${PICK_CARD_IDLE_CLASSES} text-paper`
              }`}
            >
              <input
                type="radio"
                name={groupName}
                value={option ?? ""}
                checked={selected}
                onChange={() => onChange(option)}
                aria-label={
                  price === null
                    ? name
                    : `${name}, ${t("assemblyPerItem", { price: formatGel(price) })}`
                }
                className="sr-only"
              />
              <span aria-hidden="true" className="text-xs font-semibold">
                {name}
              </span>
              {price !== null ? (
                <span
                  aria-hidden="true"
                  className="font-price text-[0.6875rem] text-muted tabular-nums"
                >
                  {line.quantity > 1
                    ? t("assemblyPerItem", { price: formatGel(price) })
                    : formatGel(price)}
                </span>
              ) : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
