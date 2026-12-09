// Writes to the database through Prisma, so it can never be part of a browser
// bundle. Fails the build loudly if a client component ever imports it.
import "server-only";

import { OrderStatus, PaymentStatus } from "@prisma/client";

import { markInvoicePaidRefusal } from "@/lib/orders/invoice-rules";
import { prisma } from "@/lib/prisma";

export type MarkInvoicePaidOutcome =
  | {
      kind: "PAID";
      /** True when the invoice had already been marked paid before this call. */
      alreadyPaid: boolean;
    }
  | {
      kind: "REFUSED";
      reason:
        | "ORDER_NOT_FOUND"
        /** A regular order: it is paid at checkout, never by invoice. */
        | "NOT_INVOICE"
        /** A cancelled order: there is nothing to pay. */
        | "ORDER_CANCELLED"
        /** No `Payment` row — cannot happen for an order booked as INVOICE. */
        | "PAYMENT_NOT_FOUND";
    };

/**
 * Records that the company's bank transfer for an **invoice order** has
 * arrived — the "Mark invoice paid" action on the admin order page.
 *
 * **Bookkeeping only.** An invoice is post-payment: the driver is credited
 * when the job is completed (`walletCreditDecisionFor`, rule 2), whether or
 * not the company has paid yet, so this has no wallet effect and is not a
 * gateway confirmation (`Payment.gatewayConfirmedAt`, `gatewayName` and
 * `gatewayReference` are left untouched).
 *
 * It sets the `Payment` row to `PAID`, `paidAt` = now (or `paidAt`), and the
 * bank `reference` staff typed (if any) in `providerPaymentId`. The write is
 * conditional on the row not being `PAID` yet and the order not being
 * `CANCELLED`, so a repeat press is `alreadyPaid` and never overwrites the
 * first reference or time, and a cancellation racing the press wins.
 *
 * Throws only on a database failure.
 */
export async function markInvoicePaid(input: {
  orderId: string;
  reference: string | null;
  paidAt?: Date;
}): Promise<MarkInvoicePaidOutcome> {
  const { orderId } = input;

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      paymentType: true,
      status: true,
      payment: { select: { id: true } },
    },
  });

  if (!order) {
    return { kind: "REFUSED", reason: "ORDER_NOT_FOUND" };
  }

  const refusal = markInvoicePaidRefusal(order);
  if (refusal !== null) {
    return { kind: "REFUSED", reason: refusal };
  }

  if (!order.payment) {
    return { kind: "REFUSED", reason: "PAYMENT_NOT_FOUND" };
  }

  const { count } = await prisma.payment.updateMany({
    where: {
      orderId,
      status: { not: PaymentStatus.PAID },
      order: { status: { not: OrderStatus.CANCELLED } },
    },
    data: {
      status: PaymentStatus.PAID,
      paidAt: input.paidAt ?? new Date(),
      providerPaymentId: input.reference,
    },
  });

  if (count > 0) {
    return { kind: "PAID", alreadyPaid: false };
  }

  // Nothing written: either it was already paid (a repeat press), or the
  // order was cancelled between the read above and the write.
  const now = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { status: true, payment: { select: { status: true } } },
  });

  if (now.payment?.status === PaymentStatus.PAID) {
    return { kind: "PAID", alreadyPaid: true };
  }

  return now.status === OrderStatus.CANCELLED
    ? { kind: "REFUSED", reason: "ORDER_CANCELLED" }
    : { kind: "REFUSED", reason: "PAYMENT_NOT_FOUND" };
}
