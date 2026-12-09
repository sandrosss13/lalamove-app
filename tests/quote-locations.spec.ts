/**
 * The optional `pickupLocation`/`dropoffLocation` fields of `parseQuoteFields`:
 * the exact points the booking form's Places pick resolved to, which
 * `estimateDelivery` prices from in place of geocoding the address text.
 *
 * They are pricing inputs, so the parser is strict: a present location must be
 * `{ lat, lng }` of two finite numbers inside Georgia. Absent or `null` is the
 * old behaviour — the server geocodes that address.
 *
 * Pure functions only — no browser, no server, no database. (Importing
 * `src/lib/pricing.ts` constructs the shared PrismaClient, but Prisma connects
 * lazily and nothing here issues a query.)
 */

import { expect, test } from "@playwright/test";

import { isWithinGeorgia } from "@/lib/geo";
import { parseQuoteFields } from "@/lib/pricing";

const base = {
  pickupAddress: "Rustaveli Ave 1, Tbilisi",
  dropoffAddress: "Chavchavadze Ave 2, Tbilisi",
  vehicleTypeCode: "MINIVAN",
  cargoCategory: "FURNITURE_FURNISHINGS",
};

/** Central Tbilisi and central Batumi — both well inside the bounding box. */
const TBILISI = { lat: 41.6938, lng: 44.8015 };
const BATUMI = { lat: 41.6168, lng: 41.6367 };

test.describe("parseQuoteFields locations", () => {
  test("accepts valid points and passes them through", () => {
    const result = parseQuoteFields({
      ...base,
      pickupLocation: TBILISI,
      dropoffLocation: BATUMI,
    });
    expect("data" in result).toBe(true);
    if (!("data" in result)) return;
    expect(result.data.pickupLocation).toEqual(TBILISI);
    expect(result.data.dropoffLocation).toEqual(BATUMI);
  });

  test("drops extra properties rather than carrying them into the quote", () => {
    const result = parseQuoteFields({
      ...base,
      pickupLocation: { ...TBILISI, label: "home" },
    });
    expect("data" in result).toBe(true);
    if (!("data" in result)) return;
    expect(result.data.pickupLocation).toEqual(TBILISI);
  });

  test("absent or null means no location (the server geocodes)", () => {
    for (const fields of [
      {},
      { pickupLocation: null, dropoffLocation: null },
      { pickupLocation: TBILISI }, // one end only
    ]) {
      const result = parseQuoteFields({ ...base, ...fields });
      expect("data" in result).toBe(true);
      if (!("data" in result)) return;
      expect(result.data.dropoffLocation).toBeNull();
    }
  });

  test("refuses a point outside Georgia", () => {
    const outside = [
      { lat: 40.1792, lng: 44.4991 }, // Yerevan
      { lat: 55.7558, lng: 37.6173 }, // Moscow
      { lat: 0, lng: 0 },
      { lat: 44.8015, lng: 41.6938 }, // Tbilisi with lat/lng swapped
    ];
    for (const location of outside) {
      expect(
        "error" in parseQuoteFields({ ...base, pickupLocation: location }),
      ).toBe(true);
      expect(
        "error" in parseQuoteFields({ ...base, dropoffLocation: location }),
      ).toBe(true);
    }
  });

  test("refuses non-finite or mistyped coordinates and bad shapes", () => {
    const bad: unknown[] = [
      { lat: Number.NaN, lng: 44.8 },
      { lat: 41.7, lng: Number.POSITIVE_INFINITY },
      { lat: "41.7", lng: "44.8" },
      { lat: 41.7 },
      [41.7, 44.8],
      "41.7,44.8",
      41.7,
      true,
    ];
    for (const location of bad) {
      expect(
        "error" in parseQuoteFields({ ...base, pickupLocation: location }),
      ).toBe(true);
    }
  });

  test("names the offending field in the English message", () => {
    const result = parseQuoteFields({
      ...base,
      dropoffLocation: { lat: 0, lng: 0 },
    });
    expect("error" in result && result.error).toContain("dropoffLocation");
  });
});

test.describe("isWithinGeorgia", () => {
  test("includes the bounding box's edges and excludes just past them", () => {
    expect(isWithinGeorgia({ lat: 41.0, lng: 39.8 })).toBe(true);
    expect(isWithinGeorgia({ lat: 43.7, lng: 46.8 })).toBe(true);
    expect(isWithinGeorgia({ lat: 40.99, lng: 44 })).toBe(false);
    expect(isWithinGeorgia({ lat: 42, lng: 46.81 })).toBe(false);
  });
});
