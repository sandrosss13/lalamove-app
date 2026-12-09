import { NextResponse } from "next/server";

import { getRequestTranslations } from "@/i18n/request-locale";
import { authorizeAdminApi } from "@/lib/admin/api-auth";
import { writeAuditLog } from "@/lib/admin/audit";
import { markInvoicePaid } from "@/lib/orders/invoice-payment";
import {
  MARK_INVOICE_PAID_ROLES,
  MAX_INVOICE_REFERENCE_LENGTH,
  parseMarkInvoicePaidBody,
} from "@/lib/orders/invoice-rules";

/** Body of `POST /api/admin/orders/[id]/invoice/mark-paid`. */
export type AdminMarkInvoicePaidResponse = {
  orderId: string;
  /** True when it had already been marked paid; nothing changed. */
  alreadyPaid: boolean;
};

/**
 * POST /api/admin/orders/[id]/invoice/mark-paid — `{ reference?: string }`:
 * the company's bank transfer for this **invoice order** has arrived.
 *
 * Records it through `markInvoicePaid`: the payment becomes `PAID` with
 * `paidAt` and the optional bank transfer `reference`
 * (`Payment.providerPaymentId`). **No wallet effect** — an invoice is
 * post-payment and the driver is credited at completion, never waiting for
 * this.
 *
 * 404 for no such order; 409 `NOT_INVOICE` for a regular order and 409
 * `ORDER_CANCELLED` for a cancelled one. A repeat is a 200 with
 * `alreadyPaid: true` and changes nothing. The audit row
 * (`order.invoice_mark_paid`) is written only for the call that marked it.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(MARK_INVOICE_PAID_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  const t = await getRequestTranslations();
  const { id } = await params;

  // An empty body is a valid "paid, no reference".
  const text = await request.text();
  let rawBody: unknown = null;
  if (text.trim() !== "") {
    try {
      rawBody = JSON.parse(text);
    } catch {
      return NextResponse.json(
        { error: t("common.shared.requestBodyMustBeValidJson") },
        { status: 400 },
      );
    }
  }

  const parsed = parseMarkInvoicePaidBody(rawBody);
  if ("error" in parsed) {
    return NextResponse.json(
      {
        error:
          parsed.error === "REFERENCE_TOO_LONG"
            ? t("errors.adminOrderInvoice.referenceTooLong", {
                max: MAX_INVOICE_REFERENCE_LENGTH,
              })
            : t("common.shared.requestBodyMustBeAJson"),
      },
      { status: 400 },
    );
  }

  const outcome = await markInvoicePaid({
    orderId: id,
    reference: parsed.reference,
  });

  if (outcome.kind === "REFUSED") {
    if (outcome.reason === "ORDER_NOT_FOUND") {
      return NextResponse.json(
        { error: t("common.shared.orderNotFound") },
        { status: 404 },
      );
    }

    return NextResponse.json(
      {
        error:
          outcome.reason === "ORDER_CANCELLED"
            ? t("errors.adminOrderInvoice.orderCancelled")
            : t("errors.adminOrderInvoice.notAnInvoiceOrder"),
        code: outcome.reason,
      },
      { status: 409 },
    );
  }

  // After the payment write rather than in one transaction with it. A failed
  // audit write is therefore a 500 over a payment that stays marked — logged
  // loudly rather than lost silently.
  if (!outcome.alreadyPaid) {
    await writeAuditLog({
      actorId: authorized.context.actorId,
      action: "order.invoice_mark_paid",
      entityType: "Order",
      entityId: id,
      metadata: { reference: parsed.reference },
    });
  }

  const body: AdminMarkInvoicePaidResponse = {
    orderId: id,
    alreadyPaid: outcome.alreadyPaid,
  };

  return NextResponse.json(body, { status: 200 });
}
