import { NextResponse } from "next/server";

import { getRequestTranslations } from "@/i18n/request-locale";
import { authorizeAdminApi } from "@/lib/admin/api-auth";
import { REFUND_ROLES } from "@/lib/orders/refund-rules";
import { cancelRefund } from "@/lib/orders/refunds";

/** Body of a successful `POST …/refunds/[refundId]/cancel`. */
export type AdminCancelRefundResponse = {
  refundId: string;
  status: "CANCELLED";
  /** True when it had already been voided; nothing changed. */
  alreadyCancelled: boolean;
};

/**
 * POST /api/admin/orders/[id]/refunds/[refundId]/cancel — void a `PENDING`
 * refund recorded by mistake. **Super admins only.** No body. It then counts
 * towards no cap. A repeat is a 200 with `alreadyCancelled: true`.
 *
 * 404 for no such order/refund; 409 for a completed refund (money moved).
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

  const outcome = await cancelRefund({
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
        error: t("errors.adminOrderRefund.refundCompleted"),
        code: "COMPLETED",
      },
      { status: 409 },
    );
  }

  const body: AdminCancelRefundResponse = {
    refundId,
    status: "CANCELLED",
    alreadyCancelled: outcome.kind === "ALREADY_CANCELLED",
  };

  return NextResponse.json(body, { status: 200 });
}
