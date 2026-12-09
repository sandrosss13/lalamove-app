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
  /** What the driver's wallet did: `CREDITED`, `SKIPPED` (e.g. not completed
   *  yet — it credits at completion), `HELD` or `NOT_FOUND`. */
  walletCredit: string;
};

/**
 * POST /api/admin/orders/[id]/invoice/mark-paid — `{ reference?: string }`:
 * the client's bank transfer for this **invoice order** has arrived.
 *
 * Confirms the payment through `markInvoicePaid` — the gateway-confirmation
 * seam under the gateway name `"invoice"` — which credits the driver's wallet
 * now if the job is already completed, or lets completion credit it later;
 * exactly once either way. `reference` is the optional bank transfer
 * reference, kept on the payment (`Payment.providerPaymentId`).
 *
 * 404 for no such order, 409 for a regular (non-invoice) order. A repeat is a
 * 200 with `alreadyPaid: true` and changes nothing. The audit row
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
    return outcome.reason === "ORDER_NOT_FOUND"
      ? NextResponse.json(
          { error: t("common.shared.orderNotFound") },
          { status: 404 },
        )
      : NextResponse.json(
          {
            error: t("errors.adminOrderInvoice.notAnInvoiceOrder"),
            code: outcome.reason,
          },
          { status: 409 },
        );
  }

  // After the confirmation rather than in one transaction with it: the
  // confirmation is written by `confirmGatewayPayment`, its one writer, which
  // owns its own writes. A failed audit write is therefore a 500 over a
  // payment that stays marked — logged loudly rather than lost silently.
  if (!outcome.alreadyPaid) {
    await writeAuditLog({
      actorId: authorized.context.actorId,
      action: "order.invoice_mark_paid",
      entityType: "Order",
      entityId: id,
      metadata: {
        reference: parsed.reference,
        walletCredit: outcome.credit.kind,
      },
    });
  }

  const body: AdminMarkInvoicePaidResponse = {
    orderId: id,
    alreadyPaid: outcome.alreadyPaid,
    walletCredit: outcome.credit.kind,
  };

  return NextResponse.json(body, { status: 200 });
}
