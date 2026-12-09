// Writes orders, offers and audit rows through Prisma; server code only.
import "server-only";

import { LoadOfferStatus, OrderStatus } from "@prisma/client";

import { sendOrderEmail } from "@/lib/email/order-emails/send";
import { runAfterResponse } from "@/lib/email/run-after-response";
import { recordOrderCancelledNotifications } from "@/lib/notifications/inbox";
import { ADMIN_CANCELLABLE_STATUSES } from "@/lib/orders/admin-cancel-rules";
import { orderLifecycleTimes } from "@/lib/orders/lifecycle-times";
import { prisma } from "@/lib/prisma";
import { notifyOrderCancelled } from "@/lib/push/order-cancelled-notification";

export type AdminCancelOutcome =
  | { kind: "NOT_FOUND" }
  /** Already `COMPLETED` or `CANCELLED` — or it became so first. */
  | { kind: "NOT_CANCELLABLE"; status: OrderStatus }
  | {
      kind: "CANCELLED";
      previousStatus: OrderStatus;
      /** Whether the client's payment had been taken (`Payment.status: PAID`). */
      wasPaid: boolean;
      /** Live offers of the load that were withdrawn. */
      withdrawnOffers: number;
      /** Accounts told: the assigned driver and the claiming fleet. */
      notifiedUserIds: string[];
    };

/**
 * Zomo staff cancel an order, from any status but `COMPLETED`/`CANCELLED`,
 * with a required reason.
 *
 * In one transaction:
 * - the status write, conditional on the order still being in a cancellable
 *   status (`ADMIN_CANCELLABLE_STATUSES`), with `cancelledAt` from
 *   `orderLifecycleTimes("CANCEL")` — so a cancel racing a driver's
 *   completion has exactly one winner, like the company cancel route;
 * - every live load offer becomes `WITHDRAWN` (an expired one is left for
 *   the sweep to mark `EXPIRED`, which is what it is);
 * - the `order.admin_cancel` audit row with the reason, which the order log
 *   shows.
 *
 * The driver, vehicle and company stay on the order. A `CANCELLED` order is
 * off every active surface by its status — the driver app's active jobs
 * (`ACCEPTED`/`IN_TRANSIT`), the board (`PENDING`), fleet availability — and
 * shows as "Cancelled" in the driver's and the fleet's job history, as a
 * company-cancelled order always has; and a refund of it must still know who
 * drove it. Nothing frees by clearing them that the status does not.
 *
 * After it commits (none of these can undo it, and none throws): the
 * assigned driver and the fleet that claimed it get an inbox entry and a
 * push (`ORDER_CANCELLED`), and the client the existing cancellation email
 * (`cancelledBy: "ZOMO"`; it points a paid client to support for the refund).
 */
export async function cancelOrderByStaff(input: {
  orderId: string;
  reason: string;
  actorId: string;
}): Promise<AdminCancelOutcome> {
  const { orderId, reason, actorId } = input;

  const outcome = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: {
        status: true,
        driverId: true,
        company: { select: { userId: true } },
        payment: { select: { status: true } },
      },
    });

    if (!order) {
      return { kind: "NOT_FOUND" } as const;
    }

    const now = new Date();
    const { count } = await tx.order.updateMany({
      where: { id: orderId, status: { in: [...ADMIN_CANCELLABLE_STATUSES] } },
      data: {
        status: OrderStatus.CANCELLED,
        ...orderLifecycleTimes("CANCEL", now),
      },
    });

    if (count === 0) {
      // Re-read: the status that refused it may be newer than the one above.
      const current = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        select: { status: true },
      });

      return { kind: "NOT_CANCELLABLE", status: current.status } as const;
    }

    const withdrawn = await tx.loadOffer.updateMany({
      where: {
        orderId,
        status: LoadOfferStatus.PENDING,
        expiresAt: { gt: now },
      },
      data: { status: LoadOfferStatus.WITHDRAWN },
    });

    await tx.auditLog.create({
      data: {
        actorId,
        action: "order.admin_cancel",
        entityType: "Order",
        entityId: orderId,
        metadata: {
          reason,
          previousStatus: order.status,
          withdrawnOffers: withdrawn.count,
        },
      },
    });

    const notifiedUserIds = [
      ...new Set(
        [order.driverId, order.company?.userId ?? null].filter(
          (id): id is string => id !== null,
        ),
      ),
    ];

    return {
      kind: "CANCELLED",
      previousStatus: order.status,
      wasPaid: order.payment?.status === "PAID",
      withdrawnOffers: withdrawn.count,
      notifiedUserIds,
    } as const;
  });

  if (outcome.kind === "CANCELLED") {
    await recordOrderCancelledNotifications(orderId, outcome.notifiedUserIds);
    // After the response, kept alive by `after()`; never throws.
    await runAfterResponse(
      () => notifyOrderCancelled(orderId, outcome.notifiedUserIds),
      "[admin-cancel] push not sent:",
    );
    // Queued for after the response; never throws.
    await sendOrderEmail(orderId, "ORDER_CANCELLED", { cancelledBy: "ZOMO" });
  }

  return outcome;
}
