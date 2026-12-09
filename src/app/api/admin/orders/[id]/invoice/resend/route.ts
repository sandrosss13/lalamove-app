import { NextResponse } from "next/server";

import { getRequestTranslations } from "@/i18n/request-locale";
import { authorizeAdminApi } from "@/lib/admin/api-auth";
import { writeAuditLog } from "@/lib/admin/audit";
import { deliverInvoiceEmailNow } from "@/lib/email/order-emails/send";
import {
  INVOICE_RESEND_ROLES,
  invoiceResendRefusal,
} from "@/lib/orders/invoice-rules";
import { prisma } from "@/lib/prisma";

/** Body of a successful `POST /api/admin/orders/[id]/invoice/resend`. */
export type AdminResendInvoiceResponse = {
  orderId: string;
  /** ISO time the provider accepted the message (`Order.invoiceSentAt`). */
  invoiceSentAt: string | null;
};

/**
 * POST /api/admin/orders/[id]/invoice/resend — email an **invoice order's**
 * invoice to its client again: the same confirmation with the order-details
 * PDF attached that booking sent (`deliverInvoiceEmailNow`), to the client's
 * address on file.
 *
 * Sent while the request waits, unlike every other order email, so staff
 * learn whether it went: 200 once the provider accepted it (and
 * `invoiceSentAt` is stamped), 502 with the reason when it did not — no
 * usable address on the account, email not configured, or the provider
 * refusing. 404 for no such order, 409 for a regular order or one that is
 * unpaid-and-unbooked or cancelled (`invoiceResendRefusal`).
 *
 * Every attempt is audited (`order.invoice_resend`, with the outcome).
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(INVOICE_RESEND_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  const t = await getRequestTranslations();
  const { id } = await params;

  const order = await prisma.order.findUnique({
    where: { id },
    select: { paymentType: true, status: true },
  });

  if (!order) {
    return NextResponse.json(
      { error: t("common.shared.orderNotFound") },
      { status: 404 },
    );
  }

  const refusal = invoiceResendRefusal(order);
  if (refusal) {
    return NextResponse.json(
      {
        error:
          refusal === "NOT_INVOICE"
            ? t("errors.adminOrderInvoice.notAnInvoiceOrder")
            : t("errors.adminOrderInvoice.cannotResendInThisStatus"),
        code: refusal,
      },
      { status: 409 },
    );
  }

  let reason: string | null = null;
  try {
    const result = await deliverInvoiceEmailNow(id, Date.now().toString(36));
    reason = result.sent ? null : result.reason;
  } catch (error) {
    console.error(
      `[order-email] invoice resend for order ${id} failed:`,
      error,
    );
    reason = "PROVIDER_ERROR";
  }

  await writeAuditLog({
    actorId: authorized.context.actorId,
    action: "order.invoice_resend",
    entityType: "Order",
    entityId: id,
    metadata: { sent: reason === null, reason },
  });

  if (reason !== null) {
    return NextResponse.json(
      {
        error: t("errors.adminOrderInvoice.invoiceNotSent", { reason }),
        code: reason,
      },
      { status: 502 },
    );
  }

  const sent = await prisma.order.findUniqueOrThrow({
    where: { id },
    select: { invoiceSentAt: true },
  });

  const body: AdminResendInvoiceResponse = {
    orderId: id,
    invoiceSentAt: sent.invoiceSentAt?.toISOString() ?? null,
  };

  return NextResponse.json(body, { status: 200 });
}
