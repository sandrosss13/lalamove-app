/**
 * Furniture disassembly / assembly — the pure rules.
 *
 * For each eligible item line the client may book one service:
 *
 * ```text
 * DISASSEMBLY              disassemblyPrice                      per unit
 * ASSEMBLY                 assemblyPrice                         per unit
 * DISASSEMBLY_REASSEMBLY   round((dis + asm) * (1 - discount))   per unit
 * line charge              unit price * quantity
 * assemblyFee              sum of the line charges
 * ```
 *
 * `assemblyFee` is a quote component exactly like `helperFee`: added to
 * `price`, never tiered, never commissioned, passed 100% to the driver
 * (`quotedOrderPayout`).
 *
 * Eligibility:
 * - a CATALOGUE line whose entry is in a furniture group (`ASSEMBLY_GROUPS`)
 *   and has `assemblyService` switched on;
 * - a CUSTOM ("Other item") line the client placed in the living room or the
 *   bedroom (`CUSTOM_ASSEMBLY_GROUPS`), at the `PricingConfig` custom prices;
 * - nothing else (pallets never).
 *
 * Every price is read from the database on the server (`priceAssemblyLines`
 * is fed catalogue rows and the config); the browser only previews them.
 *
 * Deliberately free of React, Prisma runtime and `server-only`, so the
 * booking form, the routes and the specs share one copy.
 */

/** `AssemblyServiceKind`, restated so the module stays Prisma-free. */
export const ASSEMBLY_SERVICE_KINDS = [
  "DISASSEMBLY",
  "ASSEMBLY",
  "DISASSEMBLY_REASSEMBLY",
] as const;

export type AssemblyServiceKind = (typeof ASSEMBLY_SERVICE_KINDS)[number];

/** The item groups whose catalogue entries may offer the service. */
export const ASSEMBLY_GROUPS = [
  "LIVING_ROOM",
  "BEDROOM",
  "KITCHEN_APPLIANCES",
  "OFFICE",
] as const;

/** The rooms a custom "Other item" may be placed in (and so priced for). */
export const CUSTOM_ASSEMBLY_GROUPS = ["LIVING_ROOM", "BEDROOM"] as const;

export type CustomAssemblyGroup = (typeof CUSTOM_ASSEMBLY_GROUPS)[number];

/** The default `PricingConfig.reassemblyDiscount`: both services cost 10% less. */
export const DEFAULT_REASSEMBLY_DISCOUNT = 0.1;

/** A pair of per-unit prices, GEL. */
export type AssemblyPricePair = {
  disassemblyPrice: number;
  assemblyPrice: number;
};

/** The `PricingConfig` columns the service reads. */
export type AssemblyConfig = {
  reassemblyDiscount: number;
  customLivingRoomDisassemblyPrice: number;
  customLivingRoomAssemblyPrice: number;
  customBedroomDisassemblyPrice: number;
  customBedroomAssemblyPrice: number;
};

export const DEFAULT_ASSEMBLY_CONFIG: Readonly<AssemblyConfig> = Object.freeze({
  reassemblyDiscount: DEFAULT_REASSEMBLY_DISCOUNT,
  customLivingRoomDisassemblyPrice: 50,
  customLivingRoomAssemblyPrice: 60,
  customBedroomDisassemblyPrice: 70,
  customBedroomAssemblyPrice: 90,
});

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

export function isAssemblyServiceKind(
  value: unknown,
): value is AssemblyServiceKind {
  return (
    typeof value === "string" &&
    (ASSEMBLY_SERVICE_KINDS as readonly string[]).includes(value)
  );
}

export function isCustomAssemblyGroup(
  value: unknown,
): value is CustomAssemblyGroup {
  return (
    typeof value === "string" &&
    (CUSTOM_ASSEMBLY_GROUPS as readonly string[]).includes(value)
  );
}

/** The per-unit price of one service on an item priced at `prices`. */
export function assemblyUnitPrice(
  kind: AssemblyServiceKind,
  prices: AssemblyPricePair,
  reassemblyDiscount: number = DEFAULT_REASSEMBLY_DISCOUNT,
): number {
  switch (kind) {
    case "DISASSEMBLY":
      return roundCurrency(prices.disassemblyPrice);
    case "ASSEMBLY":
      return roundCurrency(prices.assemblyPrice);
    case "DISASSEMBLY_REASSEMBLY":
      return roundCurrency(
        (prices.disassemblyPrice + prices.assemblyPrice) *
          (1 - reassemblyDiscount),
      );
  }
}

/** All three per-unit prices, for showing beside the options. */
export function assemblyOptionPrices(
  prices: AssemblyPricePair,
  reassemblyDiscount: number = DEFAULT_REASSEMBLY_DISCOUNT,
): Record<AssemblyServiceKind, number> {
  return {
    DISASSEMBLY: assemblyUnitPrice("DISASSEMBLY", prices, reassemblyDiscount),
    ASSEMBLY: assemblyUnitPrice("ASSEMBLY", prices, reassemblyDiscount),
    DISASSEMBLY_REASSEMBLY: assemblyUnitPrice(
      "DISASSEMBLY_REASSEMBLY",
      prices,
      reassemblyDiscount,
    ),
  };
}

/** A catalogue entry's columns that decide whether and at what it is offered. */
export type AssemblyCatalogueEntry = {
  code: string;
  group: string;
  assemblyService: boolean;
  disassemblyPrice: number;
  assemblyPrice: number;
};

/**
 * The entry's prices when it offers the service, else `null`: a furniture
 * group, the flag on, and at least one positive price.
 */
export function catalogueAssemblyPrices(
  entry: Omit<AssemblyCatalogueEntry, "code">,
): AssemblyPricePair | null {
  if (
    !entry.assemblyService ||
    !(ASSEMBLY_GROUPS as readonly string[]).includes(entry.group) ||
    !(entry.disassemblyPrice > 0 || entry.assemblyPrice > 0)
  ) {
    return null;
  }
  return {
    disassemblyPrice: entry.disassemblyPrice,
    assemblyPrice: entry.assemblyPrice,
  };
}

/** The custom-item prices for a room. */
export function customAssemblyPrices(
  group: CustomAssemblyGroup,
  config: AssemblyConfig,
): AssemblyPricePair {
  return group === "LIVING_ROOM"
    ? {
        disassemblyPrice: config.customLivingRoomDisassemblyPrice,
        assemblyPrice: config.customLivingRoomAssemblyPrice,
      }
    : {
        disassemblyPrice: config.customBedroomDisassemblyPrice,
        assemblyPrice: config.customBedroomAssemblyPrice,
      };
}

/** One line asking for a service, as the server prices it. */
export type AssemblyLineRequest =
  | {
      kind: "CATALOGUE";
      code: string;
      quantity: number;
      assemblyService: AssemblyServiceKind;
    }
  | {
      kind: "CUSTOM";
      customGroup: CustomAssemblyGroup | null;
      quantity: number;
      assemblyService: AssemblyServiceKind;
    }
  | {
      kind: "PALLET";
      quantity: number;
      assemblyService: AssemblyServiceKind;
    };

export type PricedAssemblyLine = {
  unitPrice: number;
  lineCharge: number;
};

/**
 * Price every requested line from server-side data. Returns the per-line
 * prices (same order) and the total, or `{ ineligible: index }` for the first
 * line asking for a service it cannot have (unknown/inactive code, a
 * non-furniture or switched-off entry, a custom item with no room, a pallet).
 */
export function priceAssemblyLines(
  lines: readonly AssemblyLineRequest[],
  catalogue: readonly AssemblyCatalogueEntry[],
  config: AssemblyConfig,
):
  | { lines: PricedAssemblyLine[]; assemblyFee: number }
  | { ineligible: number } {
  const byCode = new Map(catalogue.map((entry) => [entry.code, entry]));
  const priced: PricedAssemblyLine[] = [];
  let total = 0;

  for (const [index, line] of lines.entries()) {
    let prices: AssemblyPricePair | null = null;
    if (line.kind === "CATALOGUE") {
      const entry = byCode.get(line.code);
      prices = entry ? catalogueAssemblyPrices(entry) : null;
    } else if (line.kind === "CUSTOM" && line.customGroup !== null) {
      prices = customAssemblyPrices(line.customGroup, config);
    }
    if (prices === null) {
      return { ineligible: index };
    }
    const unitPrice = assemblyUnitPrice(
      line.assemblyService,
      prices,
      config.reassemblyDiscount,
    );
    const lineCharge = roundCurrency(unitPrice * line.quantity);
    priced.push({ unitPrice, lineCharge });
    total += lineCharge;
  }

  return { lines: priced, assemblyFee: roundCurrency(total) };
}
