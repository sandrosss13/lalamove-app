/**
 * The server half of the client order emails: load the order, decide whether
 * and to whom (`./build`), translate, render (`./render`), send. Called from
 * the routes where an order's state has just changed — and committed:
 *
 * | kind            | fired from                                                       |
 * | --------------- | ---------------------------------------------------------------- |
 * | ORDER_CONFIRMED | `POST /api/orders/[id]/pay`, when `settleOrderPayment` made the move |
 * |                 | (an invoice order: `POST /api/orders`, which settles it at once)  |
 * | DRIVER_ASSIGNED | `claimOrderForDriver` (driver accept, hub offer accept) and      |
 * |                 | `POST /api/logistics-company/orders/[id]/dispatch`               |
 * | ORDER_DELIVERED | `POST /api/orders/[id]/complete`                                 |
 * | ORDER_CANCELLED | `POST /api/orders/[id]/cancel` (CLIENT) and                      |
 * |                 | `POST /api/logistics-company/orders/[id]/cancel` (CARRIER)       |
 *
 * **Never throws into the caller and never holds its response**: the work runs
 * after the response (`runAfterResponse`), and every failure — a missing
 * order, no address, Resend refusing — is a log line naming the order id,
 * never the address. Resend's idempotency key (`order-email/{kind}/{orderId}`)
 * drops a repeat of the same kind for the same order for 24 hours.
 *
 * Everything heavy (Prisma, the catalogs, the renderer) is imported on call,
 * so a module importing this one (`driver-claim.ts`) loads no more than it did.
 *
 * **Invoice orders** (`Order.paymentType` INVOICE): their ORDER_CONFIRMED —
 * fired from `POST /api/orders`, which settles them at booking — *is* the
 * invoice. The order-details PDF (`INV-…`) is rendered and attached, the
 * subject names its number, and once Resend accepts the message
 * `Order.invoiceSentAt` is stamped. Staff's "Resend invoice" sends the same
 * message again through `deliverInvoiceEmailNow`, which waits for the answer
 * so the admin page can say whether it went.
 */

import type { AppLocale } from "@/i18n/routing";
import type { OrderEmailKind } from "@/lib/email/order-emails/types";
import { runAfterResponse } from "@/lib/email/run-after-response";

export type SendOrderEmailOptions = {
  /** ORDER_CANCELLED only: who cancelled. Defaults to CARRIER. */
  cancelledBy?: "CLIENT" | "CARRIER" | "ZOMO";
  /**
   * ORDER_CONFIRMED for a guest only: the raw guest token from the pay
   * request (`readGuestOrderToken`) — the only moment it exists — which
   * becomes the email's `/track/{token}` link. Ignored for every other case.
   */
  guestToken?: string | null;
  /**
   * The requester's locale, used only when the order has none stored (an
   * unpaid order the client cancels). Read it before calling — this module
   * does no request-scoped reads after the response.
   */
  requestLocale?: AppLocale | null;
};

/** Read by `./send`'s single query — every column `OrderEmailSource` names. */
const ORDER_EMAIL_SELECT = {
  id: true,
  reference: true,
  locale: true,
  clientId: true,
  client: {
    select: {
      email: true,
      deactivatedAt: true,
      clientProfile: { select: { firstName: true, accountType: true } },
    },
  },
  guestEmail: true,
  guestFirstName: true,
  pickupWindowStart: true,
  pickupWindowEnd: true,
  scheduledAt: true,
  pickupAddress: true,
  pickupFloor: true,
  pickupPassengerElevator: true,
  pickupCargoElevator: true,
  dropoffAddress: true,
  dropoffFloor: true,
  dropoffPassengerElevator: true,
  dropoffCargoElevator: true,
  helperCount: true,
  items: {
    select: { label: true, quantity: true, assemblyService: true },
    orderBy: { id: "asc" },
  },
  paymentMethodType: true,
  paymentType: true,
  payment: { select: { status: true } },
  price: true,
  serviceLevelAdjustment: true,
  vatRate: true,
  vatAmount: true,
  overtimeFee: true,
  helperOvertimeFee: true,
  assemblyFee: true,
  completedAt: true,
  receivedBy: true,
  vehicle: { select: { make: true, model: true, plateNumber: true } },
  driver: {
    select: {
      name: true,
      driverProfile: {
        select: { firstName: true, lastName: true, idNumber: true },
      },
    },
  },
  vehicleTypeSpec: { select: { code: true, label: true } },
  company: { select: { companyName: true } },
  driverClaimCompanyId: true,
} as const;

const LOG = "[order-email]";

/**
 * Queue one client email about `orderId`. Resolves once it is queued (or, with
 * no request scope, once it is done); never rejects.
 */
export async function sendOrderEmail(
  orderId: string,
  kind: OrderEmailKind,
  options: SendOrderEmailOptions = {},
): Promise<void> {
  try {
    await runAfterResponse(async () => {
      await deliverOrderEmail(orderId, kind, options);
    }, `${LOG} ${kind} for order ${orderId} not delivered:`);
  } catch (error) {
    // `runAfterResponse` already catches `work`; this guards the scheduling.
    console.error(`${LOG} ${kind} for order ${orderId} not queued:`, error);
  }
}

/** What one delivery attempt did — read by staff's "Resend invoice". */
export type OrderEmailDeliveryResult =
  | { sent: true }
  | {
      sent: false;
      /**
       * `OrderEmailSkipReason`, `MISSING_DATA`, or `DEV_CONSOLE` (development
       * with no provider: logged, not sent).
       */
      reason: string;
    };

/**
 * Staff's "Resend invoice": the invoice order's confirmation, PDF attached,
 * sent **now** and awaited, so the caller learns whether it went. Throws when
 * the provider refuses the message (the caller reports it); a skip — no
 * address, no provider — is a `{ sent: false }`. `nonce` makes the Resend
 * idempotency key unique to this press (`invoiceResendIdempotencyKey`).
 */
export async function deliverInvoiceEmailNow(
  orderId: string,
  nonce: string,
): Promise<OrderEmailDeliveryResult> {
  return deliverOrderEmail(orderId, "ORDER_CONFIRMED", {}, { nonce });
}

async function deliverOrderEmail(
  orderId: string,
  kind: OrderEmailKind,
  options: SendOrderEmailOptions,
  invoiceResend?: { nonce: string },
): Promise<OrderEmailDeliveryResult> {
  const [
    { prisma },
    build,
    { getEmailDelivery, getEmailReplyTo, getEmailSender },
    { canDeliverEmail },
  ] = await Promise.all([
    import("@/lib/prisma"),
    import("@/lib/email/order-emails/build"),
    import("@/lib/email/sender"),
    import("@/lib/email/delivery"),
  ]);

  const skip = (reason: string): OrderEmailDeliveryResult => {
    console.warn(`${LOG} no ${kind} email for order ${orderId}: ${reason}`);
    return { sent: false, reason };
  };

  if (!canDeliverEmail(getEmailDelivery())) {
    return skip("EMAIL_UNCONFIGURED");
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: ORDER_EMAIL_SELECT,
  });

  if (!order) {
    return skip("ORDER_NOT_FOUND");
  }

  // The invoice rides on an invoice order's confirmation — and only there.
  const isInvoice =
    kind === "ORDER_CONFIRMED" && order.paymentType === "INVOICE";

  if (invoiceResend && !isInvoice) {
    return skip("NOT_INVOICE");
  }

  const recipient = build.orderEmailRecipient(order);

  if (!recipient.ok) {
    return skip(recipient.reason);
  }

  const locale = build.orderEmailLocale(order.locale, options.requestLocale);

  // Only DRIVER_ASSIGNED names a company. A company claim sets `companyId`; a
  // roster driver's own claim leaves it null and records the company in
  // `driverClaimCompanyId` instead.
  let companyName = order.company?.companyName ?? null;
  if (
    kind === "DRIVER_ASSIGNED" &&
    companyName === null &&
    order.driverClaimCompanyId
  ) {
    const rosterCompany = await prisma.logisticsCompany.findUnique({
      where: { id: order.driverClaimCompanyId },
      select: { companyName: true },
    });
    companyName = rosterCompany?.companyName ?? null;
  }

  const [
    { createTranslator },
    { loadMessages },
    { vehicleTypeSpecLabel },
    { getClientSupportPhone },
    { clientOrigin },
    { renderOrderEmail },
  ] = await Promise.all([
    import("next-intl"),
    import("@/i18n/messages"),
    import("@/lib/vehicle-type-spec-labels"),
    import("@/lib/support-contact"),
    import("@/lib/host"),
    import("@/lib/email/order-emails/render"),
  ]);
  const messages = await loadMessages(locale);
  type Translator = import("@/i18n/translator").Translator;
  // `loadMessages` returns the catalog untyped; see `passwordResetEmailCopy`.
  const rootT = createTranslator({ locale, messages }) as unknown as Translator;
  const emailT = createTranslator({
    locale,
    messages,
    namespace: "orderEmails",
  }) as unknown as Translator;

  // The order-details PDF, which is the invoice: built (and its `INV-…`
  // number assigned, if this is its first build) in the email's language.
  // A failure here throws — no invoice email is better than one without it.
  const invoice = isInvoice ? await invoicePdf(orderId, locale, rootT) : null;

  const origin = clientOrigin();
  const replyTo = getEmailReplyTo();
  const data = build.buildOrderEmailData({
    kind,
    source: order,
    recipient,
    locale,
    links: build.orderEmailLinks({
      origin,
      locale,
      orderId,
      kind,
      isGuest: recipient.isGuest,
      guestToken: options.guestToken,
    }),
    supportPhone: getClientSupportPhone(),
    replyTo,
    vehicleLabel: order.vehicleTypeSpec
      ? vehicleTypeSpecLabel(
          order.vehicleTypeSpec.code,
          order.vehicleTypeSpec.label,
          rootT,
        )
      : null,
    companyName,
    cancelledBy: options.cancelledBy,
    invoiceDocumentNumber: invoice?.documentNumber ?? null,
  });

  if (!data) {
    return skip("MISSING_DATA");
  }

  const rendered = renderOrderEmail(data, emailT, {
    logoUrl: `${origin}/zomo-logo.png`,
  });
  const message = build.orderEmailMessage({
    to: recipient.to,
    rendered,
    kind,
    orderId,
    replyTo,
    attachments: invoice ? [invoice.attachment] : undefined,
    idempotencyKey: invoiceResend
      ? build.invoiceResendIdempotencyKey(orderId, invoiceResend.nonce)
      : undefined,
  });

  const sender = getEmailSender();

  if (sender) {
    await sender.send(message);

    // Only once the provider has accepted it: a failed send leaves the column
    // null, which is what the admin page reads as "not sent".
    if (invoice) {
      await prisma.order.update({
        where: { id: orderId },
        data: { invoiceSentAt: new Date() },
        select: { id: true },
      });
    }

    return { sent: true };
  }

  // DEV_CONSOLE (the gate above has ruled out UNCONFIGURED): development only.
  console.warn(
    [
      "[email:dev] RESEND_API_KEY is not set — this email was NOT sent.",
      `  to:      ${message.to}`,
      `  subject: ${message.subject}`,
      `  kind:    ${kind} (order ${orderId})`,
      ...(invoice
        ? [
            `  attachment: ${invoice.attachment.filename} (${invoice.attachment.content.length} bytes)`,
          ]
        : []),
    ].join("\n"),
  );

  return { sent: false, reason: "DEV_CONSOLE" };
}

/** The invoice PDF for one order, as an attachment, plus its number. */
async function invoicePdf(
  orderId: string,
  locale: AppLocale,
  rootT: (key: string, values?: Record<string, string | number>) => string,
): Promise<{
  documentNumber: string;
  attachment: import("@/lib/email/sender").EmailAttachment;
}> {
  const [{ buildServiceDocumentView }, pdf] = await Promise.all([
    import("@/lib/orders/service-document-server"),
    import("@/lib/waybill/render-pdf"),
  ]);

  const view = await buildServiceDocumentView(orderId);

  if (!view) {
    throw new Error(`No order-details document for order ${orderId}`);
  }

  const content = await pdf.renderServiceDocumentPdf(
    view,
    pdf.serviceDocumentPdfLabels(rootT),
    { locale },
  );

  return {
    documentNumber: view.documentNumber,
    attachment: {
      filename: pdf.serviceDocumentPdfFilename(view.reference, locale),
      content,
      contentType: "application/pdf",
    },
  };
}
