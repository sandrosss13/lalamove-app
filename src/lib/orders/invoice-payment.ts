// Writes to the database through Prisma, so it can never be part of a browser
// bundle. Fails the build loudly if a client component ever imports it.
import "server-only";

import { ClientPaymentType, PaymentStatus } from "@prisma/client";

import { confirmGatewayPayment } from "@/lib/orders/gateway-confirmation";
import {
  INVOICE_GATEWAY_NAME,
  invoiceGatewayReference,
} from "@/lib/orders/invoice-rules";
import { prisma } from "@/lib/prisma";
import type { WalletCreditOutcome } from "@/lib/wallet/ledger";

export type MarkInvoicePaidOutcome =
  | {
      kind: "PAID";
      /** True when the invoice had already been marked paid before this call. */
      alreadyPaid: boolean;
      /** What the driver's wallet did with the job (`creditWalletForOrder`). */
      credit: WalletCreditOutcome;
    }
  | {
      kind: "REFUSED";
      reason:
        | "ORDER_NOT_FOUND"
        /** A regular order: it is paid at checkout, never by invoice. */
        | "NOT_INVOICE"
        /** No `Payment` row — cannot happen for an order booked as INVOICE. */
        | "PAYMENT_NOT_FOUND";
    };

/**
 * Records that the client's bank transfer for an **invoice order** has arrived
 * — the "Mark invoice paid" action on the admin order page, and the invoice
 * order's equivalent of a card gateway's capture.
 *
 * It *is* a gateway confirmation, recorded through `confirmGatewayPayment`
 * under the gateway name `"invoice"` with the order id as the reference
 * (`invoiceGatewayReference`). Reusing that seam rather than writing a second
 * settlement path is the point: `confirmGatewayPayment` is what asks
 * `creditWalletForOrder` to credit the driver, and
 * `POST /api/orders/[id]/complete` asks the same function after completion —
 * so the driver is credited by whichever of "marked paid" and "completed"
 * happens second, exactly once (the ledger's `(orderId, type)` unique index),
 * the same as for a card. Invoice orders carry `paymentMethodType:
 * BANK_TRANSFER`, which the wallet rule treats like a card, not like cash.
 *
 * Then the `Payment` row is brought in line for every reader that looks at
 * `status`: `PAID`, `paidAt` = the confirmation time, and the bank `reference`
 * staff typed (if any) in `providerPaymentId`. Conditional on the row still
 * being `PENDING`, so a repeat press never overwrites the first reference or
 * time; a crash between the two writes is repaired by pressing again.
 *
 * Throws only on a database failure — the confirmation and the credit are
 * both idempotent, so the caller can simply retry.
 */
export async function markInvoicePaid(input: {
  orderId: string;
  reference: string | null;
  paidAt?: Date;
}): Promise<MarkInvoicePaidOutcome> {
  const { orderId } = input;

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { paymentType: true, payment: { select: { id: true } } },
  });

  if (!order) {
    return { kind: "REFUSED", reason: "ORDER_NOT_FOUND" };
  }

  if (order.paymentType !== ClientPaymentType.INVOICE) {
    return { kind: "REFUSED", reason: "NOT_INVOICE" };
  }

  if (!order.payment) {
    return { kind: "REFUSED", reason: "PAYMENT_NOT_FOUND" };
  }

  const confirmed = await confirmGatewayPayment({
    orderId,
    gatewayName: INVOICE_GATEWAY_NAME,
    gatewayReference: invoiceGatewayReference(orderId),
    confirmedAt: input.paidAt ?? new Date(),
  });

  if (confirmed.kind === "REFUSED") {
    // The reference is the order's own id and the method BANK_TRANSFER, so
    // only a missing row could refuse; anything else is a broken invariant.
    if (confirmed.reason === "PAYMENT_NOT_FOUND") {
      return { kind: "REFUSED", reason: "PAYMENT_NOT_FOUND" };
    }

    throw new Error(
      `Invoice confirmation for order ${orderId} refused: ${confirmed.reason}`,
    );
  }

  const payment = await prisma.payment.findUniqueOrThrow({
    where: { orderId },
    select: { gatewayConfirmedAt: true },
  });

  await prisma.payment.updateMany({
    where: { orderId, status: { not: PaymentStatus.PAID } },
    data: {
      status: PaymentStatus.PAID,
      paidAt: payment.gatewayConfirmedAt,
      providerPaymentId: input.reference,
    },
  });

  return {
    kind: "PAID",
    alreadyPaid: confirmed.alreadyConfirmed,
    credit: confirmed.credit,
  };
}
