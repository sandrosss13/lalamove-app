/**
 * Refunds recorded by staff (`src/lib/orders/refund-rules.ts`): the request
 * body, the caps on what may be refunded and charged to the driver, the
 * transitions, the exactly-once driver charge and the `REFUNDED` payment.
 * Pure — no browser, no database.
 */

import { expect, test } from "@playwright/test";

import {
  REFUND_ROLES,
  canChargeDriverForOrder,
  driverChargeToPost,
  parseCreateRefundBody,
  parseGelAmountToTetri,
  paymentStatusAfterRefunds,
  refundCancelDecision,
  refundCaps,
  refundCompleteDecision,
  refundCreateRefusal,
  refundLedgerReason,
  refundTotals,
  type ExistingRefund,
} from "@/lib/orders/refund-rules";

const refund = (
  status: ExistingRefund["status"],
  amount: number,
  driverChargeAmount: number | null = null,
): ExistingRefund => ({ status, amount, driverChargeAmount });

test.describe("request body", () => {
  test("GEL amounts become tetri; at most two decimals; positive", () => {
    expect(parseGelAmountToTetri(50)).toBe(5000);
    expect(parseGelAmountToTetri("12.34")).toBe(1234);
    expect(parseGelAmountToTetri(0.1 + 0.2)).toBe(30);
    expect(parseGelAmountToTetri(1.005)).toBeNull();
    expect(parseGelAmountToTetri(0)).toBeNull();
    expect(parseGelAmountToTetri(-5)).toBeNull();
    expect(parseGelAmountToTetri("abc")).toBeNull();
    expect(parseGelAmountToTetri("1e3")).toBeNull();
    expect(parseGelAmountToTetri(null)).toBeNull();
  });

  test("a full body parses, trimmed", () => {
    expect(
      parseCreateRefundBody({
        title: " Damaged chair ",
        reason: " Leg broke ",
        amount: "50",
        driverChargeAmount: 20,
      }),
    ).toEqual({
      title: "Damaged chair",
      reason: "Leg broke",
      amountTetri: 5000,
      driverChargeTetri: 2000,
    });
  });

  test("no driver charge: missing, null, empty or zero", () => {
    for (const driverChargeAmount of [undefined, null, "", 0, "0"]) {
      expect(
        parseCreateRefundBody({
          title: "t",
          reason: "r",
          amount: 5,
          driverChargeAmount,
        }),
      ).toMatchObject({ driverChargeTetri: null });
    }
  });

  test("each missing or invalid field is named", () => {
    const ok = { title: "t", reason: "r", amount: 5 };
    expect(parseCreateRefundBody(null)).toEqual({ error: "INVALID_BODY" });
    expect(parseCreateRefundBody({ ...ok, title: " " })).toEqual({
      error: "TITLE_REQUIRED",
    });
    expect(parseCreateRefundBody({ ...ok, title: "x".repeat(121) })).toEqual({
      error: "TITLE_TOO_LONG",
    });
    expect(parseCreateRefundBody({ ...ok, reason: "" })).toEqual({
      error: "REASON_REQUIRED",
    });
    expect(parseCreateRefundBody({ ...ok, amount: 0 })).toEqual({
      error: "INVALID_AMOUNT",
    });
    expect(
      parseCreateRefundBody({ ...ok, driverChargeAmount: "-3" }),
    ).toEqual({ error: "INVALID_DRIVER_CHARGE" });
  });
});

test.describe("caps", () => {
  test("the client total caps every non-cancelled refund together", () => {
    const caps = refundCaps({
      paidAmount: 118,
      totalDriverCost: 80,
      refunds: [refund("COMPLETED", 50, 20), refund("PENDING", 30)],
    });

    expect(caps).toEqual({
      paidTetri: 11800,
      committedTetri: 8000,
      remainingTetri: 3800,
      driverEarnedTetri: 8000,
      committedDriverChargeTetri: 2000,
      remainingDriverChargeTetri: 6000,
    });
  });

  test("cancelled refunds count towards nothing", () => {
    const caps = refundCaps({
      paidAmount: 100,
      totalDriverCost: 70,
      refunds: [refund("CANCELLED", 100, 70)],
    });

    expect(caps.remainingTetri).toBe(10000);
    expect(caps.remainingDriverChargeTetri).toBe(7000);
  });

  test("float amounts sum in tetri, exactly", () => {
    const caps = refundCaps({
      paidAmount: 0.3,
      totalDriverCost: 0.2,
      refunds: [refund("PENDING", 0.1), refund("PENDING", 0.2)],
    });

    expect(caps.remainingTetri).toBe(0);
  });

  const base = {
    paymentStatus: "PAID",
    caps: refundCaps({
      paidAmount: 100,
      totalDriverCost: 70,
      refunds: [refund("COMPLETED", 50, 20)],
    }),
    driverChargeAllowed: true,
  };

  test("up to the remaining total is allowed; a tetri more is not", () => {
    expect(
      refundCreateRefusal({ ...base, amountTetri: 5000, driverChargeTetri: null }),
    ).toBeNull();
    expect(
      refundCreateRefusal({ ...base, amountTetri: 5001, driverChargeTetri: null }),
    ).toBe("EXCEEDS_PAID");
  });

  test("only a PAID payment can be refunded", () => {
    for (const paymentStatus of [null, "PENDING", "FAILED", "REFUNDED"]) {
      expect(
        refundCreateRefusal({
          ...base,
          paymentStatus,
          amountTetri: 100,
          driverChargeTetri: null,
        }),
      ).toBe("NOT_PAID");
    }
  });

  test("the driver charge is capped by earnings less earlier charges", () => {
    // Earned 70, already charged 20: 50 may still be charged.
    expect(
      refundCreateRefusal({ ...base, amountTetri: 5000, driverChargeTetri: 5000 }),
    ).toBeNull();

    const tighter = {
      ...base,
      caps: refundCaps({
        paidAmount: 200,
        totalDriverCost: 70,
        refunds: [refund("COMPLETED", 50, 20)],
      }),
    };
    expect(
      refundCreateRefusal({
        ...tighter,
        amountTetri: 10000,
        driverChargeTetri: 5001,
      }),
    ).toBe("DRIVER_CHARGE_EXCEEDS_EARNINGS");
  });

  test("a driver charge never exceeds the refund itself", () => {
    expect(
      refundCreateRefusal({ ...base, amountTetri: 1000, driverChargeTetri: 1001 }),
    ).toBe("DRIVER_CHARGE_EXCEEDS_AMOUNT");
  });

  test("a driver charge where the pay is not in a wallet is refused", () => {
    expect(
      refundCreateRefusal({
        ...base,
        driverChargeAllowed: false,
        amountTetri: 1000,
        driverChargeTetri: 500,
      }),
    ).toBe("DRIVER_CHARGE_NOT_ALLOWED");
    // …but the refund without a charge is fine.
    expect(
      refundCreateRefusal({
        ...base,
        driverChargeAllowed: false,
        amountTetri: 1000,
        driverChargeTetri: null,
      }),
    ).toBeNull();
  });
});

test.describe("who can be charged", () => {
  const job = {
    status: "COMPLETED",
    paymentMethodType: "CARD",
    paymentType: "REGULAR",
    companyId: null,
    driverClaimedAs: "INDEPENDENT" as const,
    driver: { companyId: null },
  };

  test("an independent driver's completed card job: yes, gateway or not", () => {
    expect(canChargeDriverForOrder(job)).toBe(true);
    expect(canChargeDriverForOrder({ ...job, paymentType: "INVOICE" })).toBe(
      true,
    );
  });

  test("a fleet's job, a roster driver, cash, no driver, not completed: no", () => {
    expect(canChargeDriverForOrder({ ...job, companyId: "co1" })).toBe(false);
    expect(
      canChargeDriverForOrder({ ...job, driver: { companyId: "co1" } }),
    ).toBe(false);
    expect(
      canChargeDriverForOrder({ ...job, driverClaimedAs: "ROSTER" }),
    ).toBe(false);
    expect(canChargeDriverForOrder({ ...job, paymentMethodType: "CASH" })).toBe(
      false,
    );
    expect(canChargeDriverForOrder({ ...job, driver: null })).toBe(false);
    expect(canChargeDriverForOrder({ ...job, status: "CANCELLED" })).toBe(
      false,
    );
  });
});

test.describe("transitions", () => {
  test("complete: only PENDING moves; a repeat is a no-op", () => {
    expect(refundCompleteDecision("PENDING")).toBe("COMPLETE");
    expect(refundCompleteDecision("COMPLETED")).toBe("ALREADY_COMPLETED");
    expect(refundCompleteDecision("CANCELLED")).toBe("REFUSED_CANCELLED");
  });

  test("void: only PENDING; completed money stays recorded", () => {
    expect(refundCancelDecision("PENDING")).toBe("CANCEL");
    expect(refundCancelDecision("CANCELLED")).toBe("ALREADY_CANCELLED");
    expect(refundCancelDecision("COMPLETED")).toBe("REFUSED_COMPLETED");
  });

  test("the driver charge is posted once, as a debit, by the winner only", () => {
    expect(
      driverChargeToPost({
        wonTransition: true,
        driverChargeAmount: 20,
        entryAlreadyPosted: false,
      }),
    ).toBe(-2000);
    expect(
      driverChargeToPost({
        wonTransition: false,
        driverChargeAmount: 20,
        entryAlreadyPosted: false,
      }),
    ).toBeNull();
    expect(
      driverChargeToPost({
        wonTransition: true,
        driverChargeAmount: 20,
        entryAlreadyPosted: true,
      }),
    ).toBeNull();
    expect(
      driverChargeToPost({
        wonTransition: true,
        driverChargeAmount: null,
        entryAlreadyPosted: false,
      }),
    ).toBeNull();
  });
});

test.describe("payment status", () => {
  test("REFUNDED once completed refunds reach the paid total", () => {
    expect(
      paymentStatusAfterRefunds({
        paidAmount: 100,
        refunds: [refund("COMPLETED", 60), refund("COMPLETED", 40)],
      }),
    ).toBe("REFUNDED");
  });

  test("partial, pending or cancelled refunds leave it PAID", () => {
    expect(
      paymentStatusAfterRefunds({
        paidAmount: 100,
        refunds: [refund("COMPLETED", 60), refund("PENDING", 40)],
      }),
    ).toBe("PAID");
    expect(
      paymentStatusAfterRefunds({
        paidAmount: 100,
        refunds: [refund("COMPLETED", 60), refund("CANCELLED", 40)],
      }),
    ).toBe("PAID");
  });
});

test("list totals split completed and pending, ignoring cancelled", () => {
  expect(
    refundTotals([
      refund("COMPLETED", 10.1),
      refund("COMPLETED", 0.2),
      refund("PENDING", 5),
      refund("CANCELLED", 99),
    ]),
  ).toEqual({ refunded: 10.3, pending: 5 });
});

test("the ledger reason names the refund and the order", () => {
  expect(refundLedgerReason("RF-10001", "GE-48231")).toBe(
    "Refund RF-10001 for GE-48231",
  );
});

test("only super admins manage refunds", () => {
  expect(REFUND_ROLES).toEqual(["SUPER_ADMIN"]);
});
