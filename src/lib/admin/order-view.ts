/**
 * The pure half of the admin Orders screens' presentation (`/admin/orders`
 * and `/admin/orders/[id]`): which stored column each figure, contact field
 * and log line comes from.
 *
 * Kept free of `server-only`, of Prisma *values* and of next-intl, like
 * `./orders-filters.ts`, so `tests/admin-order-view.spec.ts` can assert every
 * mapping on plain objects. Every Prisma import here is type-only.
 *
 * **Money is never re-priced here.** Every amount is a stored `Order` column
 * or a sum/difference of them; nothing reads a `PricingRule`.
 */

import type {
  ClientAccountType,
  ClientPaymentType,
  DriverAccountType,
  LoadOfferStatus,
  OrderStatus,
  PaymentMethodType,
  PaymentStatus,
  WalletCreditHoldReason,
  WalletEntryType,
} from "@prisma/client";

import { HUB_TIME_ZONE } from "@/lib/dashboard/hub/timezone";
import { displayEmail } from "@/lib/phone-placeholder-email";
import { formatClientZomoId, formatGuestZomoId } from "@/lib/zomo-id";

/* ------------------------------------------------------------------------- */
/* Dates                                                                     */
/* ------------------------------------------------------------------------- */

const DATE_TIME_PARTS = new Intl.DateTimeFormat("en-GB", {
  timeZone: HUB_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * `13/11/2026 14:05` — the back office's one date-time format, in Tbilisi
 * time whatever the server's zone, and the same in both locales (the owner's
 * spreadsheet spells it `dd/MM/yyyy HH:mm`). Null in, null out.
 */
export function formatAdminDateTime(
  value: Date | null | undefined,
): string | null {
  if (!value) {
    return null;
  }

  const parts = DATE_TIME_PARTS.formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? "";

  return `${part("day")}/${part("month")}/${part("year")} ${part("hour")}:${part("minute")}`;
}

/* ------------------------------------------------------------------------- */
/* Money                                                                     */
/* ------------------------------------------------------------------------- */

function roundTetri(value: number): number {
  return Math.round(value * 100) / 100;
}

/** The stored columns `adminOrderMoney` reads. */
export type AdminOrderMoneySource = {
  price: number;
  serviceLevelAdjustment: number;
  vatRate: number;
  vatAmount: number;
  overtimeFee: number;
  helperOvertimeFee: number;
  transportFare: number | null;
  helperFee: number;
  assemblyFee: number;
  commissionRate: number;
  driverPayout: number;
  overtimeDriverPayout: number;
  helperPayout: number;
  assemblyPayout: number;
};

/**
 * Every amount the Orders screens show, in GEL, rounded to tetri, in two
 * groups: what the client paid, and what the job costs in driver pay.
 *
 * The two meet in one identity, true of every order by construction:
 * `paidAmount - vatAmount - totalDriverCost = feeAmount`.
 */
export type AdminOrderMoney = {
  /* --- Client paid ------------------------------------------------------- */

  /**
   * The transport charge before the tier: `transportFare` on a pricing-v1
   * order; on a pre-v1 order (no `transportFare`) the quoted `price` less the
   * helper and assembly lines.
   */
  transportation: number;
  /** Helpers' standard charge (`helperFee`) plus any (historic) helper overtime. */
  helper: number;
  /** Furniture disassembly/assembly (`assemblyFee`). */
  additionalService: number;
  /**
   * The Priority tier's uplift: a positive `serviceLevelAdjustment`. 0 for
   * Regular and Pooling. Shown only when non-zero.
   */
  surcharge: number;
  /**
   * The only discount an order stores: the Pooling tier's reduction, a
   * negative `serviceLevelAdjustment`, shown as a positive amount. 0 for
   * Regular and Priority. (Promo codes are not wired into orders.)
   */
  discount: number;
  /** Historic vehicle-waiting overtime (`overtimeFee`); 0 on new orders. */
  overtime: number;
  /**
   * The platform's cut ("zomo fee"), in GEL: the client's pre-VAT charge less
   * everything the driver earns from the job (`totalDriverCost`). Helpers and
   * assembly pass through to the driver, so on a v1 order this is exactly the
   * commission on `round(transportFare + serviceLevelAdjustment)` at
   * `commissionRate`, as stamped at booking.
   */
  feeAmount: number;
  /** `commissionRate`, a fraction (0.15 = 15 %). */
  commissionRate: number;
  /** `vatAmount`, and its rate as a fraction. VAT is ZOMO's, never the driver's. */
  vatAmount: number;
  vatRate: number;
  /**
   * What the client pays, VAT and fee included: `price +
   * serviceLevelAdjustment + vatAmount + overtimeFee + helperOvertimeFee`.
   */
  paidAmount: number;

  /* --- Driver side (cost) ------------------------------------------------ */

  /**
   * True on a pricing-v1 order, which stores the driver's helper and assembly
   * money (`helperPayout`, `assemblyPayout`) beside `driverPayout`. A pre-v1
   * order stores one `driverPayout` (helpers commissioned inside it), so its
   * helper and assembly payouts are `null`: not stored separately.
   */
  driverSplitStored: boolean;
  /**
   * The driver's transport payout: `driverPayout - helperPayout -
   * assemblyPayout` (the split `Order.assemblyPayout` documents); all of
   * `driverPayout` on a pre-v1 order.
   */
  driverTransport: number;
  /** `helperPayout` (= `helperFee`, uncommissioned); null on pre-v1. */
  driverHelper: number | null;
  /** `assemblyPayout` (= `assemblyFee`, uncommissioned); null on pre-v1. */
  driverAdditionalService: number | null;
  /** Historic overtime share (`overtimeDriverPayout`); 0 on new orders. */
  driverOvertime: number;
  /** Everything the driver earns: `driverPayout + overtimeDriverPayout`. */
  totalDriverCost: number;
};

export function adminOrderMoney(order: AdminOrderMoneySource): AdminOrderMoney {
  const subtotal =
    order.price +
    order.serviceLevelAdjustment +
    order.overtimeFee +
    order.helperOvertimeFee;
  const totalDriverCost = order.driverPayout + order.overtimeDriverPayout;
  const driverSplitStored = order.transportFare !== null;
  const transportation =
    order.transportFare ?? order.price - order.helperFee - order.assemblyFee;

  return {
    transportation: roundTetri(transportation),
    helper: roundTetri(order.helperFee + order.helperOvertimeFee),
    additionalService: roundTetri(order.assemblyFee),
    surcharge: roundTetri(Math.max(0, order.serviceLevelAdjustment)),
    discount: roundTetri(Math.max(0, -order.serviceLevelAdjustment)),
    overtime: roundTetri(order.overtimeFee),
    feeAmount: roundTetri(subtotal - totalDriverCost),
    commissionRate: order.commissionRate,
    vatAmount: roundTetri(order.vatAmount),
    vatRate: order.vatRate,
    paidAmount: roundTetri(subtotal + order.vatAmount),

    driverSplitStored,
    driverTransport: roundTetri(
      driverSplitStored
        ? order.driverPayout - order.helperPayout - order.assemblyPayout
        : order.driverPayout,
    ),
    driverHelper: driverSplitStored ? roundTetri(order.helperPayout) : null,
    driverAdditionalService: driverSplitStored
      ? roundTetri(order.assemblyPayout)
      : null,
    driverOvertime: roundTetri(order.overtimeDriverPayout),
    totalDriverCost: roundTetri(totalDriverCost),
  };
}

/* ------------------------------------------------------------------------- */
/* Contact                                                                   */
/* ------------------------------------------------------------------------- */

/** The order columns `adminOrderContact` reads. */
export type AdminOrderContactSource = {
  client: {
    name: string | null;
    email: string | null;
    phoneNumber: string | null;
    clientProfile: {
      accountType: ClientAccountType;
      zomoNumber: number;
      firstName: string | null;
      lastName: string | null;
      phone: string | null;
    } | null;
  } | null;
  guestFirstName: string | null;
  guestLastName: string | null;
  guestEmail: string | null;
  guestPhone: string | null;
  guestClient: { zomoNumber: number; phone: string } | null;
};

/** Who placed the order, field by field, `null` where unknown. */
export type AdminOrderContact = {
  /** True for an order with no account behind it ("Not authorized"). */
  isGuest: boolean;
  /** `IC-`/`BC-` for an account, `GC-` for a paid guest, else null. */
  zomoId: string | null;
  firstName: string | null;
  lastName: string | null;
  /** A real address; a phone account's placeholder address is never shown. */
  email: string | null;
  phone: string | null;
};

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
}

/**
 * An account order: the profile's first/last name (the account's single
 * `name` as the first name when the profile has neither), the account email,
 * and the profile's contact phone falling back to the sign-in number. A guest
 * order: what the guest typed at checkout, and their `GC-` ID once paid.
 */
export function adminOrderContact(
  order: AdminOrderContactSource,
): AdminOrderContact {
  if (order.client) {
    const profile = order.client.clientProfile;
    const firstName = clean(profile?.firstName);
    const lastName = clean(profile?.lastName);

    return {
      isGuest: false,
      zomoId: profile ? formatClientZomoId(profile) : null,
      firstName:
        firstName ?? (lastName === null ? clean(order.client.name) : null),
      lastName,
      email: displayEmail(order.client.email),
      phone: clean(profile?.phone) ?? clean(order.client.phoneNumber),
    };
  }

  return {
    isGuest: true,
    zomoId: order.guestClient ? formatGuestZomoId(order.guestClient) : null,
    firstName: clean(order.guestFirstName),
    lastName: clean(order.guestLastName),
    email: displayEmail(order.guestEmail),
    phone: clean(order.guestPhone) ?? clean(order.guestClient?.phone),
  };
}

/* ------------------------------------------------------------------------- */
/* Driver                                                                    */
/* ------------------------------------------------------------------------- */

/**
 * "Business driver – Company name": the fleet the order was claimed under
 * (`Order.company`), else the driver's fleet (`DriverProfile.company`), else
 * the business name a BUSINESS or sole-trader driver registered with. Null
 * for an individual driver working on their own.
 */
export function adminDriverCompanyName(input: {
  orderCompanyName: string | null;
  driver: {
    accountType: DriverAccountType;
    companyName: string | null;
    company: { companyName: string } | null;
  } | null;
}): string | null {
  return (
    clean(input.orderCompanyName) ??
    clean(input.driver?.company?.companyName) ??
    (input.driver && input.driver.accountType !== "INDIVIDUAL"
      ? clean(input.driver.companyName)
      : null)
  );
}

/* ------------------------------------------------------------------------- */
/* Payment attempts                                                          */
/* ------------------------------------------------------------------------- */

/**
 * A card as staff may see it: scheme and last four digits, nothing else —
 * `Visa •••• 4242`. Null when there is no last four to show. `last4` is
 * trimmed to its last four digits defensively, so a longer value that ever
 * reached the column could not print more.
 */
export function maskedCard(
  brand: string | null | undefined,
  last4: string | null | undefined,
): string | null {
  const digits = (last4 ?? "").replace(/\D/g, "").slice(-4);
  if (digits.length !== 4) {
    return null;
  }

  return [clean(brand), `•••• ${digits}`].filter(Boolean).join(" ");
}

/** The columns a payment attempt row reads. */
export type AdminPaymentAttemptSource = {
  payment: {
    id: string;
    status: PaymentStatus;
    provider: string;
    providerPaymentId: string | null;
    gatewayName: string | null;
    gatewayReference: string | null;
    bankRrn: string | null;
    cardBrand: string | null;
    cardLast4: string | null;
  } | null;
  paymentMethodType: PaymentMethodType | null;
  savedCard: {
    brand: string;
    last4: string;
    expMonth: number;
    expYear: number;
  } | null;
};

/** One row of the "Payment attempts" table. */
export type AdminPaymentAttempt = {
  identifier: string;
  status: PaymentStatus;
  /** PAID (or later REFUNDED) → true, FAILED → false, PENDING → null. */
  isSuccessful: boolean | null;
  cardNumber: string | null;
  /** `saved` (a client's saved card) or `oneOff` (typed at checkout). */
  cardType: "saved" | "oneOff" | null;
  providerId: string;
  externalId: string | null;
  bankRrn: string | null;
  /** `MM/YYYY`, only known for a saved card. */
  cardExpiresAt: string | null;
};

/**
 * The order's payment attempts. There is one `Payment` row per order (no
 * gateway is integrated, so there are no retries to list): zero or one row.
 * The card is the one-off card recorded on the payment, else the saved card
 * the order was booked against — and only for a card order.
 */
export function adminPaymentAttempts(
  source: AdminPaymentAttemptSource,
): AdminPaymentAttempt[] {
  const payment = source.payment;
  if (!payment) {
    return [];
  }

  const isCard = source.paymentMethodType === "CARD";
  const oneOff = maskedCard(payment.cardBrand, payment.cardLast4);
  const saved =
    isCard && !oneOff && source.savedCard
      ? maskedCard(source.savedCard.brand, source.savedCard.last4)
      : null;
  const externalIds = [payment.providerPaymentId, payment.gatewayReference]
    .map(clean)
    .filter(
      (value, index, all): value is string =>
        value !== null && all.indexOf(value) === index,
    );

  return [
    {
      identifier: payment.id,
      status: payment.status,
      isSuccessful:
        payment.status === "PAID" || payment.status === "REFUNDED"
          ? true
          : payment.status === "FAILED"
            ? false
            : null,
      cardNumber: oneOff ?? saved,
      cardType: oneOff ? "oneOff" : saved ? "saved" : null,
      providerId: payment.provider,
      externalId: externalIds.length > 0 ? externalIds.join(" · ") : null,
      bankRrn: clean(payment.bankRrn),
      cardExpiresAt:
        saved && source.savedCard
          ? `${String(source.savedCard.expMonth).padStart(2, "0")}/${source.savedCard.expYear}`
          : null,
    },
  ];
}

/* ------------------------------------------------------------------------- */
/* Order log                                                                 */
/* ------------------------------------------------------------------------- */

/** One line of the order log. */
export type OrderLogEntry = {
  /** A stable, dotted action type, e.g. `order.created`, `offer.accepted`. */
  type: string;
  at: Date;
  /** Readable key/value pairs, in display order; empty values left out. */
  payload: [string, string][];
};

/** Everything the order log is built from — rows already loaded. */
export type OrderLogSource = {
  order: {
    reference: string;
    status: OrderStatus;
    paymentType: ClientPaymentType;
    paymentMethodType: PaymentMethodType | null;
    createdAt: Date;
    updatedAt: Date;
    claimedAt: Date | null;
    acceptedAt: Date | null;
    cancelledAt: Date | null;
    inTransitAt: Date | null;
    completedAt: Date | null;
    invoiceSentAt: Date | null;
    receivedBy: string | null;
    waitingMinutes: number | null;
    paidAmount: number;
    /** The assigned driver's zomo ID, if any (the claim/accept payload). */
    driverZomoId: string | null;
    /** The company that claimed the order, if any. */
    companyName: string | null;
  };
  payment: {
    provider: string;
    amount: number;
    status: PaymentStatus;
    createdAt: Date;
    paidAt: Date | null;
    gatewayConfirmedAt: Date | null;
    gatewayName: string | null;
    gatewayReference: string | null;
  } | null;
  offers: {
    status: LoadOfferStatus;
    driverZomoId: string;
    createdAt: Date;
    expiresAt: Date;
    respondedAt: Date | null;
  }[];
  rejections: { by: string | null; createdAt: Date }[];
  cargoPhotos: { createdAt: Date }[];
  podPhotos: { createdAt: Date; takenAt: Date }[];
  walletEntries: {
    type: WalletEntryType;
    amountTetri: number;
    driverZomoId: string | null;
    createdAt: Date;
  }[];
  creditHold: {
    reason: WalletCreditHoldReason;
    amountTetri: number;
    createdAt: Date;
  } | null;
  serviceSnapshotLockedAt: Date | null;
  audits: {
    action: string;
    actor: string | null;
    metadata: unknown;
    createdAt: Date;
  }[];
};

function gel(amount: number): string {
  return `${roundTetri(amount).toFixed(2)} GEL`;
}

/**
 * An audit row's `metadata` JSON as readable key/value pairs: nested objects
 * flattened to dotted keys, arrays joined, `null`s dropped.
 */
export function flattenLogPayload(
  value: unknown,
  prefix = "",
  out: [string, string][] = [],
): [string, string][] {
  if (value === null || value === undefined) {
    return out;
  }

  if (Array.isArray(value)) {
    const items = value
      .filter((item) => item !== null && item !== undefined)
      .map((item) =>
        typeof item === "object" ? JSON.stringify(item) : String(item),
      );
    if (items.length > 0) {
      out.push([prefix || "value", items.join(", ")]);
    }
    return out;
  }

  if (typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      flattenLogPayload(child, prefix ? `${prefix}.${key}` : key, out);
    }
    return out;
  }

  const text = String(value);
  if (text !== "") {
    out.push([prefix || "value", text]);
  }
  return out;
}

function pairs(
  entries: [string, string | number | null | undefined][],
): [string, string][] {
  return entries
    .filter(
      ([, value]) => value !== null && value !== undefined && value !== "",
    )
    .map(([key, value]) => [key, String(value)]);
}

/**
 * The order log: every timestamped thing recorded about the order, oldest
 * first. There is no event table — it is assembled from the lifecycle
 * columns on the order and its payment, the rows that point at the order
 * (load offers, hidden-load marks, photos, wallet entries, the credit hold,
 * the service-document snapshot) and the `AuditLog` rows whose target is the
 * order.
 *
 * Claim, accept and cancel are logged at `claimedAt` / `acceptedAt` /
 * `cancelledAt`, stamped by the transition itself. Orders from before those
 * columns existed have none: their claim/accept is only visible through an
 * accepted offer's `respondedAt`, and their cancellation falls back to the
 * order's `updatedAt` — its last write — marked as such.
 */
export function buildOrderLog(source: OrderLogSource): OrderLogEntry[] {
  const { order, payment } = source;
  const entries: OrderLogEntry[] = [];
  const add = (
    type: string,
    at: Date | null | undefined,
    payload: [string, string | number | null | undefined][] = [],
  ) => {
    if (at) {
      entries.push({ type, at, payload: pairs(payload) });
    }
  };

  add("order.created", order.createdAt, [
    ["reference", order.reference],
    ["type", order.paymentType],
    ["paymentMethod", order.paymentMethodType],
    ["paidAmount", gel(order.paidAmount)],
  ]);

  for (const photo of source.cargoPhotos) {
    add("order.cargo_photo_added", photo.createdAt);
  }

  if (payment) {
    add("payment.created", payment.createdAt, [
      ["provider", payment.provider],
      ["amount", gel(payment.amount)],
    ]);
    add("payment.paid", payment.paidAt, [
      ["provider", payment.provider],
      ["amount", gel(payment.amount)],
      ["status", payment.status],
    ]);
    add("payment.gateway_confirmed", payment.gatewayConfirmedAt, [
      ["gateway", payment.gatewayName],
      ["reference", payment.gatewayReference],
    ]);
  }

  add("invoice.sent", order.invoiceSentAt, [["note", "last accepted send"]]);

  for (const offer of source.offers) {
    add("offer.sent", offer.createdAt, [
      ["driver", offer.driverZomoId],
      ["expiresAt", formatAdminDateTime(offer.expiresAt)],
    ]);
    add(`offer.${offer.status.toLowerCase()}`, offer.respondedAt, [
      ["driver", offer.driverZomoId],
    ]);
  }

  for (const rejection of source.rejections) {
    add("load.hidden_by_carrier", rejection.createdAt, [["by", rejection.by]]);
  }

  add("order.claimed", order.claimedAt, [
    ["company", order.companyName],
    // A driver's own claim is also the acceptance (same instant); a company
    // claim has no driver yet.
    [
      "driver",
      order.acceptedAt?.getTime() === order.claimedAt?.getTime()
        ? order.driverZomoId
        : null,
    ],
  ]);
  add("order.accepted", order.acceptedAt, [["driver", order.driverZomoId]]);

  add("trip.started", order.inTransitAt);
  add("document.provider_locked", source.serviceSnapshotLockedAt);

  for (const photo of source.podPhotos) {
    add("pod.photo_uploaded", photo.createdAt, [
      ["takenAt", formatAdminDateTime(photo.takenAt)],
    ]);
  }

  add("order.completed", order.completedAt, [
    ["receivedBy", order.receivedBy],
    ["waitingMinutes", order.waitingMinutes],
  ]);

  if (order.cancelledAt) {
    add("order.cancelled", order.cancelledAt);
  } else if (order.status === "CANCELLED") {
    add("order.cancelled", order.updatedAt, [
      ["note", "time of the order's last update"],
    ]);
  }

  for (const entry of source.walletEntries) {
    add(`wallet.${entry.type.toLowerCase()}`, entry.createdAt, [
      ["driver", entry.driverZomoId],
      ["amount", gel(entry.amountTetri / 100)],
    ]);
  }

  if (source.creditHold) {
    add("wallet.credit_hold", source.creditHold.createdAt, [
      ["reason", source.creditHold.reason],
      ["amount", gel(source.creditHold.amountTetri / 100)],
    ]);
  }

  for (const audit of source.audits) {
    entries.push({
      type: audit.action,
      at: audit.createdAt,
      payload: [
        ...pairs([["actor", audit.actor]]),
        ...flattenLogPayload(audit.metadata),
      ],
    });
  }

  // Stable: equal timestamps keep the order they were added in, which is the
  // lifecycle order above.
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort(
      (a, b) =>
        a.entry.at.getTime() - b.entry.at.getTime() || a.index - b.index,
    )
    .map(({ entry }) => entry);
}
