/**
 * The `/coverage` map: the lat/lon projection, every pin landing inside the
 * box, and the city list built from the admin's coverage cities plus the city
 * landing pages. Pure functions; no server.
 */

import { expect, test } from "@playwright/test";

import {
  buildCoverageCities,
  filterCoverageCities,
  type CoverageMapCity,
  type KnownCity,
} from "@/components/site-pages/coverage/coverage-cities";
import {
  GEORGIAN_CITY_COORDINATES,
  GEORGIA_MAP_HEIGHT,
  GEORGIA_MAP_WIDTH,
  georgiaMapPoint,
  projectToGeorgiaMap,
} from "@/lib/georgia-map";

test.describe("projection", () => {
  test("maps the box corners onto the map corners", () => {
    expect(projectToGeorgiaMap(43.7, 39.9)).toEqual({ x: 0, y: 0 });
    const corner = projectToGeorgiaMap(41.0, 46.8);
    expect(corner.x).toBeCloseTo(GEORGIA_MAP_WIDTH);
    expect(corner.y).toBeCloseTo(GEORGIA_MAP_HEIGHT);
  });

  test("puts Tbilisi east of Batumi and Zugdidi north of Batumi", () => {
    const tbilisi = georgiaMapPoint("tbilisi")!;
    const batumi = georgiaMapPoint("batumi")!;
    const zugdidi = georgiaMapPoint("zugdidi")!;
    expect(tbilisi.x).toBeGreaterThan(batumi.x);
    expect(zugdidi.y).toBeLessThan(batumi.y);
    expect(Math.round(tbilisi.x)).toBe(457);
    expect(Math.round(tbilisi.y)).toBe(235);
  });

  test("every known city falls inside the map box", () => {
    for (const key of Object.keys(GEORGIAN_CITY_COORDINATES)) {
      const point = georgiaMapPoint(key)!;
      expect(point.x, key).toBeGreaterThan(0);
      expect(point.x, key).toBeLessThan(GEORGIA_MAP_WIDTH);
      expect(point.y, key).toBeGreaterThan(0);
      expect(point.y, key).toBeLessThan(GEORGIA_MAP_HEIGHT);
    }
  });

  test("an unknown city has no point", () => {
    expect(georgiaMapPoint("atlantis")).toBeNull();
    expect(georgiaMapPoint("constructor")).toBeNull();
  });
});

test.describe("city list", () => {
  const known: KnownCity[] = [
    { key: "tbilisi", name: "თბილისი", names: ["Tbilisi", "თბილისი"] },
    { key: "batumi", name: "ბათუმი", names: ["Batumi", "ბათუმი"] },
    { key: "poti", name: "ფოთი", names: ["Poti", "ფოთი"] },
    { key: "mestia", name: "მესტია", names: ["Mestia", "მესტია"] },
  ];
  const landingPages = new Map([
    ["tbilisi", "/gadazidva/tbilisi"],
    ["batumi", "/gadazidva/batumi"],
  ]);

  test("matches authored names in either language and appends city pages", () => {
    const cities = buildCoverageCities({
      authored: [
        { name: " tbilisi ", tier: "Citywide" },
        { name: "ფოთი" },
        { name: "Atlantis", tier: "Soon" },
        { name: "Tbilisi" },
      ],
      known,
      landingPages,
    });

    expect(cities.map((city) => city.id)).toEqual([
      "tbilisi",
      "poti",
      "custom-2",
      "batumi",
    ]);
    const [tbilisi, poti, atlantis, batumi] = cities as [
      CoverageMapCity,
      CoverageMapCity,
      CoverageMapCity,
      CoverageMapCity,
    ];
    expect(tbilisi).toMatchObject({
      name: "tbilisi",
      href: "/gadazidva/tbilisi",
      hasPage: true,
      tier: "Citywide",
    });
    expect(tbilisi.point).not.toBeNull();
    expect(poti).toMatchObject({ hasPage: false, href: undefined });
    expect(poti.point).toEqual(georgiaMapPoint("poti"));
    // No coordinates: listed, but without a pin.
    expect(atlantis).toMatchObject({
      name: "Atlantis",
      point: null,
      hasPage: false,
    });
    expect(batumi).toMatchObject({
      name: "ბათუმი",
      href: "/gadazidva/batumi",
      hasPage: true,
    });
  });

  test("an authored href wins over the matched city page", () => {
    const [tbilisi] = buildCoverageCities({
      authored: [{ name: "Tbilisi", href: "/custom" }],
      known,
      landingPages,
    });
    expect(tbilisi).toMatchObject({ href: "/custom", hasPage: true });
  });

  test("search matches any language, case-insensitively", () => {
    const cities = buildCoverageCities({ authored: [], known, landingPages });
    expect(filterCoverageCities(cities, "BAT").map((c) => c.id)).toEqual([
      "batumi",
    ]);
    expect(filterCoverageCities(cities, "თბი").map((c) => c.id)).toEqual([
      "tbilisi",
    ]);
    expect(filterCoverageCities(cities, "  ")).toHaveLength(2);
    expect(filterCoverageCities(cities, "zzz")).toEqual([]);
  });
});
