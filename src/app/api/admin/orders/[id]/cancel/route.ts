import { NextResponse } from "next/server";

import { getRequestTranslations } from "@/i18n/request-locale";
import { authorizeAdminApi } from "@/lib/admin/api-auth";
import { cancelOrderByStaff } from "@/lib/orders/admin-cancel";
import {
  ADMIN_CANCEL_ORDER_ROLES,
  MAX_ADMIN_CANCEL_REASON_LENGTH,
  parseAdminCancelBody,
} from "@/lib/orders/admin-cancel-rules";

/** Body of a successful `POST /api/admin/orders/[id]/cancel`. */
export type AdminCancelOrderResponse = {
  orderId: string;
  status: "CANCELLED";
  /** The client's payment had been taken: the page offers "Create refund". */
  wasPaid: boolean;
};

/**
 * POST /api/admin/orders/[id]/cancel — `{ reason: string }`: Zomo staff
 * cancel an order. **Super admins only.**
 *
 * Any status but `COMPLETED` and `CANCELLED`; the reason is required and kept
 * in the `order.admin_cancel` audit row, which the order log shows.
 * `cancelOrderByStaff` does the rest — the race-safe status write with
 * `cancelledAt`, withdrawing live offers, telling the driver and the fleet,
 * and the client's cancellation email.
 *
 * 400 for a missing/too-long reason; 404 for no such order; 409 for an order
 * already completed or cancelled (including one that became so first).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(ADMIN_CANCEL_ORDER_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  const t = await getRequestTranslations();
  const { id } = await params;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: t("common.shared.requestBodyMustBeValidJson") },
      { status: 400 },
    );
  }

  const parsed = parseAdminCancelBody(rawBody);
  if ("error" in parsed) {
    return NextResponse.json(
      {
        error:
          parsed.error === "INVALID_BODY"
            ? t("common.shared.requestBodyMustBeAJson")
            : parsed.error === "REASON_TOO_LONG"
              ? t("errors.adminOrderCancel.reasonTooLong", {
                  max: MAX_ADMIN_CANCEL_REASON_LENGTH,
                })
              : t("errors.adminOrderCancel.reasonRequired"),
        code: parsed.error,
      },
      { status: 400 },
    );
  }

  const outcome = await cancelOrderByStaff({
    orderId: id,
    reason: parsed.reason,
    actorId: authorized.context.actorId,
  });

  if (outcome.kind === "NOT_FOUND") {
    return NextResponse.json(
      { error: t("common.shared.orderNotFound") },
      { status: 404 },
    );
  }

  if (outcome.kind === "NOT_CANCELLABLE") {
    return NextResponse.json(
      {
        error: t("errors.adminOrderCancel.notCancellable"),
        code: "NOT_CANCELLABLE",
        status: outcome.status,
      },
      { status: 409 },
    );
  }

  const body: AdminCancelOrderResponse = {
    orderId: id,
    status: "CANCELLED",
    wasPaid: outcome.wasPaid,
  };

  return NextResponse.json(body, { status: 200 });
}
