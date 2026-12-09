// Writes refunds, wallet entries, payments and audit rows through Prisma;
// server code only.
import "server-only";

import type { Prisma } from "@prisma/client";

import { adminOrderMoney } from "@/lib/admin/order-view";
import {
  canChargeDriverForOrder,
  driverChargeToPost,
  paymentStatusAfterRefunds,
  refundCaps,
  refundCancelDecision,
  refundCompleteDecision,
  refundCreateRefusal,
  refundLedgerReason,
  type CreateRefundInput,
  type RefundCaps,
  type RefundCreateRefusal,
} from "@/lib/orders/refund-rules";
import { prisma } from "@/lib/prisma";
import { lockWallet } from "@/lib/wallet/ledger";

/**
 * Refunds recorded by staff on the admin order page. Every rule is asked of
 * `./refund-rules` (pure); this module only reads and writes.
 *
 * Every operation runs in one transaction under the **order's row lock**
 * (`SELECT … FOR UPDATE`), so two staff members acting on the same order's
 * refunds run in turn: the caps are read and the write made with nobody else
 * doing the same. Each writes its audit row (`refund.create` /
 * `refund.complete` / `refund.cancel`, against the `Order`, so the order log
 * shows it) inside that transaction.
 */

type Tx = Prisma.TransactionClient;

/** Every `Order` column the caps and the driver-charge rule read. */
const ORDER_FOR_REFUND_SELECT = {
  reference: true,
  status: true,
  paymentMethodType: true,
  paymentType: true,
  companyId: true,
  driverClaimedAs: true,
  price: true,
  serviceLevelAdjustment: true,
  vatRate: true,
  vatAmount: true,
  overtimeFee: true,
  helperOvertimeFee: true,
  transportFare: true,
  helperFee: true,
  assemblyFee: true,
  commissionRate: true,
  driverPayout: true,
  overtimeDriverPayout: true,
  helperPayout: true,
  assemblyPayout: true,
  payment: { select: { id: true, status: true } },
  driver: {
    select: { driverProfile: { select: { id: true, companyId: true } } },
  },
  refunds: {
    select: { status: true, amount: true, driverChargeAmount: true },
  },
} as const satisfies Prisma.OrderSelect;

async function lockOrder(tx: Tx, orderId: string): Promise<boolean> {
  const locked = await tx.$queryRaw<
    { id: string }[]
  >`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;

  return locked.length > 0;
}

/* ------------------------------------------------------------------------- */
/* Create                                                                    */
/* ------------------------------------------------------------------------- */

export type CreateRefundOutcome =
  | { kind: "NOT_FOUND" }
  | { kind: "REFUSED"; refusal: RefundCreateRefusal; caps: RefundCaps }
  | { kind: "CREATED"; refundId: string; reference: string };

/** Records a `PENDING` refund. No money moves and no ledger entry is written. */
export async function createRefund(
  input: CreateRefundInput & { orderId: string; actorId: string },
): Promise<CreateRefundOutcome> {
  const { orderId, actorId } = input;

  return prisma.$transaction(async (tx) => {
    if (!(await lockOrder(tx, orderId))) {
      return { kind: "NOT_FOUND" } as const;
    }

    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: ORDER_FOR_REFUND_SELECT,
    });

    const money = adminOrderMoney(order);
    const caps = refundCaps({
      paidAmount: money.paidAmount,
      totalDriverCost: money.totalDriverCost,
      refunds: order.refunds,
    });
    const driverProfile = order.driver?.driverProfile ?? null;
    const refusal = refundCreateRefusal({
      paymentStatus: order.payment?.status ?? null,
      caps,
      amountTetri: input.amountTetri,
      driverChargeTetri: input.driverChargeTetri,
      driverChargeAllowed:
        driverProfile !== null &&
        canChargeDriverForOrder({ ...order, driver: driverProfile }),
    });

    if (refusal !== null) {
      return { kind: "REFUSED", refusal, caps } as const;
    }

    const charged = input.driverChargeTetri !== null ? driverProfile : null;
    const refund = await tx.refund.create({
      data: {
        orderId,
        title: input.title,
        reason: input.reason,
        amount: input.amountTetri / 100,
        driverChargeAmount: charged ? input.driverChargeTetri! / 100 : null,
        driverProfileId: charged?.id ?? null,
        createdById: actorId,
      },
      select: { id: true, reference: true },
    });

    await tx.auditLog.create({
      data: {
        actorId,
        action: "refund.create",
        entityType: "Order",
        entityId: orderId,
        metadata: {
          refund: refund.reference,
          title: input.title,
          reason: input.reason,
          amount: (input.amountTetri / 100).toFixed(2),
          driverCharge: charged
            ? (input.driverChargeTetri! / 100).toFixed(2)
            : null,
        },
      },
    });

    return {
      kind: "CREATED",
      refundId: refund.id,
      reference: refund.reference,
    } as const;
  });
}

/* ------------------------------------------------------------------------- */
/* Complete                                                                  */
/* ------------------------------------------------------------------------- */

export type CompleteRefundOutcome =
  | { kind: "NOT_FOUND" }
  | { kind: "REFUSED"; refusal: "CANCELLED" | "DRIVER_HAS_NO_WALLET" }
  | { kind: "ALREADY_COMPLETED" }
  | {
      kind: "COMPLETED";
      /** The driver charge's ledger entry, when one was posted. */
      ledgerEntryId: string | null;
      paymentStatus: "PAID" | "REFUNDED";
    };

/**
 * Marks a `PENDING` refund `COMPLETED` — the money is back with the client —
 * and, if it charges the driver, posts the debit, then moves the payment to
 * `REFUNDED` once the completed refunds reach what the client paid.
 *
 * **Exactly once.** The transition is a conditional update keyed on
 * `PENDING`, under the order's row lock; only the call that wins it posts
 * the charge, and the ledger's unique `refundId` would refuse a second entry
 * even if it did not. A repeat call answers `ALREADY_COMPLETED` and changes
 * nothing.
 *
 * The debit is an `ADJUSTMENT` (the type the driver app already shows, with
 * `reason` as its note: "Refund RF-… for GE-…"), under the wallet lock. It is
 * posted **in full even if it takes the balance below zero**: the money has
 * already gone back to the client, so the driver owes it; a negative balance
 * simply blocks withdrawals (`availableTetri` < minimum) until later jobs
 * cover it. If the driver has joined a fleet since the refund was recorded
 * they no longer have a wallet: completion is refused, and staff void the
 * refund and record it again without the charge.
 */
export async function completeRefund(input: {
  orderId: string;
  refundId: string;
  actorId: string;
}): Promise<CompleteRefundOutcome> {
  const { orderId, refundId, actorId } = input;

  return prisma.$transaction(async (tx) => {
    if (!(await lockOrder(tx, orderId))) {
      return { kind: "NOT_FOUND" } as const;
    }

    const refund = await tx.refund.findFirst({
      where: { id: refundId, orderId },
      select: {
        reference: true,
        status: true,
        amount: true,
        driverChargeAmount: true,
        driverProfileId: true,
        driverProfile: { select: { companyId: true } },
        ledgerEntry: { select: { id: true } },
      },
    });

    if (!refund) {
      return { kind: "NOT_FOUND" } as const;
    }

    const decision = refundCompleteDecision(refund.status);

    if (decision === "ALREADY_COMPLETED") {
      return { kind: "ALREADY_COMPLETED" } as const;
    }

    if (decision === "REFUSED_CANCELLED") {
      return { kind: "REFUSED", refusal: "CANCELLED" } as const;
    }

    if ((refund.driverProfile?.companyId ?? null) !== null) {
      return { kind: "REFUSED", refusal: "DRIVER_HAS_NO_WALLET" } as const;
    }

    const now = new Date();
    const { count } = await tx.refund.updateMany({
      where: { id: refundId, status: "PENDING" },
      data: { status: "COMPLETED", completedAt: now, completedById: actorId },
    });

    if (count === 0) {
      // Unreachable under the order lock; answered as the repeat it would be.
      return { kind: "ALREADY_COMPLETED" } as const;
    }

    // Read after the transition, so this refund counts as completed below.
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: ORDER_FOR_REFUND_SELECT,
    });

    const chargeTetri = driverChargeToPost({
      wonTransition: true,
      driverChargeAmount: refund.driverChargeAmount,
      entryAlreadyPosted: refund.ledgerEntry !== null,
    });

    let ledgerEntryId: string | null = null;

    if (chargeTetri !== null && refund.driverProfileId !== null) {
      await lockWallet(tx, refund.driverProfileId);

      const entry = await tx.walletLedgerEntry.create({
        data: {
          driverProfileId: refund.driverProfileId,
          type: "ADJUSTMENT",
          amountTetri: chargeTetri,
          reason: refundLedgerReason(refund.reference, order.reference),
          refundId,
          createdById: actorId,
        },
        select: { id: true },
      });
      ledgerEntryId = entry.id;
    }

    const money = adminOrderMoney(order);
    const paymentStatus = paymentStatusAfterRefunds({
      paidAmount: money.paidAmount,
      refunds: order.refunds,
    });

    if (paymentStatus === "REFUNDED" && order.payment?.status === "PAID") {
      await tx.payment.update({
        where: { id: order.payment.id },
        data: { status: "REFUNDED" },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId,
        action: "refund.complete",
        entityType: "Order",
        entityId: orderId,
        metadata: {
          refund: refund.reference,
          amount: refund.amount.toFixed(2),
          driverCharge:
            chargeTetri !== null ? (-chargeTetri / 100).toFixed(2) : null,
          ledgerEntryId,
          paymentStatus,
        },
      },
    });

    return { kind: "COMPLETED", ledgerEntryId, paymentStatus } as const;
  });
}

/* ------------------------------------------------------------------------- */
/* Void                                                                      */
/* ------------------------------------------------------------------------- */

export type CancelRefundOutcome =
  | { kind: "NOT_FOUND" }
  | { kind: "REFUSED"; refusal: "COMPLETED" }
  | { kind: "ALREADY_CANCELLED" }
  | { kind: "CANCELLED" };

/**
 * Voids a `PENDING` refund recorded by mistake. It then counts towards no
 * cap. A completed refund cannot be voided — that money has moved.
 */
export async function cancelRefund(input: {
  orderId: string;
  refundId: string;
  actorId: string;
}): Promise<CancelRefundOutcome> {
  const { orderId, refundId, actorId } = input;

  return prisma.$transaction(async (tx) => {
    if (!(await lockOrder(tx, orderId))) {
      return { kind: "NOT_FOUND" } as const;
    }

    const refund = await tx.refund.findFirst({
      where: { id: refundId, orderId },
      select: { reference: true, status: true },
    });

    if (!refund) {
      return { kind: "NOT_FOUND" } as const;
    }

    const decision = refundCancelDecision(refund.status);

    if (decision === "ALREADY_CANCELLED") {
      return { kind: "ALREADY_CANCELLED" } as const;
    }

    if (decision === "REFUSED_COMPLETED") {
      return { kind: "REFUSED", refusal: "COMPLETED" } as const;
    }

    const { count } = await tx.refund.updateMany({
      where: { id: refundId, status: "PENDING" },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelledById: actorId,
      },
    });

    if (count === 0) {
      return { kind: "ALREADY_CANCELLED" } as const;
    }

    await tx.auditLog.create({
      data: {
        actorId,
        action: "refund.cancel",
        entityType: "Order",
        entityId: orderId,
        metadata: { refund: refund.reference },
      },
    });

    return { kind: "CANCELLED" } as const;
  });
}
