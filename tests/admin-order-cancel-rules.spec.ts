/**
 * Staff cancelling an order (`src/lib/orders/admin-cancel-rules.ts`): which
 * statuses may be cancelled and what the body must hold. Pure — no browser,
 * no database.
 */

import { expect, test } from "@playwright/test";

import {
  ADMIN_CANCELLABLE_STATUSES,
  ADMIN_CANCEL_ORDER_ROLES,
  MAX_ADMIN_CANCEL_REASON_LENGTH,
  isAdminCancellableStatus,
  parseAdminCancelBody,
} from "@/lib/orders/admin-cancel-rules";

test("every status but COMPLETED and CANCELLED may be cancelled", () => {
  for (const status of [
    "INITIATED",
    "PENDING",
    "CLAIMED",
    "ACCEPTED",
    "IN_TRANSIT",
  ]) {
    expect(isAdminCancellableStatus(status), status).toBe(true);
  }

  expect(isAdminCancellableStatus("COMPLETED")).toBe(false);
  expect(isAdminCancellableStatus("CANCELLED")).toBe(false);
});

test("the allow-list names exactly the five open statuses", () => {
  expect([...ADMIN_CANCELLABLE_STATUSES].sort()).toEqual(
    ["ACCEPTED", "CLAIMED", "INITIATED", "IN_TRANSIT", "PENDING"].sort(),
  );
});

test("an unknown status is not cancellable", () => {
  expect(isAdminCancellableStatus("SOMETHING_NEW")).toBe(false);
});

test("only super admins may cancel", () => {
  expect(ADMIN_CANCEL_ORDER_ROLES).toEqual(["SUPER_ADMIN"]);
});

test("the reason is required, trimmed and bounded", () => {
  expect(parseAdminCancelBody({ reason: "  Client called  " })).toEqual({
    reason: "Client called",
  });
  expect(parseAdminCancelBody({})).toEqual({ error: "REASON_REQUIRED" });
  expect(parseAdminCancelBody({ reason: "   " })).toEqual({
    error: "REASON_REQUIRED",
  });
  expect(parseAdminCancelBody({ reason: 5 })).toEqual({
    error: "REASON_REQUIRED",
  });
  expect(
    parseAdminCancelBody({
      reason: "x".repeat(MAX_ADMIN_CANCEL_REASON_LENGTH + 1),
    }),
  ).toEqual({ error: "REASON_TOO_LONG" });
  expect(parseAdminCancelBody(null)).toEqual({ error: "INVALID_BODY" });
  expect(parseAdminCancelBody(["reason"])).toEqual({ error: "INVALID_BODY" });
});
