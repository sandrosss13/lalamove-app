"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import type { AdminPricingResponse } from "@/app/api/admin/pricing/route";
import {
  fractionToPercent,
  numberFromInput,
  parseHelperTariffBody,
  percentToFraction,
  PRICING_BOUNDS,
  translatePricingError,
} from "@/lib/admin/pricing-validation";
import { roundCurrency } from "@/lib/pricing-engine";
import { PricingPageFrame } from "@/components/admin/pricing/pricing-page-frame";
import { usePricingSnapshot } from "@/components/admin/pricing/use-pricing-snapshot";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type RulesDraft = {
  /** GEL per floor, per helper. */
  helperRatePerFloor: string;
  maxHelpers: string;
  helperIncludedMinutes: string;
  helperOvertimeIncrementMinutes: string;
  helperOvertimeFeePerIncrement: string;
  /** Percent, 0-100. */
  elevatorDiscount: string;
};

/**
 * The rules inputs in render order, with each input's step. The per-floor
 * rate has its own section above and is not listed here.
 */
const RULE_FIELDS: readonly {
  field: Exclude<keyof RulesDraft, "helperRatePerFloor">;
  step: string;
}[] = [
  { field: "maxHelpers", step: "1" },
  { field: "helperIncludedMinutes", step: "1" },
  { field: "helperOvertimeIncrementMinutes", step: "1" },
  { field: "helperOvertimeFeePerIncrement", step: "0.01" },
  { field: "elevatorDiscount", step: "0.1" },
];

function initialRules(snapshot: AdminPricingResponse): RulesDraft {
  const { config } = snapshot;
  return {
    helperRatePerFloor: String(config.helperRatePerFloor),
    maxHelpers: String(config.maxHelpers),
    helperIncludedMinutes: String(config.helperIncludedMinutes),
    helperOvertimeIncrementMinutes: String(
      config.helperOvertimeIncrementMinutes,
    ),
    helperOvertimeFeePerIncrement: String(config.helperOvertimeFeePerIncrement),
    elevatorDiscount: fractionToPercent(config.elevatorDiscount),
  };
}

/**
 * The floor rate and rules editor. Drafts start from the snapshot and are kept
 * after a save — what was saved is exactly what they hold.
 */
function HelperTariffEditor({
  snapshot,
  onSave,
}: {
  snapshot: AdminPricingResponse;
  onSave: (body: unknown) => Promise<string | null>;
}) {
  const t = useTranslations();
  const tp = useTranslations("admin.adminPricing");
  const [rules, setRules] = useState<RulesDraft>(() => initialRules(snapshot));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function updateRule(field: keyof RulesDraft, value: string) {
    setSaved(false);
    setRules((current) => ({ ...current, [field]: value }));
  }

  async function handleSave() {
    const body = {
      rules: {
        helperRatePerFloor: numberFromInput(rules.helperRatePerFloor),
        maxHelpers: numberFromInput(rules.maxHelpers),
        helperIncludedMinutes: numberFromInput(rules.helperIncludedMinutes),
        helperOvertimeIncrementMinutes: numberFromInput(
          rules.helperOvertimeIncrementMinutes,
        ),
        helperOvertimeFeePerIncrement: numberFromInput(
          rules.helperOvertimeFeePerIncrement,
        ),
        elevatorDiscount: percentToFraction(rules.elevatorDiscount),
      },
    };
    // Same parser as the route — this copy is for faster feedback only.
    const parsed = parseHelperTariffBody(body);
    if ("error" in parsed) {
      setError(translatePricingError(t, parsed.error));
      return;
    }
    setPending(true);
    setError(null);
    const failure = await onSave(parsed.data);
    setPending(false);
    setError(failure);
    setSaved(failure === null);
  }

  // The worked example under the rate input: 2 helpers on floor 3.
  const exampleRate = numberFromInput(rules.helperRatePerFloor);
  const exampleTotal = Number.isFinite(exampleRate)
    ? roundCurrency(2 * 3 * exampleRate)
    : null;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold">{tp("floorRate")}</h2>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="helper-rule-helperRatePerFloor">
            {tp("fields.helperRatePerFloor")}
          </Label>
          <Input
            id="helper-rule-helperRatePerFloor"
            type="number"
            min={0}
            max={PRICING_BOUNDS.maxHelperRatePerFloor}
            step="0.01"
            value={rules.helperRatePerFloor}
            disabled={pending}
            className="h-8 w-32 tabular-nums"
            onChange={(event) =>
              updateRule("helperRatePerFloor", event.target.value)
            }
          />
          <p className="text-xs text-muted-foreground">
            {tp("hints.helperRatePerFloor", {
              rate: Number.isFinite(exampleRate)
                ? exampleRate
                : rules.helperRatePerFloor,
              total: exampleTotal ?? "—",
            })}
          </p>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold">{tp("helperRules")}</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {RULE_FIELDS.map(({ field, step }) => (
            <div key={field} className="flex flex-col gap-1.5">
              <Label htmlFor={`helper-rule-${field}`}>
                {tp(`fields.${field}`)}
              </Label>
              <Input
                id={`helper-rule-${field}`}
                type="number"
                min={0}
                step={step}
                value={rules[field]}
                disabled={pending}
                className="h-8 w-32 tabular-nums"
                onChange={(event) => updateRule(field, event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {tp(`hints.${field}`, { max: PRICING_BOUNDS.maxHelpers })}
              </p>
            </div>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending} onClick={() => void handleSave()}>
          {pending ? tp("saving") : tp("saveHelperTariff")}
        </Button>
        {saved ? (
          <span role="status" className="text-sm text-muted-foreground">
            {tp("saved")}
          </span>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * `/admin/pricing/helpers` — the helper tariff, all on `PricingConfig`: the
 * rate per floor, per helper (`helperRatePerFloor`; a stop's helper fee is
 * helpers × floor × rate, the ground floor free) and the helper rules (max
 * helpers per location, included minutes, overtime increment and fee,
 * elevator discount).
 *
 * Saved together in one `PUT /api/admin/pricing/helpers`, which bumps the
 * tariff version and is audit-logged.
 */
export default function AdminPricingHelpersPage() {
  const t = useTranslations("admin.adminPricing");
  const { snapshot, loadError, save } = usePricingSnapshot();

  return (
    <PricingPageFrame
      intro={t("helpersIntro")}
      snapshot={snapshot}
      loadError={loadError}
    >
      {(data) => (
        <HelperTariffEditor
          snapshot={data}
          onSave={(body) => save("/api/admin/pricing/helpers", "PUT", body)}
        />
      )}
    </PricingPageFrame>
  );
}
