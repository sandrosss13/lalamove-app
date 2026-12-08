/**
 * Closing a delivery (`POST /api/orders/[id]/complete`): the body rules from
 * `src/lib/orders/completion.ts`, and the guarantee that completion charges
 * nothing for time any more — waiting and helper overtime were removed. Also
 * how a HISTORIC order's overtime still totals (`adminOrderTotalGel`).
 *
 * Pure functions plus a source check of the route — no browser, no server, no
 * database. The route itself writes to the shared production database and is
 * not exercised here.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { adminOrderTotalGel } from "@/lib/admin/orders-filters";
import {
  MAX_RECEIVED_BY_LENGTH,
  parseCompletionBody,
} from "@/lib/orders/completion";
import { hasStopWork, stopWorkOf } from "@/lib/orders/stop-work";

test.describe("parseCompletionBody", () => {
  test("an empty body completes, with nobody named", () => {
    expect(parseCompletionBody({})).toEqual({ data: { receivedBy: null } });
  });

  test("legacy minute fields are accepted and ignored, whatever they hold", () => {
    // What the driver app still sends, plus values the old route refused.
    for (const legacy of [
      { waitingMinutes: 0 },
      {
        waitingMinutes: 999,
        pickupHelperMinutes: 500,
        dropoffHelperMinutes: 90,
      },
      { waitingMinutes: -1 },
      { waitingMinutes: 1.5, pickupHelperMinutes: "abc" },
      { pickupHelperMinutes: 1_000_000, dropoffHelperMinutes: null },
    ]) {
      const parsed = parseCompletionBody({ ...legacy, receivedBy: " Nino " });
      // Only the recipient comes out: nothing that could be stored or billed.
      expect(parsed).toEqual({ data: { receivedBy: "Nino" } });
    }
  });

  test("receivedBy: absent, null and blank are all 'nobody named'", () => {
    for (const receivedBy of [undefined, null, "", "   "]) {
      expect(parseCompletionBody({ receivedBy })).toEqual({
        data: { receivedBy: null },
      });
    }
  });

  test("receivedBy: wrong type or too long is refused", () => {
    expect(parseCompletionBody({ receivedBy: 42 })).toEqual({
      error: "RECEIVED_BY_NOT_STRING",
    });
    expect(
      parseCompletionBody({
        receivedBy: "x".repeat(MAX_RECEIVED_BY_LENGTH + 1),
      }),
    ).toEqual({ error: "RECEIVED_BY_TOO_LONG" });
    expect(
      parseCompletionBody({ receivedBy: "x".repeat(MAX_RECEIVED_BY_LENGTH) }),
    ).toEqual({ data: { receivedBy: "x".repeat(MAX_RECEIVED_BY_LENGTH) } });
  });

  test("a non-object body is refused", () => {
    for (const body of [null, 5, "text"]) {
      expect(parseCompletionBody(body)).toEqual({ error: "NOT_AN_OBJECT" });
    }
  });
});

test.describe("completion charges nothing for time", () => {
  const route = readFileSync(
    path.join(process.cwd(), "src/app/api/orders/[id]/complete/route.ts"),
    "utf8",
  );

  test("the completing update writes no overtime and no minutes", () => {
    const update = route.slice(route.indexOf("tx.order.update("));
    const start = update.indexOf("data: {");
    const data = update.slice(start, update.indexOf("},", start));
    for (const column of [
      "overtimeFee",
      "helperOvertimeFee",
      "overtimeDriverPayout",
      "waitingMinutes",
      "pickupHelperMinutes",
      "dropoffHelperMinutes",
    ]) {
      expect(data).not.toContain(column);
    }
    expect(data).toContain("status: OrderStatus.COMPLETED");
  });

  test("the route no longer reads a vehicle's waiting allowance or rate", () => {
    expect(route).not.toContain("freeLoadingMinutes:");
    expect(route).not.toContain("overtimeRatePerMinute:");
    expect(route).not.toContain("loadPricingConfig");
  });
});

test.describe("the client's total", () => {
  test("a historic order's overtime still adds to its total", () => {
    expect(
      adminOrderTotalGel({
        price: 480.21,
        serviceLevelAdjustment: 0,
        vatAmount: 0,
        overtimeFee: 5,
        helperOvertimeFee: 40,
      }),
    ).toBe(525.21);
    // A caller without the column still gets the pre-v1 sum.
    expect(
      adminOrderTotalGel({
        price: 100,
        serviceLevelAdjustment: 25,
        vatAmount: 0,
        overtimeFee: 0,
      }),
    ).toBe(125);
  });
});

test.describe("stop work", () => {
  const row = {
    pickupHelpers: 2,
    pickupFloor: 3,
    pickupCargoElevator: false,
    pickupPassengerElevator: true,
    dropoffHelpers: 0,
    dropoffFloor: 0,
    dropoffCargoElevator: false,
    dropoffPassengerElevator: false,
  };

  test("shapes both stops from the row", () => {
    expect(stopWorkOf(row)).toEqual({
      pickupWork: {
        helpers: 2,
        floor: 3,
        cargoElevator: false,
        passengerElevator: true,
        helperMinutesRequired: false,
      },
      dropoffWork: {
        helpers: 0,
        floor: 0,
        cargoElevator: false,
        passengerElevator: false,
        helperMinutesRequired: false,
      },
    });
  });

  test("helper minutes are never required (helper overtime was removed)", () => {
    // Still in the shape: the driver app gates a minutes input on it, so it
    // must stay false on every stop — booked helpers or not.
    const { pickupWork, dropoffWork } = stopWorkOf({
      ...row,
      pickupHelpers: 4,
    });
    expect(pickupWork.helperMinutesRequired).toBe(false);
    expect(dropoffWork.helperMinutesRequired).toBe(false);
  });

  test("a stop at the column defaults says nothing", () => {
    const { pickupWork, dropoffWork } = stopWorkOf(row);
    expect(hasStopWork(pickupWork)).toBe(true);
    expect(hasStopWork(dropoffWork)).toBe(false);
    expect(
      hasStopWork({
        helpers: 0,
        floor: 0,
        cargoElevator: true,
        passengerElevator: false,
        helperMinutesRequired: false,
      }),
    ).toBe(true);
    expect(
      hasStopWork({
        helpers: 0,
        floor: 0,
        cargoElevator: false,
        passengerElevator: true,
        helperMinutesRequired: false,
      }),
    ).toBe(true);
  });
});
