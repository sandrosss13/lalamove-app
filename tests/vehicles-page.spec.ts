/**
 * The public `/vehicles` page and its admin rules — ordering, the cooling line,
 * volume, the PATCH field validation and the legacy nav href mapping.
 *
 * Pure functions over plain objects: `src/lib/vehicles-page.ts` has no Prisma
 * or `server-only` import, so no browser, database or server is involved.
 */

import { expect, test } from "@playwright/test";

import { migrateLegacyNavHref } from "@/lib/admin/home-page-content";
import { isIndexablePath } from "@/lib/seo/site";
import {
  cargoVolumeM3,
  coolingRegime,
  formatTemperatureC,
  orderForVehiclesPage,
  parseVehicleSpecFields,
  parseVehiclesPageCopy,
  parseVehiclesPageFields,
  readVehiclesPageCopy,
} from "@/lib/vehicles-page";

test.describe("orderForVehiclesPage", () => {
  test("drops hidden types, orders by category, position, then label", () => {
    const rows = [
      {
        code: "H1",
        label: "Box",
        category: "HEAVY_DUTY",
        homepageSortOrder: 0,
        showOnVehiclesPage: true,
      },
      {
        code: "M2",
        label: "Zeta",
        category: "MEDIUM_DUTY",
        homepageSortOrder: 1,
        showOnVehiclesPage: true,
      },
      {
        code: "M1",
        label: "Alpha",
        category: "MEDIUM_DUTY",
        homepageSortOrder: 1,
        showOnVehiclesPage: true,
      },
      {
        code: "M0",
        label: "Last",
        category: "MEDIUM_DUTY",
        homepageSortOrder: 0,
        showOnVehiclesPage: true,
      },
      {
        code: "HIDDEN",
        label: "Hidden",
        category: "MEDIUM_DUTY",
        homepageSortOrder: 0,
        showOnVehiclesPage: false,
      },
    ];

    expect(orderForVehiclesPage(rows).map((row) => row.code)).toEqual([
      "M0",
      "M1",
      "M2",
      "H1",
    ]);
  });
});

test.describe("coolingRegime", () => {
  test("a stored range wins over the body", () => {
    expect(
      coolingRegime({
        minTempC: -18,
        maxTempC: 4,
        bodyTypes: ["REFRIGERATED"],
      }),
    ).toEqual({ kind: "range", minTempC: -18, maxTempC: 4 });
  });

  test("one bound reads from / up to", () => {
    expect(
      coolingRegime({ minTempC: -5, maxTempC: null, bodyTypes: [] }),
    ).toEqual({ kind: "from", minTempC: -5 });
    expect(
      coolingRegime({ minTempC: null, maxTempC: 8, bodyTypes: [] }),
    ).toEqual({ kind: "upTo", maxTempC: 8 });
  });

  test("falls back to the body type", () => {
    expect(
      coolingRegime({
        minTempC: null,
        maxTempC: null,
        bodyTypes: ["DRY_BOX", "REFRIGERATED"],
      }),
    ).toEqual({ kind: "refrigerated" });
    expect(
      coolingRegime({ minTempC: null, maxTempC: null, bodyTypes: ["DRY_BOX"] }),
    ).toEqual({ kind: "none" });
  });

  test("temperatures print with a true minus and explicit plus", () => {
    expect(formatTemperatureC(-18)).toBe("−18 °C");
    expect(formatTemperatureC(4)).toBe("+4 °C");
    expect(formatTemperatureC(0)).toBe("0 °C");
  });
});

test.describe("cargoVolumeM3", () => {
  test("multiplies the box and omits an open body", () => {
    expect(
      cargoVolumeM3({ cargoLengthM: 3, cargoWidthM: 2, cargoHeightM: 2 }),
    ).toBe(12);
    expect(
      cargoVolumeM3({ cargoLengthM: 6, cargoWidthM: 2.4, cargoHeightM: 0 }),
    ).toBeNull();
  });
});

test.describe("parseVehiclesPageFields", () => {
  const none = { minTempC: null, maxTempC: null };

  test("accepts a valid range and trims blurbs, empty clears", () => {
    expect(
      parseVehiclesPageFields(
        {
          minTempC: -18,
          maxTempC: 4,
          descriptionEn: "  Cold van ",
          descriptionKa: "  ",
        },
        none,
      ),
    ).toEqual({
      data: {
        minTempC: -18,
        maxTempC: 4,
        descriptionEn: "Cold van",
        descriptionKa: null,
      },
    });
  });

  test("refuses out-of-range, non-numeric and inverted temperatures", () => {
    expect(parseVehiclesPageFields({ minTempC: -60 }, none)).toMatchObject({
      error: { code: "temperatureInvalid", field: "minTempC" },
    });
    expect(parseVehiclesPageFields({ maxTempC: "4" }, none)).toMatchObject({
      error: { code: "temperatureInvalid", field: "maxTempC" },
    });
    expect(parseVehiclesPageFields({ minTempC: 5, maxTempC: 2 }, none)).toEqual(
      {
        error: { code: "temperatureOrder" },
      },
    );
  });

  test("checks one changed bound against the stored other bound", () => {
    expect(
      parseVehiclesPageFields({ minTempC: 10 }, { minTempC: -18, maxTempC: 4 }),
    ).toEqual({ error: { code: "temperatureOrder" } });
    expect(
      parseVehiclesPageFields(
        { maxTempC: null },
        { minTempC: -18, maxTempC: 4 },
      ),
    ).toEqual({ data: { maxTempC: null } });
  });

  test("showOnVehiclesPage must be a boolean", () => {
    expect(
      parseVehiclesPageFields({ showOnVehiclesPage: "yes" }, none),
    ).toMatchObject({
      error: { code: "notBoolean" },
    });
  });
});

test.describe("parseVehicleSpecFields", () => {
  test("accepts sane values and normalises body order", () => {
    expect(
      parseVehicleSpecFields({
        maxPayloadKg: 1500,
        cargoLengthM: 3.2,
        cargoWidthM: 1.8,
        cargoHeightM: 0,
        loadingAccessType: "TAIL_LIFT",
        bodyTypes: ["REFRIGERATED", "DRY_BOX"],
      }),
    ).toEqual({
      data: {
        maxPayloadKg: 1500,
        cargoLengthM: 3.2,
        cargoWidthM: 1.8,
        cargoHeightM: 0,
        loadingAccessType: "TAIL_LIFT",
        bodyTypes: ["DRY_BOX", "REFRIGERATED"],
      },
    });
  });

  test("refuses zero, negative, huge and non-numeric figures", () => {
    for (const body of [
      { maxPayloadKg: 0 },
      { maxPayloadKg: -1 },
      { maxPayloadKg: 1e9 },
      { cargoLengthM: "3" },
      { cargoWidthM: Number.NaN },
    ]) {
      expect(parseVehicleSpecFields(body)).toMatchObject({
        error: { code: "specNumberInvalid" },
      });
    }
    expect(parseVehicleSpecFields({ cargoHeightM: -1 })).toMatchObject({
      error: { code: "heightInvalid" },
    });
  });

  test("validates enums and body lists", () => {
    expect(parseVehicleSpecFields({ loadingAccessType: "ROOF" })).toEqual({
      error: { code: "loadingAccessInvalid" },
    });
    for (const bodyTypes of [
      [],
      ["DRY_BOX", "DRY_BOX"],
      ["TANKER"],
      "DRY_BOX",
    ]) {
      expect(parseVehicleSpecFields({ bodyTypes })).toEqual({
        error: { code: "bodyTypesInvalid" },
      });
    }
  });
});

test.describe("vehicles page copy", () => {
  test("parses strings, trims, and enforces limits", () => {
    expect(parseVehiclesPageCopy({ heading: " Fleet ", intro: "" })).toEqual({
      data: { heading: "Fleet", intro: "", seoTitle: "", seoDescription: "" },
    });
    expect(parseVehiclesPageCopy({ seoTitle: "x".repeat(71) })).toEqual({
      error: { field: "seoTitle", max: 70 },
    });
    expect(parseVehiclesPageCopy({ heading: 5 })).toMatchObject({
      error: { field: "heading" },
    });
  });

  test("reads a malformed stored row as defaults", () => {
    expect(readVehiclesPageCopy(null).heading).toBe("");
    expect(readVehiclesPageCopy({ heading: 3, intro: "Hi" })).toEqual({
      heading: "",
      intro: "Hi",
      seoTitle: "",
      seoDescription: "",
    });
  });
});

test.describe("nav and indexing", () => {
  test("legacy #vehicles hrefs open the vehicles page", () => {
    expect(migrateLegacyNavHref("#vehicles")).toBe("/vehicles");
    expect(migrateLegacyNavHref("#how")).toBe("#how");
    expect(migrateLegacyNavHref("/pages/about")).toBe("/pages/about");
  });

  test("/vehicles is indexable on the client host only once ungated", () => {
    expect(isIndexablePath("CLIENT", "/vehicles", false)).toBe(true);
    expect(isIndexablePath("CLIENT", "/vehicles", true)).toBe(false);
    expect(isIndexablePath("MERCHANT", "/vehicles", false)).toBe(false);
  });
});
