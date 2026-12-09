/**
 * `orderLifecycleTimes` (`src/lib/orders/lifecycle-times.ts`): which of
 * `Order.claimedAt` / `acceptedAt` / `cancelledAt` each status transition
 * writes. Pure — no browser, no database.
 */

import { expect, test } from "@playwright/test";

import { orderLifecycleTimes } from "@/lib/orders/lifecycle-times";

const now = new Date("2026-12-09T10:00:00Z");

test("a driver's claim is also the acceptance: both at the same instant", () => {
  expect(orderLifecycleTimes("DRIVER_CLAIM", now)).toEqual({
    claimedAt: now,
    acceptedAt: now,
  });
});

test("a company claim stamps only claimedAt", () => {
  expect(orderLifecycleTimes("COMPANY_CLAIM", now)).toEqual({ claimedAt: now });
});

test("a company dispatch stamps only acceptedAt, keeping the claim time", () => {
  expect(orderLifecycleTimes("COMPANY_DISPATCH", now)).toEqual({
    acceptedAt: now,
  });
});

test("a cancel stamps cancelledAt and keeps claim/accept history", () => {
  expect(orderLifecycleTimes("CANCEL", now)).toEqual({ cancelledAt: now });
});

test("returning to the market clears the claim it undoes", () => {
  expect(orderLifecycleTimes("RETURN_TO_MARKET", now)).toEqual({
    claimedAt: null,
    acceptedAt: null,
  });
});

test("defaults to the current time", () => {
  const before = Date.now();
  const { cancelledAt } = orderLifecycleTimes("CANCEL");
  expect(cancelledAt?.getTime()).toBeGreaterThanOrEqual(before);
  expect(cancelledAt?.getTime()).toBeLessThanOrEqual(Date.now());
});
