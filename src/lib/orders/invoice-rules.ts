/**
 * The pure rules behind **invoice clients** — who may be one, what an order
 * snapshots at booking, what staff may send when marking an invoice paid, and
 * how an invoice order's payment reads. No Prisma values, no env, no `next/*`,
 * so `tests/invoice-rules.spec.ts` pins all of it with no database.
 *
 * The flow these rules serve (see `ClientPaymentType` in schema.prisma):
 *
 * 1. Staff switch a BUSINESS client to `INVOICE` in admin
 *    (`PATCH /api/admin/users/clients/[userId]/payment-type`,
 *    `clientPaymentTypeRefusal`).
 * 2. `POST /api/orders` snapshots `orderPaymentTypeFor(profile)` onto the
 *    order. An `INVOICE` order is created with a `PENDING` `Payment` from the
 *    `"invoice"` provider and goes to drivers at once — no checkout — and the
 *    confirmation email goes out with the order-details PDF attached as the
 *    invoice. `POST /api/orders/[id]/pay` refuses it (`payRouteRefusesOrder`).
 * 3. An invoice is **post-payment**: the company pays it after delivery. The
 *    driver is credited when the job is completed, exactly like a card job,
 *    and never waits for the company (`walletCreditDecisionFor`, rule 2).
 * 4. Staff press "Mark invoice paid" once the bank transfer arrives
 *    (`markInvoicePaidRefusal`, `parseMarkInvoicePaidBody`,
 *    `markInvoicePaid`). That only records the company's payment — `Payment`
 *    `PAID`, `paidAt`, the bank reference — and has no wallet effect.
 */

/** Mirrors the Prisma enum `ClientPaymentType`. */
export type ClientPaymentTypeValue = "REGULAR" | "INVOICE";

/** Mirrors the Prisma enum `ClientAccountType`. */
export type ClientAccountTypeValue = "INDIVIDUAL" | "BUSINESS";

export const CLIENT_PAYMENT_TYPES: readonly ClientPaymentTypeValue[] = [
  "REGULAR",
  "INVOICE",
];

export function isClientPaymentType(
  value: unknown,
): value is ClientPaymentTypeValue {
  return CLIENT_PAYMENT_TYPES.some((type) => type === value);
}

/**
 * `Payment.provider` on an invoice order. An invoice payment is never
 * gateway-confirmed (`Payment.gatewayName`/`gatewayReference` stay `null`):
 * the bank transfer reference staff type is kept in
 * `Payment.providerPaymentId`, free text, because one transfer may pay
 * several invoices.
 */
export const INVOICE_GATEWAY_NAME = "invoice";

/**
 * Staff roles (`AdminRole`) that may press "Mark invoice paid". SUPER_ADMIN
 * only: it records that a company's money has arrived — a finance fact — and
 * of the roles that can open an order (SUPER_ADMIN, SUPPORT, USER_MANAGER)
 * only SUPER_ADMIN otherwise deals with money; the finance endpoints add
 * FINANCE_MANAGER, which cannot open the order pages. (It moves no money
 * itself: the driver was or will be credited at completion.)
 */
export const MARK_INVOICE_PAID_ROLES = ["SUPER_ADMIN"] as const;

/**
 * Staff roles that may press "Resend invoice": everyone who can open the
 * order page — re-sending the client their own invoice moves no money.
 */
export const INVOICE_RESEND_ROLES = [
  "SUPER_ADMIN",
  "SUPPORT",
  "USER_MANAGER",
] as const;

/** Longest bank transfer reference staff may record. */
export const MAX_INVOICE_REFERENCE_LENGTH = 120;

/** Why a client may not be given `requested`, or `null` when they may. */
export type ClientPaymentTypeRefusal = "NOT_BUSINESS";

/**
 * Only a BUSINESS client may be invoiced. Switching anyone back to `REGULAR` is
 * always allowed — it is also how staff undo an invoice client who has since
 * become an individual account.
 */
export function clientPaymentTypeRefusal(
  accountType: ClientAccountTypeValue,
  requested: ClientPaymentTypeValue,
): ClientPaymentTypeRefusal | null {
  if (requested === "INVOICE" && accountType !== "BUSINESS") {
    return "NOT_BUSINESS";
  }

  return null;
}

/**
 * The `Order.paymentType` snapshot taken at booking. `profile` is the booking
 * client's `ClientProfile`, or `null` for a guest (and for an account with no
 * profile row). `INVOICE` only when the profile is BUSINESS **and** INVOICE at
 * that moment: a profile left at INVOICE after its account type changed is
 * not honoured, and nothing the browser sends is read.
 */
export function orderPaymentTypeFor(
  profile: {
    accountType: ClientAccountTypeValue;
    paymentType: ClientPaymentTypeValue;
  } | null,
): ClientPaymentTypeValue {
  return profile?.accountType === "BUSINESS" &&
    profile.paymentType === "INVOICE"
    ? "INVOICE"
    : "REGULAR";
}

/**
 * Whether `POST /api/orders/[id]/pay` must refuse the order: an invoice order
 * never goes through checkout — it is settled at booking and paid by bank
 * transfer — so taking a card (or "pay later") for it would double-bill.
 */
export function payRouteRefusesOrder(order: {
  paymentType: ClientPaymentTypeValue;
}): boolean {
  return order.paymentType === "INVOICE";
}

/** The body of `PATCH /api/admin/users/clients/[userId]/payment-type`. */
export function parseClientPaymentTypeBody(
  raw: unknown,
): { paymentType: ClientPaymentTypeValue } | { error: "INVALID_BODY" } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { error: "INVALID_BODY" };
  }

  const { paymentType } = raw as Record<string, unknown>;

  return isClientPaymentType(paymentType)
    ? { paymentType }
    : { error: "INVALID_BODY" };
}

/**
 * Why "Mark invoice paid" is refused for an order, or `null` when it is
 * allowed: only an invoice order, and never a cancelled one (there is nothing
 * to pay). Any other status is allowed — a company may pay before delivery.
 */
export function markInvoicePaidRefusal(order: {
  paymentType: ClientPaymentTypeValue;
  status: string;
}): "NOT_INVOICE" | "ORDER_CANCELLED" | null {
  if (order.paymentType !== "INVOICE") {
    return "NOT_INVOICE";
  }

  return order.status === "CANCELLED" ? "ORDER_CANCELLED" : null;
}

/**
 * The body of `POST /api/admin/orders/[id]/invoice/mark-paid`: an optional
 * bank transfer `reference` — trimmed, blank meaning none, at most
 * `MAX_INVOICE_REFERENCE_LENGTH` characters. An absent or empty body is a
 * valid "paid, no reference".
 */
export function parseMarkInvoicePaidBody(
  raw: unknown,
):
  | { reference: string | null }
  | { error: "INVALID_BODY" | "REFERENCE_TOO_LONG" } {
  if (raw === null || raw === undefined) {
    return { reference: null };
  }

  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "INVALID_BODY" };
  }

  const { reference } = raw as Record<string, unknown>;

  if (reference === undefined || reference === null) {
    return { reference: null };
  }

  if (typeof reference !== "string") {
    return { error: "INVALID_BODY" };
  }

  const trimmed = reference.trim();

  if (trimmed.length > MAX_INVOICE_REFERENCE_LENGTH) {
    return { error: "REFERENCE_TOO_LONG" };
  }

  return { reference: trimmed === "" ? null : trimmed };
}

/**
 * How an invoice order's payment reads to staff:
 *
 * - `NOT_INVOICE` — a regular order; the invoice block is not shown.
 * - `AWAITING` — invoiced, no funds recorded yet.
 * - `PAID` — "Mark invoice paid" has recorded the company's transfer
 *   (`Payment.status` `PAID`).
 *
 * Says nothing about the driver, who is credited at completion either way.
 */
export type InvoicePaymentState = "NOT_INVOICE" | "AWAITING" | "PAID";

export function invoicePaymentState(order: {
  paymentType: ClientPaymentTypeValue;
  payment: { status: string } | null;
}): InvoicePaymentState {
  if (order.paymentType !== "INVOICE") {
    return "NOT_INVOICE";
  }

  return order.payment?.status === "PAID" ? "PAID" : "AWAITING";
}

/** Statuses an order can be in when its invoice is worth (re)sending. */
const INVOICE_SENDABLE_STATUSES = new Set([
  "PENDING",
  "CLAIMED",
  "ACCEPTED",
  "IN_TRANSIT",
  "COMPLETED",
]);

/** Why "Resend invoice" is refused for an order, or `null` when it is allowed. */
export function invoiceResendRefusal(order: {
  paymentType: ClientPaymentTypeValue;
  status: string;
}): "NOT_INVOICE" | "NOT_SENDABLE" | null {
  if (order.paymentType !== "INVOICE") {
    return "NOT_INVOICE";
  }

  return INVOICE_SENDABLE_STATUSES.has(order.status) ? null : "NOT_SENDABLE";
}
