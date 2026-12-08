/**
 * VAT 18% (pricing sheet v1.3): VAT is added ON TOP of everything the client
 * pays — transport incl. the service-level tier, helpers and furniture
 * assembly — and belongs to ZOMO. Commission and driver payout are computed
 * before VAT and never move with it. Orders booked before VAT
 * (`vatAmount` 0) total exactly as they always did.
 *
 * Pure specs: no browser, no database.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { adminOrderTotalGel } from "@/lib/admin/orders-filters";
import { quotedOrderPayout } from "@/lib/orders/payout";
import { computeDocumentFinance } from "@/lib/orders/service-document";
import {
  clientChargeForServiceLevel,
  clientTotalForServiceLevel,
  commissionRateFor,
  computeQuote,
  DEFAULT_PRICING_CONFIG,
  orderChargeTotal,
  orderSubtotal,
  serviceLevelAdjustment,
  vatAmountFor,
  vatPercent,
  withVat,
  type VehicleRates,
} from "@/lib/pricing-engine";

/** BOX_TRUCK as written by migration 20261210120000_pricing_v1_3_vat. */
const BOX_TRUCK_V13: VehicleRates = {
  cityBaseFare: 150,
  cityPricePerKm: 4.25,
  cityPricePerMinute: 0.4,
  cityMinimumFare: 150,
  intercityBaseFare: 100,
  intercityPricePerKm: 4.15,
  cityCommissionRate: 0.18,
  intercityCommissionRate: 0.13,
};

const TWO_HELPERS_FLOOR_1 = {
  helpers: 2,
  floor: 1,
  cargoElevator: false,
  passengerElevator: false,
};

test.describe("VAT defaults and arithmetic", () => {
  test("the default VAT rate is 18%", () => {
    expect(DEFAULT_PRICING_CONFIG.vatRate).toBe(0.18);
    expect(vatPercent(0.18)).toBe(18);
    expect(vatPercent(0.185)).toBe(18.5);
  });

  test("VAT is rounded to tetri; no or a bad rate is no VAT", () => {
    expect(vatAmountFor(226.95, 0.18)).toBe(40.85);
    expect(vatAmountFor(100, 0.18)).toBe(18);
    expect(vatAmountFor(100, 0)).toBe(0);
    expect(vatAmountFor(100, -0.1)).toBe(0);
    expect(vatAmountFor(100, Number.NaN)).toBe(0);
  });

  test("withVat adds VAT on top of the subtotal", () => {
    expect(withVat(226.95, 0.18)).toEqual({
      subtotal: 226.95,
      vatRate: 0.18,
      vatAmount: 40.85,
      total: 267.8,
    });
    expect(withVat(100, 0)).toEqual({
      subtotal: 100,
      vatRate: 0,
      vatAmount: 0,
      total: 100,
    });
  });
});

test.describe("VAT covers transport incl. the tier, helpers and assembly", () => {
  const figures = { transportFare: 200, helperFee: 40, assemblyFee: 60 };

  test("REGULAR: (200 + 40 + 60) * 1.18", () => {
    const charge = clientChargeForServiceLevel("REGULAR", figures, 0.18);
    expect(charge.subtotal).toBe(300);
    expect(charge.vatAmount).toBe(54);
    expect(charge.total).toBe(354);
  });

  test("PRIORITY: the +25% on transport is inside the VAT base", () => {
    const charge = clientChargeForServiceLevel("PRIORITY", figures, 0.18);
    // 200 + 50 + 40 + 60 = 350; VAT 63.
    expect(charge.subtotal).toBe(350);
    expect(charge.vatAmount).toBe(63);
    expect(charge.total).toBe(413);
  });

  test("POOLING: the -10% on transport is inside the VAT base", () => {
    const charge = clientChargeForServiceLevel("POOLING", figures, 0.18);
    // 200 - 20 + 40 + 60 = 280; VAT 50.4.
    expect(charge.subtotal).toBe(280);
    expect(charge.vatAmount).toBe(50.4);
    expect(charge.total).toBe(330.4);
  });

  test("the pre-VAT subtotal is unchanged from before VAT", () => {
    for (const level of ["PRIORITY", "REGULAR", "POOLING"] as const) {
      expect(clientChargeForServiceLevel(level, figures, 0.18).subtotal).toBe(
        clientTotalForServiceLevel(level, figures),
      );
    }
  });
});

test.describe("commission and driver payout are computed before VAT", () => {
  test("the payout split takes no VAT input and does not change with it", () => {
    const transportFare = 186.95;
    const adjustment = serviceLevelAdjustment("PRIORITY", transportFare);
    const payout = quotedOrderPayout({
      transportFare,
      serviceLevelAdjustment: adjustment,
      helperFee: 40,
      assemblyFee: 60,
      commissionRate: 0.18,
    });
    const withVat18 = clientChargeForServiceLevel(
      "PRIORITY",
      { transportFare, helperFee: 40, assemblyFee: 60 },
      0.18,
    );
    const withoutVat = clientChargeForServiceLevel(
      "PRIORITY",
      { transportFare, helperFee: 40, assemblyFee: 60 },
      0,
    );
    // Commission basis = transport + tier, never the VAT-inclusive total.
    expect(payout.commissionBasis).toBe(
      Math.round((transportFare + adjustment) * 100) / 100,
    );
    // Commission + driver payout = the pre-VAT subtotal: VAT goes to neither
    // party's split — it is ZOMO's on top.
    expect(
      Math.round((payout.commission + payout.driverPayout) * 100) / 100,
    ).toBe(withoutVat.total);
    expect(withVat18.total).toBeGreaterThan(withoutVat.total);
    expect(
      Math.round((withVat18.total - withVat18.vatAmount) * 100) / 100,
    ).toBe(Math.round((payout.commission + payout.driverPayout) * 100) / 100);
  });
});

test.describe("what a stored order charges", () => {
  test("a VAT order charges price + adjustment + vatAmount", () => {
    const order = {
      price: 226.95,
      serviceLevelAdjustment: 0,
      vatAmount: 40.85,
    };
    expect(orderSubtotal(order)).toBe(226.95);
    expect(orderChargeTotal(order)).toBe(267.8);
    expect(adminOrderTotalGel({ ...order, overtimeFee: 0 })).toBe(267.8);
  });

  test("a historic order (vatAmount 0 / absent) totals exactly as before", () => {
    const order = { price: 100.1, serviceLevelAdjustment: 25.2 };
    expect(orderChargeTotal(order)).toBe(125.3);
    expect(orderChargeTotal({ ...order, vatAmount: 0 })).toBe(125.3);
    expect(orderChargeTotal({ ...order, vatAmount: null })).toBe(125.3);
    expect(adminOrderTotalGel({ ...order, vatAmount: 0, overtimeFee: 5 })).toBe(
      130.3,
    );
  });

  test("the pay endpoint bills orderChargeTotal (VAT included) and selects vatAmount", () => {
    const source = readFileSync(
      join(process.cwd(), "src/app/api/orders/[id]/pay/route.ts"),
      "utf8",
    );
    expect(source).toContain("const amount = orderChargeTotal(order);");
    expect(source).toMatch(/vatAmount: true/);
  });

  test("order creation stamps VAT on the pre-VAT subtotal, after the payout", () => {
    const source = readFileSync(
      join(process.cwd(), "src/lib/orders/order-write.ts"),
      "utf8",
    );
    expect(source).toContain("vatAmount: charge.vatAmount");
    expect(source).toMatch(
      /withVat\(\s*roundCurrency\(breakdown\.price \+ adjustment\),\s*vatRate,?\s*\)/,
    );
  });
});

test.describe("order document (PDF) finance", () => {
  const base = {
    overtimeFee: 0,
    helperOvertimeFee: 0,
    helperFee: 40,
    pickupHelperFee: 20,
    dropoffHelperFee: 20,
    transportFare: 186.95,
    tariffVersion: 3,
    paymentStatus: "PAID" as const,
  };

  test("a VAT order prints the stamped VAT and lines that reconcile to the subtotal", () => {
    const finance = computeDocumentFinance({
      ...base,
      price: 226.95,
      serviceLevelAdjustment: 0,
      vatAmount: 40.85,
      vatRate: 0.18,
    });
    expect(finance.total).toBe(267.8);
    expect(finance.vat).toBe(40.85);
    expect(finance.vatRate).toBe(0.18);
    expect(finance.transport).toBe(186.95);
    expect(finance.services).toBe(40);
    expect(
      Math.round(
        (finance.transport + finance.services + finance.discount) * 100,
      ) / 100,
    ).toBe(Math.round((finance.total - finance.vat) * 100) / 100);
  });

  test("a historic order still backs VAT out of its total, as before", () => {
    const finance = computeDocumentFinance({
      ...base,
      price: 118,
      serviceLevelAdjustment: 0,
      vatAmount: 0,
      vatRate: 0,
      helperFee: 0,
      pickupHelperFee: 0,
      dropoffHelperFee: 0,
      transportFare: 118,
    });
    expect(finance.total).toBe(118);
    expect(finance.vat).toBe(18);
    expect(finance.vatRate).toBe(0.18);
    expect(finance.transport).toBe(118);
  });
});

test.describe("worked example: Box Truck, city, 7 km / 18 min, 2 helpers floor 1 both ends", () => {
  const quote = computeQuote(
    {
      distanceKm: 7,
      durationMinutes: 18,
      pickupCity: "TBILISI",
      dropoffCity: "TBILISI",
      pickupHelp: TWO_HELPERS_FLOOR_1,
      dropoffHelp: TWO_HELPERS_FLOOR_1,
    },
    { rates: BOX_TRUCK_V13, config: DEFAULT_PRICING_CONFIG },
  );

  test("transport 186.95 (time charge on driving minutes), helpers 40", () => {
    expect(quote.tripType).toBe("CITY");
    expect(quote.baseFare).toBe(150);
    expect(quote.distanceFare).toBe(29.75);
    // 18 min x 0.40 — minutes, not seconds.
    expect(quote.timeFare).toBe(7.2);
    expect(quote.transportFare).toBe(186.95);
    expect(quote.helperFee).toBe(40);
    expect(quote.price).toBe(226.95);
  });

  test("REGULAR: subtotal 226.95 + VAT 40.85 = 267.80; commission 33.65, payout 193.30", () => {
    const charge = clientChargeForServiceLevel("REGULAR", quote, 0.18);
    expect(charge).toEqual({
      subtotal: 226.95,
      vatRate: 0.18,
      vatAmount: 40.85,
      total: 267.8,
    });
    const payout = quotedOrderPayout({
      transportFare: quote.transportFare,
      serviceLevelAdjustment: 0,
      helperFee: quote.helperFee,
      commissionRate: commissionRateFor(BOX_TRUCK_V13, quote.tripType),
    });
    expect(payout.commission).toBe(33.65);
    expect(payout.driverPayout).toBe(193.3);
  });
});
