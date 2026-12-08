/**
 * The admin Pricing editor's rules (`/admin/pricing/*`): what a vehicle
 * tariff, a helper tariff, a route allowance and a general-config patch may
 * carry, and the percent <-> fraction conversion the pages do at the edge.
 *
 * `src/lib/admin/pricing-validation.ts` is run by the API routes (the real
 * boundary) and by the pages (for faster feedback), so every rule asserted
 * here holds on both sides.
 *
 * **Why this runs with no browser and no database**, as
 * `tests/item-catalogue-admin-validation.spec.ts` does: the module has no
 * `server-only`, no Prisma runtime and no translator. Errors are asserted by
 * message key, which is also what the routes translate.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { DEFAULT_PRICING_CONFIG } from "@/lib/pricing-engine";
import {
  fractionToPercent,
  GENERAL_CONFIG_FIELDS,
  numberFromInput,
  parseGeneralConfigBody,
  parseHelperRules,
  parseHelperTariffBody,
  parseRouteAllowanceBody,
  parseVehicleTariffBody,
  percentToFraction,
  PRICING_BOUNDS,
  ROUTE_ALLOWANCE_PRESETS,
  translatePricingError,
} from "@/lib/admin/pricing-validation";

const K = "admin.pricingValidation";

/** The spec's MINIVAN row — a valid vehicle tariff. */
function minivan(overrides: Record<string, unknown> = {}) {
  return {
    cityBaseFare: 15,
    cityPricePerKm: 0.9,
    cityPricePerMinute: 0.2,
    cityMinimumFare: 25,
    intercityBaseFare: 15,
    intercityPricePerKm: 1.1,
    cityCommissionRate: 0.15,
    intercityCommissionRate: 0.12,
    ...overrides,
  };
}

const RULES = {
  maxHelpers: 4,
  elevatorDiscount: 0.3,
  helperRatePerFloor: 17,
};

const CURRENT_CONFIG = {
  intercityThresholdKm: 40,
  manualQuoteThresholdKm: 600,
  quoteValidityMinutes: 20,
  defaultReturnAllowance: 0.35,
  vatRate: 0.18,
};

function errorKey(result: { error: { key: string } } | { data: unknown }) {
  return "error" in result ? result.error.key : null;
}

test.describe("parseVehicleTariffBody", () => {
  test("accepts the spec's MINIVAN rates unchanged", () => {
    expect(parseVehicleTariffBody(minivan())).toEqual({ data: minivan() });
  });

  test("accepts zero everywhere except the city minimum and intercity per-km", () => {
    const zeros = Object.fromEntries(
      Object.keys(minivan()).map((field) => [field, 0]),
    );
    expect(
      errorKey(
        parseVehicleTariffBody({
          ...zeros,
          cityMinimumFare: 1,
          intercityPricePerKm: 0.1,
        }),
      ),
    ).toBeNull();
  });

  for (const field of ["cityMinimumFare", "intercityPricePerKm"] as const) {
    test(`refuses ${field} = 0 (the engine would quote at ~nothing)`, () => {
      expect(parseVehicleTariffBody(minivan({ [field]: 0 }))).toEqual({
        error: {
          key: `${K}.positiveOutOfRange`,
          values: { field, max: PRICING_BOUNDS.maxMoney },
        },
      });
    });
  }

  test("drops fields it does not know, including the legacy helperFee", () => {
    const result = parseVehicleTariffBody(minivan({ helperFee: 99, id: "x" }));
    expect(result).toEqual({ data: minivan() });
  });

  for (const [field, value] of [
    ["cityBaseFare", -1],
    ["cityPricePerKm", Number.NaN],
    ["cityMinimumFare", "25"],
    ["intercityPricePerKm", PRICING_BOUNDS.maxMoney + 1],
  ] as const) {
    test(`rejects ${field} = ${String(value)}`, () => {
      const result = parseVehicleTariffBody(minivan({ [field]: value }));
      const mustBePositive =
        field === "cityMinimumFare" || field === "intercityPricePerKm";
      expect(result).toEqual({
        error: {
          key: mustBePositive
            ? `${K}.positiveOutOfRange`
            : `${K}.amountOutOfRange`,
          values: { field, max: PRICING_BOUNDS.maxMoney },
        },
      });
    });
  }

  test("rejects a missing field", () => {
    const body: Record<string, unknown> = minivan();
    delete body.intercityBaseFare;
    expect(errorKey(parseVehicleTariffBody(body))).toBe(
      `${K}.amountOutOfRange`,
    );
  });

  test("commission rates are fractions 0..1", () => {
    expect(
      errorKey(parseVehicleTariffBody(minivan({ cityCommissionRate: 1 }))),
    ).toBeNull();
    expect(parseVehicleTariffBody(minivan({ cityCommissionRate: 15 }))).toEqual(
      {
        error: {
          key: `${K}.rateOutOfRange`,
          values: { field: "cityCommissionRate" },
        },
      },
    );
    expect(
      errorKey(
        parseVehicleTariffBody(minivan({ intercityCommissionRate: -0.01 })),
      ),
    ).toBe(`${K}.rateOutOfRange`);
  });

  test("a body without the retired waiting-overtime fields saves", () => {
    expect(parseVehicleTariffBody(minivan())).toEqual({ data: minivan() });
  });

  test("the retired waiting-overtime fields are accepted and ignored", () => {
    // An older admin client may still send them — even malformed. They are
    // dropped, never validated and never written.
    for (const legacy of [
      { freeLoadingMinutes: 30, overtimeRatePerMinute: 0.5 },
      { freeLoadingMinutes: 12.5, overtimeRatePerMinute: null },
      { freeLoadingMinutes: -1, overtimeRatePerMinute: "x" },
    ]) {
      expect(parseVehicleTariffBody(minivan(legacy))).toEqual({
        data: minivan(),
      });
    }
  });

  test("rejects a non-object body", () => {
    for (const body of [null, "x", 3, [minivan()]]) {
      expect(errorKey(parseVehicleTariffBody(body))).toBe(
        `${K}.bodyMustBeObject`,
      );
    }
  });
});

test.describe("parseHelperRules", () => {
  test("accepts the seeded rules", () => {
    expect(parseHelperRules(RULES)).toEqual({ data: RULES });
  });

  test("max helpers is a whole number 1..the booking parser's bound", () => {
    expect(errorKey(parseHelperRules({ ...RULES, maxHelpers: 0 }))).toBe(
      `${K}.wholeOutOfRange`,
    );
    expect(errorKey(parseHelperRules({ ...RULES, maxHelpers: 1 }))).toBeNull();
    expect(
      errorKey(
        parseHelperRules({ ...RULES, maxHelpers: PRICING_BOUNDS.maxHelpers }),
      ),
    ).toBeNull();
    expect(
      errorKey(
        parseHelperRules({
          ...RULES,
          maxHelpers: PRICING_BOUNDS.maxHelpers + 1,
        }),
      ),
    ).toBe(`${K}.wholeOutOfRange`);
  });

  test("the elevator discount is a fraction", () => {
    expect(errorKey(parseHelperRules({ ...RULES, elevatorDiscount: 30 }))).toBe(
      `${K}.rateOutOfRange`,
    );
  });

  test("the retired helper-overtime fields are accepted and ignored", () => {
    // Absent (the current admin page) or present — even malformed — from an
    // older client: the rules parse to the same thing either way.
    expect(parseHelperRules(RULES)).toEqual({ data: RULES });
    for (const legacy of [
      {
        helperIncludedMinutes: 60,
        helperOvertimeIncrementMinutes: 30,
        helperOvertimeFeePerIncrement: 10,
      },
      {
        helperIncludedMinutes: -5,
        helperOvertimeIncrementMinutes: 0,
        helperOvertimeFeePerIncrement: "ten",
      },
    ]) {
      expect(parseHelperRules({ ...RULES, ...legacy })).toEqual({
        data: RULES,
      });
    }
  });

  test("the rate per floor is a finite GEL amount 0..maxHelperRatePerFloor", () => {
    expect(PRICING_BOUNDS.maxHelperRatePerFloor).toBe(1000);
    expect(
      errorKey(parseHelperRules({ ...RULES, helperRatePerFloor: 0 })),
    ).toBeNull();
    expect(parseHelperRules({ ...RULES, helperRatePerFloor: 22.5 })).toEqual({
      data: { ...RULES, helperRatePerFloor: 22.5 },
    });
    expect(
      errorKey(parseHelperRules({ ...RULES, helperRatePerFloor: 1000 })),
    ).toBeNull();
    for (const bad of [
      -1,
      1000.01,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "17",
    ]) {
      expect(parseHelperRules({ ...RULES, helperRatePerFloor: bad })).toEqual({
        error: {
          key: `${K}.amountOutOfRange`,
          values: { field: "helperRatePerFloor", max: 1000 },
        },
      });
    }
    const { helperRatePerFloor: _omitted, ...withoutRate } = RULES;
    void _omitted;
    expect(errorKey(parseHelperRules(withoutRate))).toBe(
      `${K}.amountOutOfRange`,
    );
  });

  test("parseHelperTariffBody takes { rules } and ignores legacy bands", () => {
    expect(parseHelperTariffBody({ rules: RULES })).toEqual({
      data: { rules: RULES },
    });
    expect(
      parseHelperTariffBody({
        bands: [{ minFloor: 0, ratePerHelper: 15 }],
        rules: RULES,
      }),
    ).toEqual({ data: { rules: RULES } });
    expect(errorKey(parseHelperTariffBody({}))).toBe(`${K}.bodyMustBeObject`);
    expect(errorKey(parseHelperTariffBody(null))).toBe(`${K}.bodyMustBeObject`);
  });
});

test.describe("parseRouteAllowanceBody", () => {
  test("accepts a pair in either order (the route normalises it)", () => {
    expect(
      parseRouteAllowanceBody({
        cityA: "TBILISI",
        cityB: "BATUMI",
        allowance: 0.15,
      }),
    ).toEqual({
      data: { cityA: "TBILISI", cityB: "BATUMI", allowance: 0.15 },
    });
  });

  test("an empty return (100%) and 0% are both allowed", () => {
    for (const allowance of [0, 1]) {
      expect(
        errorKey(
          parseRouteAllowanceBody({ cityA: "GORI", cityB: "POTI", allowance }),
        ),
      ).toBeNull();
    }
  });

  test("rejects unknown cities, the same city twice and rates outside 0..1", () => {
    expect(
      errorKey(
        parseRouteAllowanceBody({
          cityA: "LONDON",
          cityB: "TBILISI",
          allowance: 0.3,
        }),
      ),
    ).toBe(`${K}.unknownCity`);
    expect(
      errorKey(
        parseRouteAllowanceBody({
          cityA: "toString",
          cityB: "TBILISI",
          allowance: 0.3,
        }),
      ),
    ).toBe(`${K}.unknownCity`);
    expect(
      errorKey(
        parseRouteAllowanceBody({
          cityA: "TBILISI",
          cityB: "TBILISI",
          allowance: 0.3,
        }),
      ),
    ).toBe(`${K}.citiesMustDiffer`);
    expect(
      errorKey(
        parseRouteAllowanceBody({
          cityA: "TBILISI",
          cityB: "BATUMI",
          allowance: 35,
        }),
      ),
    ).toBe(`${K}.rateOutOfRange`);
  });

  test("the presets are the sheet's 15 / 35 / 65 / 100%", () => {
    expect(ROUTE_ALLOWANCE_PRESETS.map((preset) => preset.allowance)).toEqual([
      0.15, 0.35, 0.65, 1,
    ]);
  });
});

test.describe("parseGeneralConfigBody", () => {
  test("accepts any non-empty subset", () => {
    expect(
      parseGeneralConfigBody({ defaultReturnAllowance: 0.4 }, CURRENT_CONFIG),
    ).toEqual({ data: { defaultReturnAllowance: 0.4 } });
    expect(
      parseGeneralConfigBody(
        {
          intercityThresholdKm: 50,
          manualQuoteThresholdKm: 700,
          quoteValidityMinutes: 30,
        },
        CURRENT_CONFIG,
      ),
    ).toEqual({
      data: {
        intercityThresholdKm: 50,
        manualQuoteThresholdKm: 700,
        quoteValidityMinutes: 30,
      },
    });
  });

  test("ignores unknown fields and refuses an empty patch", () => {
    expect(
      errorKey(parseGeneralConfigBody({ tariffVersion: 99 }, CURRENT_CONFIG)),
    ).toBe(`${K}.nothingToUpdate`);
    expect(errorKey(parseGeneralConfigBody({}, CURRENT_CONFIG))).toBe(
      `${K}.nothingToUpdate`,
    );
  });

  test("thresholds are strictly positive; validity is whole minutes ≥ 1", () => {
    expect(
      errorKey(
        parseGeneralConfigBody({ intercityThresholdKm: 0 }, CURRENT_CONFIG),
      ),
    ).toBe(`${K}.positiveOutOfRange`);
    expect(
      errorKey(
        parseGeneralConfigBody({ quoteValidityMinutes: 0 }, CURRENT_CONFIG),
      ),
    ).toBe(`${K}.wholeOutOfRange`);
    expect(
      errorKey(
        parseGeneralConfigBody({ quoteValidityMinutes: 2.5 }, CURRENT_CONFIG),
      ),
    ).toBe(`${K}.wholeOutOfRange`);
    expect(
      errorKey(
        parseGeneralConfigBody(
          { defaultReturnAllowance: -0.1 },
          CURRENT_CONFIG,
        ),
      ),
    ).toBe(`${K}.rateOutOfRange`);
  });

  test("the manual-quote threshold must stay above the intercity one, against the stored row", () => {
    // Patch alone is fine, but the stored manual threshold (600) is lower.
    expect(
      errorKey(
        parseGeneralConfigBody({ intercityThresholdKm: 600 }, CURRENT_CONFIG),
      ),
    ).toBe(`${K}.manualBelowIntercity`);
    expect(
      errorKey(
        parseGeneralConfigBody({ manualQuoteThresholdKm: 40 }, CURRENT_CONFIG),
      ),
    ).toBe(`${K}.manualBelowIntercity`);
    expect(
      errorKey(
        parseGeneralConfigBody(
          { intercityThresholdKm: 600, manualQuoteThresholdKm: 800 },
          CURRENT_CONFIG,
        ),
      ),
    ).toBeNull();
  });

  test("the VAT rate is a fraction 0..1", () => {
    expect(parseGeneralConfigBody({ vatRate: 0.18 }, CURRENT_CONFIG)).toEqual({
      data: { vatRate: 0.18 },
    });
    expect(parseGeneralConfigBody({ vatRate: 0 }, CURRENT_CONFIG)).toEqual({
      data: { vatRate: 0 },
    });
    expect(parseGeneralConfigBody({ vatRate: 1 }, CURRENT_CONFIG)).toEqual({
      data: { vatRate: 1 },
    });
    for (const bad of [-0.01, 1.01, 18, Number.NaN, "0.18", null]) {
      expect(
        errorKey(parseGeneralConfigBody({ vatRate: bad }, CURRENT_CONFIG)),
      ).toBe(`${K}.rateOutOfRange`);
    }
    expect(GENERAL_CONFIG_FIELDS).toContain("vatRate");
  });

  test("the engine's defaults are themselves valid", () => {
    const {
      intercityThresholdKm,
      manualQuoteThresholdKm,
      quoteValidityMinutes,
      defaultReturnAllowance,
      vatRate,
    } = DEFAULT_PRICING_CONFIG;
    expect(
      errorKey(
        parseGeneralConfigBody(
          {
            intercityThresholdKm,
            manualQuoteThresholdKm,
            quoteValidityMinutes,
            defaultReturnAllowance,
            vatRate,
          },
          CURRENT_CONFIG,
        ),
      ),
    ).toBeNull();
    expect(errorKey(parseHelperRules(DEFAULT_PRICING_CONFIG))).toBeNull();
  });
});

test.describe("percent <-> fraction", () => {
  test("round-trips the figures admins type", () => {
    expect(percentToFraction("12")).toBe(0.12);
    expect(percentToFraction("12.5")).toBe(0.125);
    expect(percentToFraction("7")).toBe(0.07);
    expect(percentToFraction("100")).toBe(1);
    expect(fractionToPercent(0.12)).toBe("12");
    expect(fractionToPercent(0.07)).toBe("7");
    expect(fractionToPercent(0.125)).toBe("12.5");
    expect(fractionToPercent(1)).toBe("100");
  });

  test("blank or junk input is NaN, so the parser rejects it", () => {
    expect(percentToFraction("")).toBeNaN();
    expect(percentToFraction("abc")).toBeNaN();
    expect(numberFromInput("  ")).toBeNaN();
    expect(numberFromInput("2.5")).toBe(2.5);
    expect(
      errorKey(
        parseVehicleTariffBody(minivan({ cityBaseFare: numberFromInput("") })),
      ),
    ).toBe(`${K}.amountOutOfRange`);
  });
});

test.describe("translatePricingError", () => {
  test("swaps a field name for its label before translating", () => {
    const calls: [string, unknown][] = [];
    const t = (key: string, values?: Record<string, string | number>) => {
      calls.push([key, values]);
      return key.startsWith("admin.adminPricing.fields.") ? "LABEL" : "MSG";
    };
    expect(
      translatePricingError(t, {
        key: `${K}.amountOutOfRange`,
        values: { field: "cityBaseFare", max: 10 },
      }),
    ).toBe("MSG");
    expect(calls).toEqual([
      ["admin.adminPricing.fields.cityBaseFare", undefined],
      [`${K}.amountOutOfRange`, { field: "LABEL", max: 10 }],
    ]);
  });

  test("every key the validator can return, and every field label, exists in both catalogs", () => {
    const source = readFileSync(
      join(process.cwd(), "src/lib/admin/pricing-validation.ts"),
      "utf8",
    );
    const keys = [...source.matchAll(/`\$\{K\}\.(\w+)`/g)].map(
      (match) => match[1],
    );
    const fields = [
      ...source.matchAll(
        /read(?:Amount|Whole|Rate|Positive)\(\s*record,\s*"(\w+)"/g,
      ),
    ].map((match) => match[1]);
    const vehicleFields = Object.keys(minivan());

    for (const locale of ["en", "ka"]) {
      const admin = JSON.parse(
        readFileSync(
          join(process.cwd(), `src/messages/${locale}/admin.json`),
          "utf8",
        ),
      ) as {
        pricingValidation: Record<string, string>;
        adminPricing: { fields: Record<string, string> };
      };
      for (const key of keys) {
        expect(
          admin.pricingValidation[key ?? ""],
          `${locale}: ${key}`,
        ).toBeTruthy();
      }
      for (const field of [...fields, ...vehicleFields]) {
        expect(
          admin.adminPricing.fields[field ?? ""],
          `${locale}: ${field}`,
        ).toBeTruthy();
      }
    }
  });
});
