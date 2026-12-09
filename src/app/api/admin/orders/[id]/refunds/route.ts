import { NextResponse } from "next/server";

import { getRequestTranslations } from "@/i18n/request-locale";
import { authorizeAdminApi } from "@/lib/admin/api-auth";
import {
  MAX_REFUND_REASON_LENGTH,
  MAX_REFUND_TITLE_LENGTH,
  REFUND_ROLES,
  parseCreateRefundBody,
  type CreateRefundBodyError,
  type RefundCreateRefusal,
} from "@/lib/orders/refund-rules";
import { createRefund } from "@/lib/orders/refunds";

/** Body of a successful `POST /api/admin/orders/[id]/refunds`. */
export type AdminCreateRefundResponse = {
  refundId: string;
  /** `RF-10001`. */
  reference: string;
  status: "PENDING";
};

function gelText(tetri: number): string {
  return `${(tetri / 100).toFixed(2)} GEL`;
}

/**
 * POST /api/admin/orders/[id]/refunds — `{ title, reason, amount,
 * driverChargeAmount? }` (GEL): record a refund of this order as `PENDING`.
 * **Super admins only.** No money moves and no wallet entry is written until
 * the refund is completed (`…/refunds/[refundId]/complete`).
 *
 * The rules are `src/lib/orders/refund-rules.ts`: only a `PAID` payment; the
 * order's non-voided refunds never above what the client paid; a driver
 * charge only on a job paid into an independent driver's wallet, never above
 * the refund nor, with the order's other charges, above what the driver
 * earned on it.
 *
 * 400 for an invalid body; 404 for no such order; 409 for a refusal by those
 * rules, with `code` naming it.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(REFUND_ROLES);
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

  const parsed = parseCreateRefundBody(rawBody);
  if ("error" in parsed) {
    const messages: Record<CreateRefundBodyError, string> = {
      INVALID_BODY: t("common.shared.requestBodyMustBeAJson"),
      TITLE_REQUIRED: t("errors.adminOrderRefund.titleRequired"),
      TITLE_TOO_LONG: t("errors.adminOrderRefund.titleTooLong", {
        max: MAX_REFUND_TITLE_LENGTH,
      }),
      REASON_REQUIRED: t("errors.adminOrderRefund.reasonRequired"),
      REASON_TOO_LONG: t("errors.adminOrderRefund.reasonTooLong", {
        max: MAX_REFUND_REASON_LENGTH,
      }),
      INVALID_AMOUNT: t("errors.adminOrderRefund.invalidAmount"),
      INVALID_DRIVER_CHARGE: t("errors.adminOrderRefund.invalidDriverCharge"),
    };

    return NextResponse.json(
      { error: messages[parsed.error], code: parsed.error },
      { status: 400 },
    );
  }

  const outcome = await createRefund({
    ...parsed,
    orderId: id,
    actorId: authorized.context.actorId,
  });

  if (outcome.kind === "NOT_FOUND") {
    return NextResponse.json(
      { error: t("common.shared.orderNotFound") },
      { status: 404 },
    );
  }

  if (outcome.kind === "REFUSED") {
    const { caps } = outcome;
    const messages: Record<RefundCreateRefusal, string> = {
      NOT_PAID: t("errors.adminOrderRefund.notPaid"),
      EXCEEDS_PAID: t("errors.adminOrderRefund.exceedsPaid", {
        remaining: gelText(caps.remainingTetri),
      }),
      DRIVER_CHARGE_NOT_ALLOWED: t(
        "errors.adminOrderRefund.driverChargeNotAllowed",
      ),
      DRIVER_CHARGE_EXCEEDS_AMOUNT: t(
        "errors.adminOrderRefund.driverChargeExceedsAmount",
      ),
      DRIVER_CHARGE_EXCEEDS_EARNINGS: t(
        "errors.adminOrderRefund.driverChargeExceedsEarnings",
        { remaining: gelText(caps.remainingDriverChargeTetri) },
      ),
    };

    return NextResponse.json(
      {
        error: messages[outcome.refusal],
        code: outcome.refusal,
        remainingTetri: caps.remainingTetri,
        remainingDriverChargeTetri: caps.remainingDriverChargeTetri,
      },
      { status: 409 },
    );
  }

  const body: AdminCreateRefundResponse = {
    refundId: outcome.refundId,
    reference: outcome.reference,
    status: "PENDING",
  };

  return NextResponse.json(body, { status: 201 });
}
