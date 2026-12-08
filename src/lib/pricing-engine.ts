/**
 * Pricing model v1 — the PURE half of the freight quote.
 *
 * Source of truth for the formulas: `ZOMO_Full_Pricing_Model.xlsx` (sheet v1.0).
 * Every function here is a pure function of its arguments — no Prisma, no env,
 * no clock unless one is passed in — so the whole model is unit-tested in
 * `tests/pricing-model-v1.spec.ts` and can be imported from a browser bundle
 * (the booking form may preview a helper fee; admin may preview a tariff).
 *
 * The Prisma-reading half — loading the vehicle's `PricingRule`, the
 * `PricingConfig` singleton and the `RouteAllowance` for a city pair, geocoding and routing — is
 * `estimateDelivery` in `src/lib/pricing.ts`, which feeds what it read into
 * `computeQuote` below. The commission/payout split is
 * `quotedOrderPayout` in `src/lib/orders/payout.ts`.
 *
 * ## The model, in one place (GEL; each final component rounded to 2 dp)
 *
 * ```text
 * trip type     INTERCITY when both ends resolve to different GeorgianCity
 *               values; otherwise (same city, or an end unresolved) distance <
 *               intercityThresholdKm (40) -> CITY, else INTERCITY.
 * rates         the v1 PricingRule columns only (city*, intercity*); a rule
 *               with intercityPricePerKm or cityMinimumFare <= 0 is refused.
 * city          transport = max(cityMin, cityBase + km*cityPerKm + min*cityPerMin)
 * intercity     transport = icBase + km*icPerKm + km*icPerKm*returnAllowance
 *               (no time charge, no minimum)
 * return        RouteAllowance for the unordered city pair, else the config
 *               default (0.35); 0 for a CITY trip.
 * helpers       per location: helpers * floor * helperRatePerFloor
 *               (10) * (1 - elevatorDiscount if a cargo or passenger elevator
 *               is available); no floor (0) = helpers * rate, no discount;
 *               helperFee = pickup + dropoff
 * assembly      per furniture line: unit price (disassembly, assembly, or
 *               both at (dis + asm) * (1 - reassemblyDiscount)) * quantity;
 *               assemblyFee = sum (src/lib/orders/assembly.ts)
 * price         transport + helperFee + assemblyFee  (quoted total BEFORE the tier)
 * tier          serviceLevelAdjustment = tier% * transport (helpers and
 *               assembly excluded)
 * subtotal      price + serviceLevelAdjustment  (what the client pays BEFORE VAT)
 * VAT           vatAmount = round(subtotal * vatRate (0.18)); added ON TOP —
 *               the client is charged subtotal + vatAmount. VAT is ZOMO's
 *               (remitted to the state), never commissioned, never paid out.
 * commission    round(transport + adj) * commissionRate(vehicle, tripType)
 *               (before VAT — VAT does not move commission or payout)
 * driverPayout  (transport + adj - commission) + helperFee + assemblyFee
 * manual quote  distanceKm > manualQuoteThresholdKm (1200) -> no automatic price;
 *               a straight-line fallback distance is first scaled by
 *               ROAD_DETOUR_FACTOR (1.3) for this check
 * ```
 */

import type { GeorgianCity, ServiceLevel, TripType } from "@prisma/client";

import {
  DEFAULT_ASSEMBLY_CONFIG,
  type AssemblyConfig,
} from "@/lib/orders/assembly";

/** Round a currency amount to whole tetri — the same arithmetic as every other copy. */
export function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

/* ------------------------------------------------------------------------- */
/* Configuration                                                             */
/* ------------------------------------------------------------------------- */

/**
 * The platform-wide knobs, as read from the `PricingConfig` singleton. Field
 * names match the Prisma model one-for-one so a row can be passed straight in.
 */
export type PricingConfigValues = {
  intercityThresholdKm: number;
  manualQuoteThresholdKm: number;
  defaultReturnAllowance: number;
  quoteValidityMinutes: number;
  tariffVersion: number;
  maxHelpers: number;
  elevatorDiscount: number;
  /** GEL per floor, per helper, at each location (no floor / ground floor = one floor's rate). */
  helperRatePerFloor: number;
  /**
   * VAT charged on top of everything the client pays (0..1; 0.18 = 18%).
   * Stamped on each order with the resulting `vatAmount`.
   */
  vatRate: number;
} & AssemblyConfig;

/**
 * The defaults the migration seeds. Used when the `PricingConfig` row is
 * missing (an unmigrated or unseeded database still quotes) and by tests.
 */
export const DEFAULT_PRICING_CONFIG: Readonly<PricingConfigValues> =
  Object.freeze({
    intercityThresholdKm: 40,
    manualQuoteThresholdKm: 1200,
    defaultReturnAllowance: 0.35,
    quoteValidityMinutes: 20,
    tariffVersion: 1,
    maxHelpers: 4,
    elevatorDiscount: 0.3,
    helperRatePerFloor: 10,
    vatRate: 0.18,
    ...DEFAULT_ASSEMBLY_CONFIG,
  });

/** One `RouteAllowance` row: an unordered city pair, stored with cityA < cityB. */
export type RouteAllowanceValues = {
  cityA: GeorgianCity;
  cityB: GeorgianCity;
  allowance: number;
};

/**
 * A vehicle's v1 rates, as read from its `PricingRule`. Field names match the
 * Prisma columns one-for-one. These are the v1-only columns: the legacy
 * `baseFare`/`pricePerKm`/`pricePerMinute`/`minimumFare` belong to the pre-v1
 * code still running against the same database and are never read here.
 */
export type VehicleRates = {
  cityBaseFare: number;
  cityPricePerKm: number;
  cityPricePerMinute: number;
  cityMinimumFare: number;
  intercityBaseFare: number;
  intercityPricePerKm: number;
  cityCommissionRate: number;
  intercityCommissionRate: number;
};

/**
 * Whether a vehicle's v1 rates can price a trip at all. A rule whose
 * `intercityPricePerKm` or `cityMinimumFare` is not a positive number has
 * unfilled v1 columns (they default to 0) and would quote an intercity haul or
 * a short city hop at next to nothing, so `estimateDelivery` refuses it as
 * `invalid_vehicle_type` instead.
 */
export function hasUsableRates(
  rates: Pick<VehicleRates, "intercityPricePerKm" | "cityMinimumFare">,
): boolean {
  return (
    Number.isFinite(rates.intercityPricePerKm) &&
    rates.intercityPricePerKm > 0 &&
    Number.isFinite(rates.cityMinimumFare) &&
    rates.cityMinimumFare > 0
  );
}

/** What the client asked for at one end of the job. */
export type LocationHelp = {
  /** Helpers beyond the driver, 0..`maxHelpers`. */
  helpers: number;
  /** Floor the load is on; 0 = ground floor. */
  floor: number;
  /** A cargo elevator can be used at this location. */
  cargoElevator: boolean;
  /**
   * A passenger elevator can be used at this location. Earns the same
   * elevator discount as a cargo one; either is enough.
   */
  passengerElevator: boolean;
};

/** No helpers, ground floor — the value an omitted location resolves to. */
export const NO_HELP: Readonly<LocationHelp> = Object.freeze({
  helpers: 0,
  floor: 0,
  cargoElevator: false,
  passengerElevator: false,
});

/* ------------------------------------------------------------------------- */
/* Trip type and return allowance                                            */
/* ------------------------------------------------------------------------- */

/**
 * CITY or INTERCITY.
 *
 * - Both ends resolve to DIFFERENT cities: INTERCITY.
 * - Both resolve to the SAME city: CITY — unless the route is at least
 *   `intercityThresholdKm` long, which is INTERCITY. A stray ", Tbilisi" in a
 *   long-haul address (a company's registered office, a typo) must not price a
 *   300 km run on the city per-minute tariff.
 * - Either end unresolved (a village, a depot): the distance decides —
 *   `< thresholdKm` is CITY, anything else INTERCITY.
 */
export function classifyTrip(
  {
    pickupCity,
    dropoffCity,
    distanceKm,
  }: {
    pickupCity: GeorgianCity | null;
    dropoffCity: GeorgianCity | null;
    distanceKm: number;
  },
  intercityThresholdKm: number = DEFAULT_PRICING_CONFIG.intercityThresholdKm,
): TripType {
  if (
    pickupCity !== null &&
    dropoffCity !== null &&
    pickupCity !== dropoffCity
  ) {
    return "INTERCITY";
  }
  // Same city, or an unresolved end: the distance has the last word.
  return distanceKm < intercityThresholdKm ? "CITY" : "INTERCITY";
}

/**
 * An unordered city pair in its stored form: `cityA < cityB` by enum NAME
 * (plain string comparison, matching the migration's
 * `"cityA"::text < "cityB"::text` CHECK). Admin writes and lookups must both go
 * through this.
 */
export function normaliseCityPair(
  a: GeorgianCity,
  b: GeorgianCity,
): [GeorgianCity, GeorgianCity] {
  return a < b ? [a, b] : [b, a];
}

/**
 * The return allowance for a trip.
 *
 * - CITY trip: 0 (no return leg is charged).
 * - INTERCITY with both cities known and a matching `RouteAllowance` row: that
 *   row's allowance (pair order does not matter).
 * - Otherwise: `defaultAllowance` (an unresolved end or an unlisted pair).
 */
export function returnAllowanceFor(
  {
    tripType,
    pickupCity,
    dropoffCity,
  }: {
    tripType: TripType;
    pickupCity: GeorgianCity | null;
    dropoffCity: GeorgianCity | null;
  },
  routes: readonly RouteAllowanceValues[],
  defaultAllowance: number = DEFAULT_PRICING_CONFIG.defaultReturnAllowance,
): number {
  if (tripType === "CITY") {
    return 0;
  }
  if (pickupCity === null || dropoffCity === null) {
    return defaultAllowance;
  }
  const [cityA, cityB] = normaliseCityPair(pickupCity, dropoffCity);
  const route = routes.find(
    (row) => row.cityA === cityA && row.cityB === cityB,
  );
  return route ? route.allowance : defaultAllowance;
}

/**
 * How much longer a road route is than the straight line between its ends, for
 * the manual-quote check ONLY. When routing is unavailable the quote falls back
 * to the haversine (straight-line) distance, which understates a road trip —
 * in Georgia's mountain valleys by a lot. Without this factor a routing outage
 * would let a 550 km straight-line run (well over 600 km by road) auto-quote.
 * 1.3 is the usual road-network circuity for a country-scale network; it is
 * deliberately not applied to the price itself, which is quoted on the
 * distance actually used.
 */
export const ROAD_DETOUR_FACTOR = 1.3;

/**
 * Whether a route is too long for an automatic quote (strictly greater than
 * the threshold). `straightLine` marks a haversine fallback distance (no road
 * route), which is scaled by `ROAD_DETOUR_FACTOR` before the comparison.
 */
export function isManualQuoteRequired(
  distanceKm: number,
  manualQuoteThresholdKm: number = DEFAULT_PRICING_CONFIG.manualQuoteThresholdKm,
  { straightLine = false }: { straightLine?: boolean } = {},
): boolean {
  const checkedKm = straightLine ? distanceKm * ROAD_DETOUR_FACTOR : distanceKm;
  return checkedKm > manualQuoteThresholdKm;
}

/* ------------------------------------------------------------------------- */
/* Transport                                                                 */
/* ------------------------------------------------------------------------- */

/** The transport charge, itemised. Every figure is rounded to tetri. */
export type TransportBreakdown = {
  baseFare: number;
  distanceFare: number;
  /** Driving-time charge; always 0 for INTERCITY. */
  timeFare: number;
  /** `distanceFare * returnAllowance`; always 0 for CITY. */
  returnFare: number;
  /**
   * baseFare + distanceFare + timeFare + returnFare, floored at the vehicle's
   * `cityMinimumFare` for a CITY trip. Intercity has no minimum.
   */
  transportFare: number;
};

/**
 * The transport charge for one trip. Components are rounded individually and
 * the total is the sum of the rounded components (then floored for a city
 * trip), so the itemised lines always add up to the total a client is shown.
 */
export function computeTransport(
  {
    tripType,
    distanceKm,
    durationMinutes,
    returnAllowance,
  }: {
    tripType: TripType;
    distanceKm: number;
    /** Expected driving time; only priced on a CITY trip. */
    durationMinutes: number;
    /** Only applied on an INTERCITY trip. */
    returnAllowance: number;
  },
  rates: VehicleRates,
): TransportBreakdown {
  if (tripType === "CITY") {
    const baseFare = roundCurrency(rates.cityBaseFare);
    const distanceFare = roundCurrency(distanceKm * rates.cityPricePerKm);
    const timeFare = roundCurrency(durationMinutes * rates.cityPricePerMinute);
    const transportFare = roundCurrency(
      Math.max(rates.cityMinimumFare, baseFare + distanceFare + timeFare),
    );
    return { baseFare, distanceFare, timeFare, returnFare: 0, transportFare };
  }

  const baseFare = roundCurrency(rates.intercityBaseFare);
  const rawDistance = distanceKm * rates.intercityPricePerKm;
  const distanceFare = roundCurrency(rawDistance);
  const returnFare = roundCurrency(rawDistance * returnAllowance);
  const transportFare = roundCurrency(baseFare + distanceFare + returnFare);
  return { baseFare, distanceFare, timeFare: 0, returnFare, transportFare };
}

/** The platform's commission rate for a vehicle on a trip type. */
export function commissionRateFor(
  rates: Pick<VehicleRates, "cityCommissionRate" | "intercityCommissionRate">,
  tripType: TripType,
): number {
  return tripType === "CITY"
    ? rates.cityCommissionRate
    : rates.intercityCommissionRate;
}

/* ------------------------------------------------------------------------- */
/* Helpers                                                                   */
/* ------------------------------------------------------------------------- */

/**
 * The helper charge at one location: helpers * floor * ratePerFloor *
 * (1 - elevatorDiscount when a cargo or a passenger elevator is available).
 * With no floor given (ground floor, 0, or a negative value) each helper
 * costs one floor's rate (helpers * ratePerFloor), with no elevator discount.
 */
export function helperStandardFee(
  location: LocationHelp,
  ratePerFloor: number = DEFAULT_PRICING_CONFIG.helperRatePerFloor,
  elevatorDiscount: number = DEFAULT_PRICING_CONFIG.elevatorDiscount,
): number {
  if (location.helpers <= 0) {
    return 0;
  }
  if (location.floor <= 0) {
    return roundCurrency(location.helpers * ratePerFloor);
  }
  const floor = location.floor;
  const discount =
    location.cargoElevator || location.passengerElevator ? elevatorDiscount : 0;
  return roundCurrency(
    location.helpers * floor * ratePerFloor * (1 - discount),
  );
}

/**
 * `Order.helperCount` for a v1 order: the larger crew of the two ends. Kept so
 * dispatch and work-preference filtering ("can bring a helper") still work.
 */
export function crewHelperCount(
  pickup: LocationHelp,
  dropoff: LocationHelp,
): number {
  return Math.max(pickup.helpers, dropoff.helpers);
}

/* ------------------------------------------------------------------------- */
/* Service level                                                             */
/* ------------------------------------------------------------------------- */

// Priority adds a quarter, Pooling takes a tenth off — the rate owner's rule
// (2026-09-04). Since pricing model v1 the percentage applies to the TRANSPORT
// charge only: helpers are flat pass-through services and are not tiered.
export const PRIORITY_UPLIFT = 0.25;
export const POOLING_DISCOUNT = 0.1;

/**
 * The tier's effect, as a signed GEL amount, on `transportFare` (pass the
 * transport charge, NOT `price`, for a v1 order). Applied after the city
 * minimum, so Pooling may take a job below it — intended.
 */
export function serviceLevelAdjustment(
  level: ServiceLevel,
  transportFare: number,
): number {
  switch (level) {
    case "PRIORITY":
      return roundCurrency(transportFare * PRIORITY_UPLIFT);
    case "POOLING":
      return roundCurrency(-transportFare * POOLING_DISCOUNT);
    case "REGULAR":
      return 0;
    default: {
      // A fourth tier added to the schema fails to assign to `never` here.
      const exhaustive: never = level;
      throw new Error(`Unhandled service level: ${String(exhaustive)}`);
    }
  }
}

/**
 * The client's SUBTOTAL at `level` for a quote — BEFORE VAT: transport + its
 * tier adjustment + helpers + furniture assembly (= the order's
 * `price + serviceLevelAdjustment`). Add VAT with `clientChargeForServiceLevel`
 * (or `withVat`) for what the client is actually charged.
 */
export function clientTotalForServiceLevel(
  level: ServiceLevel,
  {
    transportFare,
    helperFee,
    assemblyFee = 0,
  }: { transportFare: number; helperFee: number; assemblyFee?: number },
): number {
  return roundCurrency(
    transportFare +
      serviceLevelAdjustment(level, transportFare) +
      helperFee +
      assemblyFee,
  );
}

/* ------------------------------------------------------------------------- */
/* VAT                                                                       */
/* ------------------------------------------------------------------------- */

/**
 * The VAT on a client subtotal, rounded to tetri. VAT is added ON TOP of
 * everything the client pays (transport incl. the tier, helpers, assembly) and
 * belongs to ZOMO: it is never commissioned and never part of a driver payout.
 * A non-positive or non-finite rate is no VAT.
 */
export function vatAmountFor(subtotal: number, vatRate: number): number {
  if (!Number.isFinite(vatRate) || vatRate <= 0) {
    return 0;
  }
  return roundCurrency(subtotal * vatRate);
}

/** A VAT rate as the percent a "VAT 18%" line prints (0.18 -> 18). */
export function vatPercent(vatRate: number): number {
  return Math.round(vatRate * 1000) / 10;
}

/** What a client is charged, split into the pre-VAT subtotal and the VAT. */
export type ClientCharge = {
  /** Everything before VAT: `price + serviceLevelAdjustment`. */
  subtotal: number;
  vatRate: number;
  /** `round(subtotal * vatRate)`. */
  vatAmount: number;
  /** `subtotal + vatAmount` — the figure checkout bills. */
  total: number;
};

/** A pre-VAT subtotal with VAT added on top. */
export function withVat(subtotal: number, vatRate: number): ClientCharge {
  const cleanSubtotal = roundCurrency(subtotal);
  const vatAmount = vatAmountFor(cleanSubtotal, vatRate);
  return {
    subtotal: cleanSubtotal,
    vatRate: vatAmount > 0 ? vatRate : 0,
    vatAmount,
    total: roundCurrency(cleanSubtotal + vatAmount),
  };
}

/** What the client is charged at `level`: the tier subtotal plus VAT. */
export function clientChargeForServiceLevel(
  level: ServiceLevel,
  figures: { transportFare: number; helperFee: number; assemblyFee?: number },
  vatRate: number,
): ClientCharge {
  return withVat(clientTotalForServiceLevel(level, figures), vatRate);
}

/**
 * The client's pre-VAT subtotal for a stored order:
 * `price + serviceLevelAdjustment`.
 */
export function orderSubtotal(order: {
  price: number;
  serviceLevelAdjustment: number;
}): number {
  return roundCurrency(order.price + order.serviceLevelAdjustment);
}

/**
 * THE figure a stored order charges its client: the pre-VAT subtotal plus the
 * VAT stamped at booking (`Order.vatAmount`; 0 on orders booked before VAT,
 * so those total exactly as before). `POST /api/orders/[id]/pay` bills this;
 * every client-facing "total" reads it.
 */
export function orderChargeTotal(order: {
  price: number;
  serviceLevelAdjustment: number;
  vatAmount?: number | null;
}): number {
  return roundCurrency(orderSubtotal(order) + (order.vatAmount ?? 0));
}

/* ------------------------------------------------------------------------- */
/* The whole quote                                                           */
/* ------------------------------------------------------------------------- */

/**
 * The itemised quote, as stored on the order and returned by the estimate
 * endpoint. Client-facing: contains no commission figure.
 */
export type PriceBreakdown = TransportBreakdown & {
  tripType: TripType;
  /** 0 for CITY. */
  returnAllowance: number;
  pickupHelperFee: number;
  dropoffHelperFee: number;
  /** pickupHelperFee + dropoffHelperFee — the pass-through helper charge. */
  helperFee: number;
  /**
   * Furniture disassembly / assembly on the listed items — a pass-through
   * like `helperFee` (never tiered, never commissioned). 0 when none.
   */
  assemblyFee: number;
  /** transportFare + helperFee + assemblyFee — the quoted total before the tier. */
  price: number;
};

/** Everything `computeQuote` needs once the route and the data are in hand. */
export type QuoteComputationInput = {
  distanceKm: number;
  durationMinutes: number;
  pickupCity: GeorgianCity | null;
  dropoffCity: GeorgianCity | null;
  pickupHelp: LocationHelp;
  dropoffHelp: LocationHelp;
  /**
   * The furniture assembly charge, already priced from server-side data
   * (`priceAssemblyLines`). Omitted = 0.
   */
  assemblyFee?: number;
};

/**
 * The full itemised quote from resolved inputs: classify the trip, pick the
 * return allowance, price transport and helpers. Does NOT check the manual
 * quote threshold or helper limits — callers do (`estimateDelivery`).
 */
export function computeQuote(
  input: QuoteComputationInput,
  {
    rates,
    config = DEFAULT_PRICING_CONFIG,
    routes = [],
  }: {
    rates: VehicleRates;
    config?: PricingConfigValues;
    routes?: readonly RouteAllowanceValues[];
  },
): PriceBreakdown {
  const tripType = classifyTrip(input, config.intercityThresholdKm);
  const returnAllowance = returnAllowanceFor(
    { tripType, pickupCity: input.pickupCity, dropoffCity: input.dropoffCity },
    routes,
    config.defaultReturnAllowance,
  );
  const transport = computeTransport(
    {
      tripType,
      distanceKm: input.distanceKm,
      durationMinutes: input.durationMinutes,
      returnAllowance,
    },
    rates,
  );
  const pickupHelperFee = helperStandardFee(
    input.pickupHelp,
    config.helperRatePerFloor,
    config.elevatorDiscount,
  );
  const dropoffHelperFee = helperStandardFee(
    input.dropoffHelp,
    config.helperRatePerFloor,
    config.elevatorDiscount,
  );
  const helperFee = roundCurrency(pickupHelperFee + dropoffHelperFee);
  const assemblyFee = roundCurrency(Math.max(0, input.assemblyFee ?? 0));

  return {
    tripType,
    returnAllowance,
    ...transport,
    pickupHelperFee,
    dropoffHelperFee,
    helperFee,
    assemblyFee,
    price: roundCurrency(transport.transportFare + helperFee + assemblyFee),
  };
}

/** When a quote computed at `quotedAt` stops being honoured. */
export function quoteExpiresAt(
  quotedAt: Date,
  quoteValidityMinutes: number = DEFAULT_PRICING_CONFIG.quoteValidityMinutes,
): Date {
  return new Date(quotedAt.getTime() + quoteValidityMinutes * 60_000);
}
