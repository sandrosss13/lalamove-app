/**
 * The `/vehicles` "Which vehicle do I need?" helper: weight choices derived
 * from the real payloads, and which types a picked load highlights.
 * Pure functions — no browser, database or server.
 */

import { expect, test } from "@playwright/test";

import {
  formatKg,
  loadBucketLimits,
  vehiclesFittingLoad,
} from "@/lib/vehicles-page";

test.describe("loadBucketLimits", () => {
  test("distinct positive payloads, ascending", () => {
    expect(loadBucketLimits([3500, 800, 1500, 800, 0, Number.NaN])).toEqual([
      800, 1500, 3500,
    ]);
  });

  test("past the cap, keeps the lightest and heaviest, spread between", () => {
    expect(loadBucketLimits([800, 1000, 1500, 3000, 5000, 10000], 4)).toEqual([
      800, 1500, 3000, 10000,
    ]);
  });

  test("nothing in, nothing out", () => {
    expect(loadBucketLimits([])).toEqual([]);
  });
});

test.describe("vehiclesFittingLoad", () => {
  const rows = [
    { code: "VAN", maxPayloadKg: 800 },
    { code: "REEFER_VAN", maxPayloadKg: 800 },
    { code: "BOX", maxPayloadKg: 1500 },
    { code: "TRUCK", maxPayloadKg: 10000 },
  ];
  const codes = (loadKg: number) =>
    vehiclesFittingLoad(rows, loadKg).map((row) => row.code);

  test("every type sharing the smallest payload that carries the load", () => {
    expect(codes(800)).toEqual(["VAN", "REEFER_VAN"]);
    expect(codes(500)).toEqual(["VAN", "REEFER_VAN"]);
    expect(codes(1200)).toEqual(["BOX"]);
    expect(codes(10000)).toEqual(["TRUCK"]);
  });

  test("nothing rated for it, nothing suggested", () => {
    expect(codes(20000)).toEqual([]);
  });
});

test.describe("formatKg", () => {
  test("groups thousands the same way everywhere", () => {
    expect(formatKg(400, "en")).toBe("400");
    expect(formatKg(1100, "en")).toBe("1,100");
    expect(formatKg(10000, "en")).toBe("10,000");
    expect(formatKg(1100, "ka")).toBe("1\u00a0100");
    expect(formatKg(10000, "ka")).toBe("10\u00a0000");
  });
});
