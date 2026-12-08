/**
 * Furniture disassembly / assembly: the pure pricing (`src/lib/orders/assembly.ts`),
 * how it flows into the quote (`computeQuote`, `clientTotalForServiceLevel`) and
 * the payout (`quotedOrderPayout`), the items-path parsing and resolution
 * (`parseOrderItems`, `resolveOrderItems`, `parseAssemblyRequests`), the
 * booking form's line helpers, and the catalogue shaping.
 *
 * No browser and no database: every function here takes its data as arguments.
 */

import { expect, test } from "@playwright/test";

import { parseCreateItemBody } from "@/app/api/admin/content/item-catalogue/validation";
import {
  addCustomItem,
  assemblyEligibleLines,
  assemblyPreviewTotal,
  linesFromOrderItems,
  setLineAssembly,
  toAssemblyPayload,
  toItemsPayload,
  withEligibleAssemblyOnly,
  type PickerLine,
} from "@/components/home/item-list-lines";
import type { Translator } from "@/i18n/translator";
import {
  shapeCatalogueEntry,
  type CatalogueItem,
  type CatalogueRow,
} from "@/lib/item-catalogue";
import {
  assemblyOptionPrices,
  assemblyUnitPrice,
  catalogueAssemblyPrices,
  DEFAULT_ASSEMBLY_CONFIG,
  priceAssemblyLines,
  type AssemblyCatalogueEntry,
} from "@/lib/orders/assembly";
import {
  assemblyFeeOf,
  itemsError,
  parseAssemblyRequests,
  parseOrderItems,
  resolveOrderItems,
  type CatalogueEntryForOrder,
} from "@/lib/orders/parse-items";
import { quotedOrderPayout } from "@/lib/orders/payout";
import {
  clientTotalForServiceLevel,
  computeQuote,
  DEFAULT_PRICING_CONFIG,
  NO_HELP,
  type VehicleRates,
} from "@/lib/pricing-engine";

const t: Translator = (key, values) =>
  values === undefined ? key : `${key} ${JSON.stringify(values)}`;

/* The owner's sheet, as catalogue rows. */
const ENTRIES: AssemblyCatalogueEntry[] = [
  {
    code: "TV_UNIT",
    group: "LIVING_ROOM",
    assemblyService: true,
    disassemblyPrice: 20,
    assemblyPrice: 30,
  },
  {
    code: "BOOK_WARDROBE",
    group: "LIVING_ROOM",
    assemblyService: true,
    disassemblyPrice: 20,
    assemblyPrice: 30,
  },
  {
    code: "BED_DOUBLE_FRAME",
    group: "BEDROOM",
    assemblyService: true,
    disassemblyPrice: 70,
    assemblyPrice: 90,
  },
  {
    code: "WARDROBE_2_DOOR",
    group: "BEDROOM",
    assemblyService: true,
    disassemblyPrice: 30,
    assemblyPrice: 50,
  },
  {
    code: "WARDROBE_3_DOOR",
    group: "BEDROOM",
    assemblyService: true,
    disassemblyPrice: 40,
    assemblyPrice: 60,
  },
  {
    code: "COT",
    group: "BEDROOM",
    assemblyService: true,
    disassemblyPrice: 25,
    assemblyPrice: 35,
  },
  {
    code: "DESK",
    group: "OFFICE",
    assemblyService: true,
    disassemblyPrice: 40,
    assemblyPrice: 70,
  },
  {
    code: "FILING_CABINET",
    group: "OFFICE",
    assemblyService: true,
    disassemblyPrice: 25,
    assemblyPrice: 40,
  },
  {
    code: "SOFA_3_SEAT",
    group: "LIVING_ROOM",
    assemblyService: false,
    disassemblyPrice: 0,
    assemblyPrice: 0,
  },
  // Flag on but not a furniture group: never offered.
  {
    code: "BOX_LARGE",
    group: "BOXES_PARCELS",
    assemblyService: true,
    disassemblyPrice: 10,
    assemblyPrice: 10,
  },
];

const config = DEFAULT_ASSEMBLY_CONFIG;

test.describe("assembly unit prices", () => {
  test("each option, with the 10% reassembly discount rounded to tetri", () => {
    const desk = { disassemblyPrice: 40, assemblyPrice: 70 };
    expect(assemblyUnitPrice("DISASSEMBLY", desk)).toBe(40);
    expect(assemblyUnitPrice("ASSEMBLY", desk)).toBe(70);
    expect(assemblyUnitPrice("DISASSEMBLY_REASSEMBLY", desk)).toBe(99);
    // Filing cabinet: (25 + 40) * 0.9 = 58.5
    expect(
      assemblyUnitPrice("DISASSEMBLY_REASSEMBLY", {
        disassemblyPrice: 25,
        assemblyPrice: 40,
      }),
    ).toBe(58.5);
  });

  test("matches the sheet's 'both' column for every eligible row", () => {
    const sheetBoth: Record<string, number> = {
      TV_UNIT: 45,
      BOOK_WARDROBE: 45,
      BED_DOUBLE_FRAME: 144,
      WARDROBE_2_DOOR: 72,
      WARDROBE_3_DOOR: 90,
      COT: 54,
      DESK: 99,
      FILING_CABINET: 58.5,
    };
    for (const [code, both] of Object.entries(sheetBoth)) {
      const entry = ENTRIES.find((row) => row.code === code)!;
      expect(assemblyOptionPrices(entry).DISASSEMBLY_REASSEMBLY, code).toBe(
        both,
      );
    }
    // Custom items: living room 50/60 -> 99, bedroom 70/90 -> 144.
    const priced = priceAssemblyLines(
      [
        {
          kind: "CUSTOM",
          customGroup: "LIVING_ROOM",
          quantity: 1,
          assemblyService: "DISASSEMBLY_REASSEMBLY",
        },
        {
          kind: "CUSTOM",
          customGroup: "BEDROOM",
          quantity: 1,
          assemblyService: "DISASSEMBLY_REASSEMBLY",
        },
      ],
      [],
      config,
    );
    expect(priced).toEqual({
      lines: [
        { unitPrice: 99, lineCharge: 99 },
        { unitPrice: 144, lineCharge: 144 },
      ],
      assemblyFee: 243,
    });
  });

  test("a configurable discount", () => {
    expect(
      assemblyUnitPrice(
        "DISASSEMBLY_REASSEMBLY",
        { disassemblyPrice: 25, assemblyPrice: 40 },
        0.2,
      ),
    ).toBe(52);
  });

  test("eligibility needs the flag, a furniture group and a price", () => {
    expect(catalogueAssemblyPrices(ENTRIES[0]!)).toEqual({
      disassemblyPrice: 20,
      assemblyPrice: 30,
    });
    expect(
      catalogueAssemblyPrices({
        group: "LIVING_ROOM",
        assemblyService: false,
        disassemblyPrice: 20,
        assemblyPrice: 30,
      }),
    ).toBeNull();
    expect(
      catalogueAssemblyPrices({
        group: "BOXES_PARCELS",
        assemblyService: true,
        disassemblyPrice: 20,
        assemblyPrice: 30,
      }),
    ).toBeNull();
    // Sofas: "Yes" in the sheet with 0 prices -> not offered.
    expect(
      catalogueAssemblyPrices({
        group: "LIVING_ROOM",
        assemblyService: true,
        disassemblyPrice: 0,
        assemblyPrice: 0,
      }),
    ).toBeNull();
  });
});

test.describe("priceAssemblyLines", () => {
  test("line charge is unit price x quantity, summed", () => {
    const priced = priceAssemblyLines(
      [
        {
          kind: "CATALOGUE",
          code: "FILING_CABINET",
          quantity: 3,
          assemblyService: "DISASSEMBLY_REASSEMBLY",
        },
        {
          kind: "CATALOGUE",
          code: "DESK",
          quantity: 2,
          assemblyService: "ASSEMBLY",
        },
        {
          kind: "CATALOGUE",
          code: "COT",
          quantity: 1,
          assemblyService: "DISASSEMBLY",
        },
      ],
      ENTRIES,
      config,
    );
    expect(priced).toEqual({
      lines: [
        { unitPrice: 58.5, lineCharge: 175.5 },
        { unitPrice: 70, lineCharge: 140 },
        { unitPrice: 25, lineCharge: 25 },
      ],
      assemblyFee: 340.5,
    });
  });

  test("refuses ineligible lines by index", () => {
    const ask = (code: string) =>
      priceAssemblyLines(
        [
          {
            kind: "CATALOGUE",
            code: "DESK",
            quantity: 1,
            assemblyService: "ASSEMBLY",
          },
          { kind: "CATALOGUE", code, quantity: 1, assemblyService: "ASSEMBLY" },
        ],
        ENTRIES,
        config,
      );
    expect(ask("SOFA_3_SEAT")).toEqual({ ineligible: 1 });
    expect(ask("BOX_LARGE")).toEqual({ ineligible: 1 });
    expect(ask("NOT_IN_CATALOGUE")).toEqual({ ineligible: 1 });
    expect(
      priceAssemblyLines(
        [
          {
            kind: "CUSTOM",
            customGroup: null,
            quantity: 1,
            assemblyService: "ASSEMBLY",
          },
        ],
        [],
        config,
      ),
    ).toEqual({ ineligible: 0 });
    expect(
      priceAssemblyLines(
        [{ kind: "PALLET", quantity: 1, assemblyService: "ASSEMBLY" }],
        [],
        config,
      ),
    ).toEqual({ ineligible: 0 });
  });

  test("custom items use the config's room prices", () => {
    const priced = priceAssemblyLines(
      [
        {
          kind: "CUSTOM",
          customGroup: "LIVING_ROOM",
          quantity: 2,
          assemblyService: "DISASSEMBLY",
        },
        {
          kind: "CUSTOM",
          customGroup: "BEDROOM",
          quantity: 1,
          assemblyService: "ASSEMBLY",
        },
      ],
      [],
      { ...config, customLivingRoomDisassemblyPrice: 55 },
    );
    expect(priced).toEqual({
      lines: [
        { unitPrice: 55, lineCharge: 110 },
        { unitPrice: 90, lineCharge: 90 },
      ],
      assemblyFee: 200,
    });
  });
});

test.describe("quote and payout", () => {
  const rates: VehicleRates = {
    cityBaseFare: 30,
    cityPricePerKm: 2,
    cityPricePerMinute: 0.5,
    cityMinimumFare: 50,
    intercityBaseFare: 50,
    intercityPricePerKm: 1.5,
    cityCommissionRate: 0.15,
    intercityCommissionRate: 0.12,
  };
  const input = {
    distanceKm: 10,
    durationMinutes: 20,
    pickupCity: "TBILISI" as const,
    dropoffCity: "TBILISI" as const,
    pickupHelp: { ...NO_HELP, helpers: 2, floor: 3 },
    dropoffHelp: NO_HELP,
  };

  test("assemblyFee is added to price like the helper fee", () => {
    const without = computeQuote(input, { rates });
    const withAssembly = computeQuote(
      { ...input, assemblyFee: 175.5 },
      { rates },
    );
    expect(without.assemblyFee).toBe(0);
    expect(withAssembly.assemblyFee).toBe(175.5);
    expect(withAssembly.transportFare).toBe(without.transportFare);
    expect(withAssembly.helperFee).toBe(without.helperFee);
    expect(withAssembly.price).toBe(
      Math.round(
        (withAssembly.transportFare + withAssembly.helperFee + 175.5) * 100,
      ) / 100,
    );
  });

  test("the tier never touches the assembly fee", () => {
    const quote = computeQuote({ ...input, assemblyFee: 100 }, { rates });
    const base = quote.transportFare + quote.helperFee + 100;
    expect(clientTotalForServiceLevel("REGULAR", quote)).toBe(
      Math.round(base * 100) / 100,
    );
    expect(clientTotalForServiceLevel("PRIORITY", quote)).toBe(
      Math.round((base + quote.transportFare * 0.25) * 100) / 100,
    );
    expect(clientTotalForServiceLevel("POOLING", quote)).toBe(
      Math.round((base - quote.transportFare * 0.1) * 100) / 100,
    );
  });

  test("payout passes 100% of assembly to the driver; commission excludes it", () => {
    const without = quotedOrderPayout({
      transportFare: 400.21,
      serviceLevelAdjustment: 0,
      helperFee: 80,
      commissionRate: 0.12,
    });
    const withAssembly = quotedOrderPayout({
      transportFare: 400.21,
      serviceLevelAdjustment: 0,
      helperFee: 80,
      assemblyFee: 144,
      commissionRate: 0.12,
    });
    expect(without.assemblyPayout).toBe(0);
    expect(withAssembly.commission).toBe(without.commission);
    expect(withAssembly.commission).toBe(48.03);
    expect(withAssembly.assemblyPayout).toBe(144);
    expect(withAssembly.driverPayout).toBe(576.18);
  });

  test("the default pricing config carries the assembly knobs", () => {
    expect(DEFAULT_PRICING_CONFIG.reassemblyDiscount).toBe(0.1);
    expect(DEFAULT_PRICING_CONFIG.customLivingRoomDisassemblyPrice).toBe(50);
    expect(DEFAULT_PRICING_CONFIG.customLivingRoomAssemblyPrice).toBe(60);
    expect(DEFAULT_PRICING_CONFIG.customBedroomDisassemblyPrice).toBe(70);
    expect(DEFAULT_PRICING_CONFIG.customBedroomAssemblyPrice).toBe(90);
  });
});

/* ------------------------------------------------------------------------ */
/* Items path                                                                */
/* ------------------------------------------------------------------------ */

const base = {
  weightKg: 30,
  lengthM: 1,
  widthM: 0.5,
  heightM: 0.5,
  stackable: true,
  needsTwoPeople: false,
  requiredBody: null,
  handlingTags: [],
  cargoCategory: "FURNITURE_FURNISHINGS",
} as const;

const catalogue: CatalogueEntryForOrder[] = ENTRIES.map((entry) => ({
  ...base,
  ...entry,
  id: `id_${entry.code}`,
  labelEn: entry.code,
  labelKa: entry.code,
}));

const custom = {
  kind: "CUSTOM",
  label: "Old wardrobe",
  quantity: 1,
  weightKg: 50,
  lengthM: 1.5,
  widthM: 0.6,
  heightM: 1,
} as const;

test.describe("parseOrderItems with services", () => {
  test("accepts a service and a custom room; omits them when absent", () => {
    const parsed = parseOrderItems(
      [
        {
          kind: "CATALOGUE",
          code: "DESK",
          quantity: 2,
          assemblyService: "ASSEMBLY",
        },
        {
          kind: "CATALOGUE",
          code: "SOFA_3_SEAT",
          quantity: 1,
          assemblyService: null,
        },
        {
          ...custom,
          customGroup: "BEDROOM",
          assemblyService: "DISASSEMBLY_REASSEMBLY",
        },
        { ...custom, customGroup: null },
      ],
      t,
    );
    expect(parsed).toEqual({
      value: [
        {
          kind: "CATALOGUE",
          code: "DESK",
          quantity: 2,
          assemblyService: "ASSEMBLY",
        },
        { kind: "CATALOGUE", code: "SOFA_3_SEAT", quantity: 1 },
        {
          ...custom,
          customGroup: "BEDROOM",
          assemblyService: "DISASSEMBLY_REASSEMBLY",
        },
        { ...custom },
      ],
    });
  });

  test("refuses an unknown service, an unknown room and a serviced pallet", () => {
    expect(
      parseOrderItems(
        [
          {
            kind: "CATALOGUE",
            code: "DESK",
            quantity: 1,
            assemblyService: "PAINTING",
          },
        ],
        t,
      ),
    ).toEqual({
      error: itemsError(t, "assemblyServiceInvalid", {
        field: "items[0].assemblyService",
        allowed: "DISASSEMBLY, ASSEMBLY, DISASSEMBLY_REASSEMBLY",
      }),
    });
    expect(parseOrderItems([{ ...custom, customGroup: "OFFICE" }], t)).toEqual({
      error: itemsError(t, "customGroupInvalid", {
        field: "items[0].customGroup",
        allowed: "LIVING_ROOM, BEDROOM",
      }),
    });
    expect(
      parseOrderItems(
        [
          {
            kind: "PALLET",
            palletType: "EUR",
            contents: "GENERAL",
            quantity: 1,
            heightM: 1.2,
            weightKg: 300,
            assemblyService: "ASSEMBLY",
          },
        ],
        t,
      ),
    ).toEqual({
      error: itemsError(t, "assemblyNotOffered", { field: "items[0]" }),
    });
  });
});

test.describe("resolveOrderItems with services", () => {
  test("locks the server's unit price into the snapshot and sums the fee", () => {
    const parsed = parseOrderItems(
      [
        {
          kind: "CATALOGUE",
          code: "FILING_CABINET",
          quantity: 2,
          assemblyService: "DISASSEMBLY_REASSEMBLY",
        },
        { kind: "CATALOGUE", code: "SOFA_3_SEAT", quantity: 1 },
        { ...custom, customGroup: "LIVING_ROOM", assemblyService: "ASSEMBLY" },
        { ...custom, customGroup: "BEDROOM" },
      ],
      t,
    );
    if (!("value" in parsed)) throw new Error("parse failed");
    const resolved = resolveOrderItems(parsed.value, catalogue, "en", t);
    if (!("value" in resolved)) throw new Error(JSON.stringify(resolved));
    const snapshots = resolved.value.map(({ snapshot }) => snapshot);
    expect(snapshots[0]).toMatchObject({
      assemblyService: "DISASSEMBLY_REASSEMBLY",
      assemblyUnitPrice: 58.5,
    });
    expect(snapshots[1]).not.toHaveProperty("assemblyService");
    expect(snapshots[2]).toMatchObject({
      customGroup: "LIVING_ROOM",
      assemblyService: "ASSEMBLY",
      assemblyUnitPrice: 60,
    });
    expect(snapshots[3]).toMatchObject({ customGroup: "BEDROOM" });
    expect(snapshots[3]).not.toHaveProperty("assemblyService");
    expect(assemblyFeeOf(resolved.value)).toBe(58.5 * 2 + 60);
  });

  test("refuses a service on an ineligible item", () => {
    for (const line of [
      {
        kind: "CATALOGUE",
        code: "SOFA_3_SEAT",
        quantity: 1,
        assemblyService: "ASSEMBLY",
      },
      {
        kind: "CATALOGUE",
        code: "BOX_LARGE",
        quantity: 1,
        assemblyService: "DISASSEMBLY",
      },
      { ...custom, assemblyService: "ASSEMBLY" },
    ]) {
      const parsed = parseOrderItems([line], t);
      if (!("value" in parsed)) throw new Error("parse failed");
      const resolved = resolveOrderItems(parsed.value, catalogue, "en", t);
      expect("error" in resolved && resolved.error).toContain(
        "errors.orders.orderItems.assemblyNotOffered",
      );
    }
  });

  test("custom prices come from the config passed in", () => {
    const parsed = parseOrderItems(
      [{ ...custom, customGroup: "BEDROOM", assemblyService: "DISASSEMBLY" }],
      t,
    );
    if (!("value" in parsed)) throw new Error("parse failed");
    const resolved = resolveOrderItems(parsed.value, catalogue, "en", t, {
      ...DEFAULT_ASSEMBLY_CONFIG,
      customBedroomDisassemblyPrice: 75,
    });
    if (!("value" in resolved)) throw new Error("resolve failed");
    expect(resolved.value[0]!.snapshot.assemblyUnitPrice).toBe(75);
  });
});

test.describe("parseAssemblyRequests (estimate body)", () => {
  test("absent is none; lines are parsed without prices", () => {
    expect(parseAssemblyRequests(undefined, t)).toEqual({ value: [] });
    expect(
      parseAssemblyRequests(
        [
          {
            kind: "CATALOGUE",
            code: " DESK ",
            quantity: 1,
            assemblyService: "ASSEMBLY",
            price: 1,
          },
          {
            kind: "CUSTOM",
            customGroup: "BEDROOM",
            quantity: 2,
            assemblyService: "DISASSEMBLY",
          },
        ],
        t,
      ),
    ).toEqual({
      value: [
        {
          kind: "CATALOGUE",
          code: "DESK",
          quantity: 1,
          assemblyService: "ASSEMBLY",
        },
        {
          kind: "CUSTOM",
          customGroup: "BEDROOM",
          quantity: 2,
          assemblyService: "DISASSEMBLY",
        },
      ],
    });
  });

  test("refuses a missing service, a custom line without a room and pallets", () => {
    expect(
      "error" in
        parseAssemblyRequests(
          [{ kind: "CATALOGUE", code: "DESK", quantity: 1 }],
          t,
        ),
    ).toBe(true);
    expect(
      "error" in
        parseAssemblyRequests(
          [{ kind: "CUSTOM", quantity: 1, assemblyService: "ASSEMBLY" }],
          t,
        ),
    ).toBe(true);
    expect(
      parseAssemblyRequests(
        [{ kind: "PALLET", quantity: 1, assemblyService: "ASSEMBLY" }],
        t,
      ),
    ).toEqual({
      error: itemsError(t, "assemblyNotOffered", { field: "assembly[0]" }),
    });
    expect("error" in parseAssemblyRequests("DESK", t)).toBe(true);
  });
});

/* ------------------------------------------------------------------------ */
/* Booking form helpers and catalogue shaping                                */
/* ------------------------------------------------------------------------ */

function catalogueItem(
  code: string,
  assembly: CatalogueItem["assembly"],
): CatalogueItem {
  return {
    code,
    group: "BEDROOM",
    label: code,
    synonyms: [],
    weightKg: 30,
    lengthM: 1,
    widthM: 0.5,
    heightM: 0.5,
    stackable: true,
    needsTwoPeople: false,
    requiredBody: null,
    handlingTags: [],
    cargoCategory: "FURNITURE_FURNISHINGS",
    assembly,
  };
}

test.describe("booking form lines", () => {
  const items = [
    catalogueItem("BED_DOUBLE_FRAME", {
      disassemblyPrice: 70,
      assemblyPrice: 90,
    }),
    catalogueItem("MATTRESS_DOUBLE", null),
  ];
  const lines: PickerLine[] = addCustomItem(
    addCustomItem(
      [
        {
          id: "line-1",
          kind: "CATALOGUE",
          code: "BED_DOUBLE_FRAME",
          quantity: 2,
        },
        {
          id: "line-2",
          kind: "CATALOGUE",
          code: "MATTRESS_DOUBLE",
          quantity: 1,
        },
      ],
      { label: "Shelf", quantity: 1, preset: "M", customGroup: "LIVING_ROOM" },
    ),
    { label: "Lamp", quantity: 1, preset: "S" },
  );

  test("only eligible lines are offered, with per-unit option prices", () => {
    const eligible = assemblyEligibleLines(lines, "items", items);
    expect(eligible.map((line) => line.id)).toEqual(["line-1", "line-3"]);
    expect(eligible[0]!.prices).toEqual({
      DISASSEMBLY: 70,
      ASSEMBLY: 90,
      DISASSEMBLY_REASSEMBLY: 144,
    });
    expect(eligible[1]!.prices.DISASSEMBLY_REASSEMBLY).toBe(99);
  });

  test("picking a service feeds the preview, the estimate body and the order body", () => {
    const picked = setLineAssembly(
      setLineAssembly(lines, "line-1", "DISASSEMBLY_REASSEMBLY"),
      "line-3",
      "ASSEMBLY",
    );
    const eligible = assemblyEligibleLines(picked, "items", items);
    expect(assemblyPreviewTotal(eligible)).toBe(144 * 2 + 60);
    const ids = new Set(eligible.map((line) => line.id));
    expect(toAssemblyPayload(picked, "items", ids)).toEqual([
      {
        kind: "CATALOGUE",
        code: "BED_DOUBLE_FRAME",
        quantity: 2,
        assemblyService: "DISASSEMBLY_REASSEMBLY",
      },
      {
        kind: "CUSTOM",
        customGroup: "LIVING_ROOM",
        quantity: 1,
        assemblyService: "ASSEMBLY",
      },
    ]);
    const payload = toItemsPayload(
      withEligibleAssemblyOnly(picked, ids),
      "items",
    );
    // The order body is one the server's own parser accepts unchanged.
    expect(parseOrderItems(payload, t)).toEqual({ value: payload });
    expect(payload[0]).toMatchObject({
      assemblyService: "DISASSEMBLY_REASSEMBLY",
    });
    expect(payload[2]).toMatchObject({
      customGroup: "LIVING_ROOM",
      assemblyService: "ASSEMBLY",
    });
    expect(payload[3]).not.toHaveProperty("customGroup");
  });

  test("a service on a no-longer-eligible line is dropped", () => {
    const stale = setLineAssembly(lines, "line-2", "ASSEMBLY");
    const ids = new Set(
      assemblyEligibleLines(stale, "items", items).map((l) => l.id),
    );
    expect(toAssemblyPayload(stale, "items", ids)).toEqual([]);
    const payload = toItemsPayload(
      withEligibleAssemblyOnly(stale, ids),
      "items",
    );
    expect(payload[1]).not.toHaveProperty("assemblyService");
  });

  test("an edited order re-opens with its services and rooms", () => {
    const { lines: reopened } = linesFromOrderItems(
      [
        {
          kind: "CATALOGUE",
          catalogueCode: "DESK",
          label: "Desk",
          quantity: 1,
          unitWeightKg: 35,
          lengthM: 1.4,
          widthM: 0.7,
          heightM: 0.75,
          palletType: null,
          assemblyService: "ASSEMBLY",
          customGroup: null,
        },
        {
          kind: "CUSTOM",
          catalogueCode: null,
          label: "Shelf",
          quantity: 1,
          unitWeightKg: 20,
          lengthM: 1,
          widthM: 0.4,
          heightM: 1,
          palletType: null,
          assemblyService: "DISASSEMBLY",
          customGroup: "BEDROOM",
        },
      ],
      "GENERAL",
    );
    expect(reopened[0]).toMatchObject({ assemblyService: "ASSEMBLY" });
    expect(reopened[1]).toMatchObject({
      customGroup: "BEDROOM",
      assemblyService: "DISASSEMBLY",
    });
  });
});

test.describe("catalogue and admin", () => {
  const row: CatalogueRow = {
    code: "DESK",
    group: "OFFICE",
    labelEn: "Desk",
    labelKa: "საწერი მაგიდა",
    synonymsEn: [],
    synonymsKa: [],
    weightKg: 35,
    lengthM: 1.4,
    widthM: 0.7,
    heightM: 0.75,
    stackable: true,
    needsTwoPeople: false,
    requiredBody: null,
    handlingTags: [],
    cargoCategory: "FURNITURE_FURNISHINGS",
  };

  test("the public catalogue carries prices only for eligible entries", () => {
    expect(
      shapeCatalogueEntry(
        {
          ...row,
          assemblyService: true,
          disassemblyPrice: 40,
          assemblyPrice: 70,
        },
        "en",
      ).assembly,
    ).toEqual({ disassemblyPrice: 40, assemblyPrice: 70 });
    expect(
      shapeCatalogueEntry({ ...row, assemblyService: false }, "en").assembly,
    ).toBeNull();
    expect(shapeCatalogueEntry(row, "en").assembly).toBeNull();
  });

  test("admin create defaults the assembly fields and bounds the prices", () => {
    const body = {
      ...row,
      synonymsEn: [],
      synonymsKa: [],
      handlingTags: [],
      code: "NEW_DESK",
      sortOrder: null,
      active: true,
    };
    const created = parseCreateItemBody(body);
    expect("data" in created && created.data).toMatchObject({
      assemblyService: false,
      disassemblyPrice: 0,
      assemblyPrice: 0,
    });
    const priced = parseCreateItemBody({
      ...body,
      assemblyService: true,
      disassemblyPrice: 40,
      assemblyPrice: 70,
    });
    expect("data" in priced && priced.data).toMatchObject({
      assemblyService: true,
      disassemblyPrice: 40,
      assemblyPrice: 70,
    });
    const negative = parseCreateItemBody({ ...body, assemblyPrice: -1 });
    expect("error" in negative && negative.error.key).toBe(
      "admin.itemCatalogueValidation.assemblyPriceRange",
    );
  });
});
