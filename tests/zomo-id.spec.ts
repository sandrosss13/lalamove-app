/**
 * Zomo IDs (`src/lib/zomo-id.ts`): the prefix each kind of account carries, the
 * `IC-100001` display form, and reading an ID back out of whatever staff type
 * into a search box.
 *
 * Pure, like `tests/admin-order-filters.spec.ts`: no browser, no server, no
 * database. The module's Prisma imports are type-only — keep it that way.
 */

import { expect, test } from "@playwright/test";

import {
  ZOMO_NUMBER_MAX,
  clientZomoIdPrefix,
  driverZomoIdPrefix,
  formatClientZomoId,
  formatDriverZomoId,
  formatGuestZomoId,
  formatZomoId,
  parseZomoId,
} from "@/lib/zomo-id";

test.describe("client Zomo IDs", () => {
  test("INDIVIDUAL is IC, BUSINESS is BC", () => {
    expect(clientZomoIdPrefix("INDIVIDUAL")).toBe("IC");
    expect(clientZomoIdPrefix("BUSINESS")).toBe("BC");
    expect(
      formatClientZomoId({ accountType: "INDIVIDUAL", zomoNumber: 100001 }),
    ).toBe("IC-100001");
    expect(
      formatClientZomoId({ accountType: "BUSINESS", zomoNumber: 100002 }),
    ).toBe("BC-100002");
  });
});

test.describe("driver Zomo IDs", () => {
  test("an independent driver's prefix follows their account type", () => {
    expect(
      driverZomoIdPrefix({ accountType: "INDIVIDUAL", companyId: null }),
    ).toBe("ZI");
    expect(
      driverZomoIdPrefix({
        accountType: "INDIVIDUAL_ENTREPRENEUR",
        companyId: null,
      }),
    ).toBe("ZE");
    expect(
      driverZomoIdPrefix({ accountType: "BUSINESS", companyId: null }),
    ).toBe("ZB");
  });

  test("a fleet's driver is ZBD whatever their own account type", () => {
    for (const accountType of [
      "INDIVIDUAL",
      "INDIVIDUAL_ENTREPRENEUR",
      "BUSINESS",
    ] as const) {
      expect(
        formatDriverZomoId({
          accountType,
          companyId: "c1",
          zomoNumber: 100004,
        }),
      ).toBe("ZBD-100004");
    }
  });

  test("leaving the fleet changes the letters, never the number", () => {
    const driver = { accountType: "INDIVIDUAL" as const, zomoNumber: 100007 };
    expect(formatDriverZomoId({ ...driver, companyId: "c1" })).toBe(
      "ZBD-100007",
    );
    expect(formatDriverZomoId({ ...driver, companyId: null })).toBe(
      "ZI-100007",
    );
  });
});

test.describe("guest Zomo IDs", () => {
  test("a guest is GC", () => {
    expect(formatGuestZomoId({ zomoNumber: 100005 })).toBe("GC-100005");
    expect(formatZomoId("GC", 100005)).toBe("GC-100005");
  });
});

test.describe("parseZomoId", () => {
  test("reads every prefix, as displayed", () => {
    for (const prefix of ["IC", "BC", "ZI", "ZE", "ZB", "ZBD", "GC"] as const) {
      expect(parseZomoId(`${prefix}-100001`)).toEqual({
        prefix,
        number: 100001,
      });
    }
  });

  test("round-trips every formatter", () => {
    const ids = [
      formatClientZomoId({ accountType: "BUSINESS", zomoNumber: 100010 }),
      formatDriverZomoId({
        accountType: "BUSINESS",
        companyId: null,
        zomoNumber: 100011,
      }),
      formatDriverZomoId({
        accountType: "BUSINESS",
        companyId: "c1",
        zomoNumber: 100012,
      }),
      formatGuestZomoId({ zomoNumber: 100013 }),
    ];
    expect(ids.map((id) => parseZomoId(id))).toEqual([
      { prefix: "BC", number: 100010 },
      { prefix: "ZB", number: 100011 },
      { prefix: "ZBD", number: 100012 },
      { prefix: "GC", number: 100013 },
    ]);
  });

  test("is case-insensitive, trims, and does not need the dash", () => {
    expect(parseZomoId("zbd100004")).toEqual({ prefix: "ZBD", number: 100004 });
    expect(parseZomoId("  ic-100001 ")).toEqual({
      prefix: "IC",
      number: 100001,
    });
    expect(parseZomoId("Ze 100002")).toEqual({ prefix: "ZE", number: 100002 });
    expect(parseZomoId("gc - 100003")).toEqual({
      prefix: "GC",
      number: 100003,
    });
  });

  test("ZB followed by digits is ZB, not a mangled ZBD", () => {
    expect(parseZomoId("ZB100004")).toEqual({ prefix: "ZB", number: 100004 });
    expect(parseZomoId("ZBD-100004")).toEqual({
      prefix: "ZBD",
      number: 100004,
    });
  });

  test("accepts a bare number, with a null prefix", () => {
    expect(parseZomoId("100001")).toEqual({ prefix: null, number: 100001 });
    expect(parseZomoId("0100001")).toEqual({ prefix: null, number: 100001 });
  });

  test("refuses unknown prefixes, other text and empty input", () => {
    for (const input of [
      "",
      "   ",
      "IC-",
      "IC",
      "XX-100001",
      "GE-48210", // an order reference, not an account
      "ICC-100001",
      "IC-10a001",
      "IC-100001x",
      "giorgi",
      "+995555123456",
      "IC-1.5",
      "IC--100001",
    ]) {
      expect(parseZomoId(input), input).toBeNull();
    }
  });

  test("refuses zero and numbers no integer column can hold", () => {
    expect(parseZomoId("IC-0")).toBeNull();
    expect(parseZomoId(String(ZOMO_NUMBER_MAX))).toEqual({
      prefix: null,
      number: ZOMO_NUMBER_MAX,
    });
    expect(parseZomoId(String(ZOMO_NUMBER_MAX + 1))).toBeNull();
    expect(parseZomoId("IC-99999999999999999999")).toBeNull();
  });
});
