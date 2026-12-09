/**
 * The rules of refunds recorded by staff on the admin order page (`Refund`):
 * what a request may hold, how much may still be refunded and charged, which
 * transitions a refund may make, and when the order's payment counts as
 * refunded.
 *
 * There is no gateway: a refund is the record of money staff returned by hand.
 * A refund may **charge the driver** part of it, which is taken from the
 * driver's wallet as an `ADJUSTMENT` debit when the refund is completed
 * (`src/lib/orders/refunds.ts` does the I/O).
 *
 * Pure — the only import is the wallet's own pure rules — so
 * `tests/refund-rules.spec.ts` pins every rule with no server or database.
 * Every comparison is in integer tetri; the stored amounts are GEL floats like
 * every `Order` money column.
 */

import {
  MAX_WALLET_AMOUNT_TETRI,
  toTetri,
  walletCreditDecisionFor,
  type DriverClaimCapacity,
} from "@/lib/wallet/rules";

/** Staff roles that may create, complete or void a refund: super admins only. */
export const REFUND_ROLES = ["SUPER_ADMIN"] as const;

/** Mirrors the Prisma enum `RefundStatus`. */
export type RefundStatusValue = "PENDING" | "COMPLETED" | "CANCELLED";

export const MAX_REFUND_TITLE_LENGTH = 120;
export const MAX_REFUND_REASON_LENGTH = 1000;

/* ------------------------------------------------------------------------- */
/* Request body                                                              */
/* ------------------------------------------------------------------------- */

export type CreateRefundInput = {
  title: string;
  reason: string;
  /** GEL, > 0, at most two decimals. */
  amountTetri: number;
  /** Null for "do not charge the driver". */
  driverChargeTetri: number | null;
};

export type CreateRefundBodyError =
  | "INVALID_BODY"
  | "TITLE_REQUIRED"
  | "TITLE_TOO_LONG"
  | "REASON_REQUIRED"
  | "REASON_TOO_LONG"
  | "INVALID_AMOUNT"
  | "INVALID_DRIVER_CHARGE";

/**
 * A GEL amount from a request — a number or a numeric string, positive, with
 * at most two decimals — as integer tetri; null when it is not one.
 */
export function parseGelAmountToTetri(value: unknown): number | null {
  const number =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\s*\d+(\.\d+)?\s*$/.test(value)
        ? Number(value)
        : NaN;

  if (!Number.isFinite(number) || number <= 0) {
    return null;
  }

  const tetri = Math.round(number * 100);

  // More than two decimals is a typo, not something to round silently.
  if (Math.abs(number * 100 - tetri) > 1e-6) {
    return null;
  }

  return tetri > 0 && tetri <= MAX_WALLET_AMOUNT_TETRI ? tetri : null;
}

function requiredText(
  value: unknown,
  max: number,
): string | "REQUIRED" | "TOO_LONG" {
  if (typeof value !== "string" || value.trim() === "") {
    return "REQUIRED";
  }

  const trimmed = value.trim();

  return trimmed.length > max ? "TOO_LONG" : trimmed;
}

/**
 * `{ title, reason, amount, driverChargeAmount? }`. `driverChargeAmount`
 * missing, null, `""` or `0` means no charge.
 */
export function parseCreateRefundBody(
  raw: unknown,
): CreateRefundInput | { error: CreateRefundBodyError } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { error: "INVALID_BODY" };
  }

  const body = raw as Record<string, unknown>;

  const title = requiredText(body.title, MAX_REFUND_TITLE_LENGTH);
  if (title === "REQUIRED") return { error: "TITLE_REQUIRED" };
  if (title === "TOO_LONG") return { error: "TITLE_TOO_LONG" };

  const reason = requiredText(body.reason, MAX_REFUND_REASON_LENGTH);
  if (reason === "REQUIRED") return { error: "REASON_REQUIRED" };
  if (reason === "TOO_LONG") return { error: "REASON_TOO_LONG" };

  const amountTetri = parseGelAmountToTetri(body.amount);
  if (amountTetri === null) {
    return { error: "INVALID_AMOUNT" };
  }

  const rawCharge = body.driverChargeAmount;
  let driverChargeTetri: number | null = null;

  if (
    rawCharge !== undefined &&
    rawCharge !== null &&
    rawCharge !== "" &&
    rawCharge !== 0 &&
    !(typeof rawCharge === "string" && Number(rawCharge) === 0)
  ) {
    driverChargeTetri = parseGelAmountToTetri(rawCharge);
    if (driverChargeTetri === null) {
      return { error: "INVALID_DRIVER_CHARGE" };
    }
  }

  return { title, reason, amountTetri, driverChargeTetri };
}

/* ------------------------------------------------------------------------- */
/* Caps                                                                      */
/* ------------------------------------------------------------------------- */

/** An existing refund of the order, as the caps read it. */
export type ExistingRefund = {
  status: RefundStatusValue;
  /** GEL. */
  amount: number;
  /** GEL, or null for none. */
  driverChargeAmount: number | null;
};

/**
 * Whether a refund on this order may charge its driver: **the job's pay goes
 * (or, once the gateway confirms, will go) to that driver's own wallet.**
 *
 * That is `walletCreditDecisionFor` with the gateway confirmation taken as
 * given — the one rule that decides whose money a job is. So it requires a
 * `COMPLETED` job (a cancelled one earned the driver nothing), not cash, with
 * a driver, not a fleet's job (`Order.companyId`: the fleet is paid, and it
 * has no wallet), and not a roster driver's (held, no wallet). In every other
 * case the charge is refused; recovering money from a fleet is settled with
 * the company outside the system.
 */
export function canChargeDriverForOrder(order: {
  status: string;
  paymentMethodType: string | null;
  paymentType: string;
  companyId: string | null;
  driverClaimedAs: DriverClaimCapacity | null;
  driver: { companyId: string | null } | null;
}): boolean {
  return (
    walletCreditDecisionFor({
      orderStatus: order.status,
      paymentMethodType: order.paymentMethodType,
      gatewayConfirmed: true,
      paymentType: order.paymentType,
      orderCompanyId: order.companyId,
      claimedAs: order.driverClaimedAs,
      driver: order.driver,
    }).kind === "CREDIT"
  );
}

export type RefundCaps = {
  /** What the client paid (the admin "Total paid"), tetri. */
  paidTetri: number;
  /** Sum of the order's non-cancelled refunds, tetri. */
  committedTetri: number;
  /** What may still be refunded, tetri (never negative). */
  remainingTetri: number;
  /** What the driver earned on the order (total driver cost), tetri. */
  driverEarnedTetri: number;
  /** Sum of the order's non-cancelled driver charges, tetri. */
  committedDriverChargeTetri: number;
  /** What may still be charged to the driver, tetri (never negative). */
  remainingDriverChargeTetri: number;
};

/**
 * How much of the order may still be refunded and charged. `CANCELLED`
 * refunds count towards nothing; `PENDING` ones count, so two refunds
 * recorded side by side can never over-commit the order between them.
 */
export function refundCaps(input: {
  /** `adminOrderMoney(order).paidAmount`, GEL. */
  paidAmount: number;
  /** `adminOrderMoney(order).totalDriverCost`, GEL. */
  totalDriverCost: number;
  refunds: readonly ExistingRefund[];
}): RefundCaps {
  const live = input.refunds.filter((refund) => refund.status !== "CANCELLED");
  const paidTetri = toTetri(input.paidAmount);
  const driverEarnedTetri = toTetri(input.totalDriverCost);
  const committedTetri = live.reduce(
    (sum, refund) => sum + toTetri(refund.amount),
    0,
  );
  const committedDriverChargeTetri = live.reduce(
    (sum, refund) => sum + toTetri(refund.driverChargeAmount ?? 0),
    0,
  );

  return {
    paidTetri,
    committedTetri,
    remainingTetri: Math.max(0, paidTetri - committedTetri),
    driverEarnedTetri,
    committedDriverChargeTetri,
    remainingDriverChargeTetri: Math.max(
      0,
      driverEarnedTetri - committedDriverChargeTetri,
    ),
  };
}

export type RefundCreateRefusal =
  /** The order's payment is not `PAID` (none, pending, failed, refunded). */
  | "NOT_PAID"
  /** With the order's other refunds, more than the client paid. */
  | "EXCEEDS_PAID"
  /** A driver charge on an order whose pay is not in a driver's wallet. */
  | "DRIVER_CHARGE_NOT_ALLOWED"
  /** A driver charge larger than the refund itself. */
  | "DRIVER_CHARGE_EXCEEDS_AMOUNT"
  /** With the order's other charges, more than the driver earned on it. */
  | "DRIVER_CHARGE_EXCEEDS_EARNINGS";

/** Whether a refund may be recorded, or why not. */
export function refundCreateRefusal(input: {
  paymentStatus: string | null;
  caps: RefundCaps;
  amountTetri: number;
  driverChargeTetri: number | null;
  driverChargeAllowed: boolean;
}): RefundCreateRefusal | null {
  if (input.paymentStatus !== "PAID") {
    return "NOT_PAID";
  }

  if (input.amountTetri > input.caps.remainingTetri) {
    return "EXCEEDS_PAID";
  }

  if (input.driverChargeTetri !== null) {
    if (!input.driverChargeAllowed) {
      return "DRIVER_CHARGE_NOT_ALLOWED";
    }

    // The driver repays part of what the client gets back, never more.
    if (input.driverChargeTetri > input.amountTetri) {
      return "DRIVER_CHARGE_EXCEEDS_AMOUNT";
    }

    if (input.driverChargeTetri > input.caps.remainingDriverChargeTetri) {
      return "DRIVER_CHARGE_EXCEEDS_EARNINGS";
    }
  }

  return null;
}

/* ------------------------------------------------------------------------- */
/* Transitions                                                               */
/* ------------------------------------------------------------------------- */

/**
 * What "complete" does to a refund in `status`: only `PENDING` moves.
 * Completing a completed refund is a no-op (the second press of a button),
 * never a second charge; a voided one cannot be completed.
 */
export function refundCompleteDecision(
  status: RefundStatusValue,
): "COMPLETE" | "ALREADY_COMPLETED" | "REFUSED_CANCELLED" {
  switch (status) {
    case "PENDING":
      return "COMPLETE";
    case "COMPLETED":
      return "ALREADY_COMPLETED";
    case "CANCELLED":
      return "REFUSED_CANCELLED";
  }
}

/**
 * What "void" does to a refund in `status`: only a `PENDING` one — recorded
 * by mistake — may be voided; money already returned stays recorded.
 */
export function refundCancelDecision(
  status: RefundStatusValue,
): "CANCEL" | "ALREADY_CANCELLED" | "REFUSED_COMPLETED" {
  switch (status) {
    case "PENDING":
      return "CANCEL";
    case "CANCELLED":
      return "ALREADY_CANCELLED";
    case "COMPLETED":
      return "REFUSED_COMPLETED";
  }
}

/**
 * The driver charge a completion posts, in signed tetri (a debit), or null
 * for none. Posted only by the call that **won** the `PENDING -> COMPLETED`
 * transition and only if no entry exists for the refund yet — the ledger's
 * unique `refundId` is the second lock on the same door.
 */
export function driverChargeToPost(input: {
  wonTransition: boolean;
  driverChargeAmount: number | null;
  entryAlreadyPosted: boolean;
}): number | null {
  if (!input.wonTransition || input.entryAlreadyPosted) {
    return null;
  }

  const tetri = toTetri(input.driverChargeAmount ?? 0);

  return tetri > 0 ? -tetri : null;
}

/**
 * The order's `Payment.status` once its completed refunds are known: fully
 * refunded (the completed refunds reach what the client paid) is `REFUNDED`;
 * anything less stays `PAID` — `PaymentStatus` has no partial value.
 */
export function paymentStatusAfterRefunds(input: {
  paidAmount: number;
  refunds: readonly ExistingRefund[];
}): "PAID" | "REFUNDED" {
  const paidTetri = toTetri(input.paidAmount);
  const completedTetri = input.refunds
    .filter((refund) => refund.status === "COMPLETED")
    .reduce((sum, refund) => sum + toTetri(refund.amount), 0);

  return paidTetri > 0 && completedTetri >= paidTetri ? "REFUNDED" : "PAID";
}

/** Sums for the Orders list's Price column: completed and pending, GEL. */
export function refundTotals(refunds: readonly ExistingRefund[]): {
  refunded: number;
  pending: number;
} {
  let refunded = 0;
  let pending = 0;

  for (const refund of refunds) {
    if (refund.status === "COMPLETED") refunded += toTetri(refund.amount);
    if (refund.status === "PENDING") pending += toTetri(refund.amount);
  }

  return { refunded: refunded / 100, pending: pending / 100 };
}

/**
 * The ledger entry's reason, shown to the driver verbatim in the app's
 * wallet activity (`WalletEntry.note`).
 */
export function refundLedgerReason(
  refundReference: string,
  orderReference: string,
): string {
  return `Refund ${refundReference} for ${orderReference}`;
}
