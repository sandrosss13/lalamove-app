/**
 * The "Commercial products" catalogue migrations:
 * `20261207120000_commercial_item_groups` (enum values) and
 * `20261207120100_commercial_item_catalogue` (retire EVENT_EQUIPMENT, seed rows).
 *
 * Pure, like `tests/marketing-consent.spec.ts`: no browser, no server, no
 * database. The SQL is read from disk and its VALUES rows parsed, so a typo'd
 * figure, a clashing code or an INSERT in the enum migration fails here rather
 * than at `prisma migrate deploy`.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { CARGO_MEASUREMENT_BOUNDS } from "@/lib/cargo";

function readMigration(name: string): string {
  return readFileSync(
    join(process.cwd(), "prisma", "migrations", name, "migration.sql"),
    "utf8",
  );
}

const ENUM_MIGRATION = readMigration("20261207120000_commercial_item_groups");
const SEED_MIGRATION = readMigration(
  "20261207120100_commercial_item_catalogue",
);
const ORIGINAL_SEED = readMigration("20261013090100_seed_item_catalogue");

const COMMERCIAL_GROUPS = [
  "COMMERCIAL_AUTOMOTIVE",
  "COMMERCIAL_PHARMA",
  "COMMERCIAL_FOOD_BEVERAGE",
  "COMMERCIAL_OTHER",
];

type SeedRow = {
  code: string;
  group: string;
  weightKg: number;
  lengthM: number;
  widthM: number;
  heightM: number;
  handlingTags: string;
  cargoCategory: string;
};

/**
 * Pulls the fields this spec checks out of each VALUES row. The pattern is
 * anchored on the fixed column order every seed migration uses (code, group,
 * labels, synonym arrays, then the four figures), so a row written in a
 * different shape simply does not match and the row-count assertion fails.
 */
const ROW_PATTERN =
  /\(gen_random_uuid\(\)::text, '([A-Z0-9_]+)', '([A-Z_]+)'::"ItemGroup", '(?:[^']|'')*', '(?:[^']|'')*', ARRAY\[[^\]]*\]::TEXT\[\], ARRAY\[[^\]]*\]::TEXT\[\], ([\d.]+), ([\d.]+), ([\d.]+), ([\d.]+), (?:true|false), (?:true|false), (?:NULL|'[A-Z_]+'::"ChassisType"), (ARRAY\[[^\]]*\])::"CargoHandlingTag"\[\], '([A-Z_]+)'::"CargoCategory"/g;

function parseRows(sql: string): SeedRow[] {
  return [...sql.matchAll(ROW_PATTERN)].map((m) => ({
    code: m[1] ?? "",
    group: m[2] ?? "",
    weightKg: Number(m[3]),
    lengthM: Number(m[4]),
    widthM: Number(m[5]),
    heightM: Number(m[6]),
    handlingTags: m[7] ?? "",
    cargoCategory: m[8] ?? "",
  }));
}

const rows = parseRows(SEED_MIGRATION);

test.describe("enum migration", () => {
  test("only adds the four values, with no data change", () => {
    expect(ENUM_MIGRATION).not.toMatch(/\bINSERT\b/i);
    expect(ENUM_MIGRATION).not.toMatch(/\bUPDATE\b/i);
    for (const group of COMMERCIAL_GROUPS) {
      expect(ENUM_MIGRATION).toContain(
        `ALTER TYPE "ItemGroup" ADD VALUE IF NOT EXISTS '${group}';`,
      );
    }
    expect(ENUM_MIGRATION).not.toMatch(/\b(BEFORE|AFTER) '/);
  });
});

test.describe("seed migration", () => {
  test("never overwrites an existing row", () => {
    expect(SEED_MIGRATION).toContain('ON CONFLICT ("code") DO NOTHING');
  });

  test("deactivates the retired event-equipment entries", () => {
    expect(SEED_MIGRATION).toMatch(
      /UPDATE "ItemCatalogEntry"\s+SET "active" = false, "updatedAt" = CURRENT_TIMESTAMP\s+WHERE "group" = 'EVENT_EQUIPMENT'::"ItemGroup" AND "active" = true;/,
    );
  });

  test("seeds 21 rows, all in the commercial groups, all retail stock", () => {
    expect(rows).toHaveLength(21);
    for (const row of rows) {
      expect(COMMERCIAL_GROUPS).toContain(row.group);
      expect(row.cargoCategory).toBe("RETAIL_STOCK");
    }
    for (const group of COMMERCIAL_GROUPS) {
      expect(rows.some((r) => r.group === group)).toBe(true);
    }
  });

  test("codes are unique and do not clash with the original catalogue", () => {
    const codes = rows.map((r) => r.code);
    expect(new Set(codes).size).toBe(codes.length);

    const original = new Set(parseRows(ORIGINAL_SEED).map((r) => r.code));
    // Guards the parser itself: the original seed has 61 rows.
    expect(original.size).toBe(61);
    for (const code of codes) {
      expect(original.has(code), code).toBe(false);
    }
  });

  test("figures are length >= width and inside the cargo bounds", () => {
    const b = CARGO_MEASUREMENT_BOUNDS;
    const within = (v: number, r: { min: number; max: number }) =>
      v >= r.min && v <= r.max;
    for (const row of rows) {
      expect(row.lengthM, row.code).toBeGreaterThanOrEqual(row.widthM);
      expect(within(row.weightKg, b.cargoWeightKg), row.code).toBe(true);
      expect(within(row.lengthM, b.cargoLengthM), row.code).toBe(true);
      expect(within(row.widthM, b.cargoWidthM), row.code).toBe(true);
      expect(within(row.heightM, b.cargoHeightM), row.code).toBe(true);
    }
  });

  test("the car battery carries no handling tags", () => {
    const battery = rows.find((r) => r.code === "CAR_BATTERY");
    expect(battery).toBeDefined();
    expect(battery?.handlingTags).toBe("ARRAY[]");
  });
});
