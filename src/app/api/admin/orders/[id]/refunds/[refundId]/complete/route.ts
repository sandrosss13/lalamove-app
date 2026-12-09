import { NextResponse } from "next/server";

import { getRequestTranslations } from "@/i18n/request-locale";
import { authorizeAdminApi } from "@/lib/admin/api-auth";
import { REFUND_ROLES } from "@/lib/orders/refund-rules";
import { completeRefund } from "@/lib/orders/refunds";

/** Body of a successful `POST …/refunds/[refundId]/complete`. */
export type AdminCompleteRefundResponse = {
  refundId: string;
  status: "COMPLETED";
  /** True when it had already been completed; nothing changed. */
  alreadyCompleted: boolean;
  /** The driver charge's wallet entry, when this call posted one. */
  ledgerEntryId: string | null;
  /** The order's payment after this call; null on a repeat. */
  paymentStatus: "PAID" | "REFUNDED" | null;
};

/**
 * POST /api/admin/orders/[id]/refunds/[refundId]/complete — the money is
 * back with the client. **Super admins only.** No body.
 *
 * `completeRefund` marks it `COMPLETED`, posts the driver charge (an
 * `ADJUSTMENT` debit) exactly once, and moves the payment to `REFUNDED` when
 * the completed refunds reach what the client paid. A repeat is a 200 with
 * `alreadyCompleted: true` and changes nothing.
 *
 * 404 for no such order/refund; 409 for a voided refund, or one whose driver
 * has since joined a fleet (no wallet to charge).
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string; refundId: string }> },
): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(REFUND_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  const t = await getRequestTranslations();
  const { id, refundId } = await params;

  const outcome = await completeRefund({
    orderId: id,
    refundId,
    actorId: authorized.context.actorId,
  });

  if (outcome.kind === "NOT_FOUND") {
    return NextResponse.json(
      { error: t("errors.adminOrderRefund.refundNotFound") },
      { status: 404 },
    );
  }

  if (outcome.kind === "REFUSED") {
    return NextResponse.json(
      {
        error:
          outcome.refusal === "CANCELLED"
            ? t("errors.adminOrderRefund.refundCancelled")
            : t("errors.adminOrderRefund.driverHasNoWallet"),
        code: outcome.refusal,
      },
      { status: 409 },
    );
  }

  const body: AdminCompleteRefundResponse =
    outcome.kind === "ALREADY_COMPLETED"
      ? {
          refundId,
          status: "COMPLETED",
          alreadyCompleted: true,
          ledgerEntryId: null,
          paymentStatus: null,
        }
      : {
          refundId,
          status: "COMPLETED",
          alreadyCompleted: false,
          ledgerEntryId: outcome.ledgerEntryId,
          paymentStatus: outcome.paymentStatus,
        };

  return NextResponse.json(body, { status: 200 });
}
