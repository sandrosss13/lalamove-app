/**
 * The pure half of the admin Orders list (`/admin/orders`): turning the URL's
 * search params into a validated filter, the filter into a Prisma `where`, and
 * a filter back into a query string for the pagination links.
 *
 * Kept free of `server-only`, of Prisma *values* and of next-intl so it can be
 * asserted with no browser and no database (`tests/admin-order-filters.spec.ts`),
 * the same way `@/lib/order-photos/rules` is. Every Prisma import here is
 * type-only and erased at compile time — keep it that way, or the spec turns
 * into an integration test.
 */

import type {
  ClientPaymentType,
  OrderStatus,
  PaymentMethodType,
  PaymentStatus,
  Prisma,
} from "@prisma/client";

import { hubInstantFromCivil } from "@/lib/dashboard/hub/timezone";
import { parseZomoId } from "@/lib/zomo-id";

/** Rows per page — matches the other admin listings (`/admin/users/clients`). */
export const ADMIN_ORDERS_PAGE_SIZE = 25;

/**
 * Longest search string honoured. Anything beyond is cut rather than rejected:
 * nobody types a 100-character reference, and an unbounded `contains` pattern
 * is a needless cost on three `ILIKE` scans.
 */
export const ADMIN_ORDERS_MAX_QUERY_LENGTH = 100;

/**
 * Every `OrderStatus`, in lifecycle order, for the status filter's options.
 *
 * Written out as a `Record` and read back with `Object.keys` rather than taken
 * from Prisma's runtime enum object, so this module carries no value import of
 * `@prisma/client`; the `Record` type is what keeps it exhaustive — a status
 * added to the schema fails typecheck here until it is listed.
 */
const ORDER_STATUS_ORDER: Record<OrderStatus, number> = {
  INITIATED: 0,
  PENDING: 1,
  CLAIMED: 2,
  ACCEPTED: 3,
  IN_TRANSIT: 4,
  COMPLETED: 5,
  CANCELLED: 6,
};

export const ADMIN_ORDER_STATUSES: readonly OrderStatus[] = (
  Object.keys(ORDER_STATUS_ORDER) as OrderStatus[]
).sort((a, b) => ORDER_STATUS_ORDER[a] - ORDER_STATUS_ORDER[b]);

/** The three answers to "Not Authorized": guest orders, account orders, or all. */
export type AdminOrderGuestFilter = "yes" | "no";

/**
 * The "Payment Type" filter's options: how the client settles, read from
 * `Order.paymentMethodType` (the only column that says it for every order —
 * `Payment.provider` is `"none"` for every card payment until a gateway is
 * integrated, and `"invoice"` for an invoice order, which `BANK_TRANSFER`
 * already covers). Cash is the "pay later" option the client sees.
 */
export const ADMIN_ORDER_PAYMENT_METHODS: readonly PaymentMethodType[] = [
  "CARD",
  "BANK_TRANSFER",
  "CASH",
];

const PAYMENT_METHOD_SET: Record<PaymentMethodType, true> = {
  CARD: true,
  BANK_TRANSFER: true,
  CASH: true,
};

/** Every `PaymentStatus`, for the "Payment Status" filter's options. */
const PAYMENT_STATUS_SET: Record<PaymentStatus, true> = {
  PENDING: true,
  PAID: true,
  FAILED: true,
  REFUNDED: true,
};

export const ADMIN_ORDER_PAYMENT_STATUSES = Object.keys(
  PAYMENT_STATUS_SET,
) as PaymentStatus[];

/** Every `ClientPaymentType` ("Type": Regular or Invoice). */
const ORDER_TYPE_SET: Record<ClientPaymentType, true> = {
  REGULAR: true,
  INVOICE: true,
};

export const ADMIN_ORDER_TYPES = Object.keys(
  ORDER_TYPE_SET,
) as ClientPaymentType[];

/** Longest value honoured in any of the single-field text filters. */
export const ADMIN_ORDERS_MAX_FIELD_LENGTH = 64;

/**
 * The list's filter state, as read from the URL. Every filter is optional and
 * they combine with AND. A text field is `""` when absent; a choice is `null`.
 *
 * The four datetime bounds are kept as the normalised `YYYY-MM-DDTHH:mm`
 * string an `<input type="datetime-local">` submits, read as **Tbilisi wall
 * time** — the string is what the form shows back and what the pagination
 * links carry; `buildAdminOrderWhere` turns it into an instant.
 */
export type AdminOrderFilters = {
  /** Trimmed free-text search; `""` when absent. */
  query: string;
  /** A single status to narrow to, or `null` for every status. */
  status: OrderStatus | null;
  /** "Starts At": created at or after / at or before (inclusive minute). */
  createdFrom: string;
  createdTo: string;
  /** "Ends At": completed at or after / at or before (inclusive minute). */
  completedFrom: string;
  completedTo: string;
  /** "Not Authorized": `yes` = guest orders only, `no` = account orders only. */
  guest: AdminOrderGuestFilter | null;
  /** "Identifier": the order reference, `GE-` optional. */
  reference: string;
  /** "Type": Regular or Invoice. */
  type: ClientPaymentType | null;
  /** "Contact info": part of the client's email or phone. */
  contact: string;
  /** "Payment External Identifier": part of the provider's payment id. */
  externalId: string;
  /** "Bank RRN": part of the acquiring bank's retrieval reference number. */
  bankRrn: string;
  /** "Driver ID": the driver's Zomo ID as typed (parsed in the where). */
  driverId: string;
  /** "Payment Type": card, bank transfer (incl. invoice) or cash. */
  paymentMethod: PaymentMethodType | null;
  /** "Payment Status". */
  paymentStatus: PaymentStatus | null;
  /** 1-based page number. */
  page: number;
};

/** Every filter at its default — the plain, unfiltered first page. */
export const EMPTY_ADMIN_ORDER_FILTERS: Readonly<AdminOrderFilters> =
  Object.freeze({
    query: "",
    status: null,
    createdFrom: "",
    createdTo: "",
    completedFrom: "",
    completedTo: "",
    guest: null,
    reference: "",
    type: null,
    contact: "",
    externalId: "",
    bankRrn: "",
    driverId: "",
    paymentMethod: null,
    paymentStatus: null,
    page: 1,
  });

/**
 * The URL param each filter travels under. Short, stable names: they end up
 * in bookmarked links and in what support pastes to each other.
 */
export const ADMIN_ORDER_FILTER_PARAMS = {
  query: "q",
  status: "status",
  createdFrom: "createdFrom",
  createdTo: "createdTo",
  completedFrom: "completedFrom",
  completedTo: "completedTo",
  guest: "guest",
  reference: "ref",
  type: "type",
  contact: "contact",
  externalId: "extId",
  bankRrn: "rrn",
  driverId: "driver",
  paymentMethod: "payMethod",
  paymentStatus: "payStatus",
  page: "page",
} as const satisfies Record<keyof AdminOrderFilters, string>;

/** Raw App Router search params, as a page receives them. */
export type RawSearchParams = Record<string, string | string[] | undefined>;

/** The first value of a param, since `?q=a&q=b` arrives as an array. */
function firstValue(raw: string | string[] | undefined): string {
  if (Array.isArray(raw)) {
    return raw[0] ?? "";
  }

  return raw ?? "";
}

function isOrderStatus(value: string): value is OrderStatus {
  return Object.prototype.hasOwnProperty.call(ORDER_STATUS_ORDER, value);
}

function oneOf<T extends string>(
  set: Record<T, true>,
  raw: string | string[] | undefined,
): T | null {
  const value = firstValue(raw).trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(set, value) ? (value as T) : null;
}

function textField(raw: string | string[] | undefined): string {
  return firstValue(raw).trim().slice(0, ADMIN_ORDERS_MAX_FIELD_LENGTH);
}

const DATE_TIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/;

/** A civil date and time, as read off a filter. */
type CivilDateTime = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  /** True when only a date was given (no time part). */
  dateOnly: boolean;
};

function parseCivil(value: string): CivilDateTime | null {
  const match = DATE_TIME_PATTERN.exec(value.trim());
  if (!match) {
    return null;
  }

  const [year, month, day] = [match[1], match[2], match[3]].map(Number) as [
    number,
    number,
    number,
  ];
  const dateOnly = match[4] === undefined;
  const hour = dateOnly ? 0 : Number(match[4]);
  const minute = dateOnly ? 0 : Number(match[5]);

  // A real calendar date and clock time: Date.UTC normalises 2026-02-30 to
  // March 2, so a round trip that changes any field means it was not one.
  const probe = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    year < 2000 ||
    year > 2100 ||
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day ||
    probe.getUTCHours() !== hour ||
    probe.getUTCMinutes() !== minute
  ) {
    return null;
  }

  return { year, month, day, hour, minute, dateOnly };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * A datetime filter value → the normalised `YYYY-MM-DDTHH:mm` the form
 * shows back, or `""` for anything that is not a real date. A bare date is
 * kept bare (`YYYY-MM-DD`), since "to 2026-11-13" means the whole day.
 */
export function normaliseAdminDateTime(value: string): string {
  const civil = parseCivil(value);
  if (!civil) {
    return "";
  }

  const date = `${civil.year}-${pad2(civil.month)}-${pad2(civil.day)}`;
  return civil.dateOnly
    ? date
    : `${date}T${pad2(civil.hour)}:${pad2(civil.minute)}`;
}

/**
 * The instant bound for a datetime filter, read as Tbilisi wall time.
 *
 * - `from` is inclusive: the instant the given minute (or day) starts.
 * - `to` is returned as an **exclusive** upper bound: the instant the minute
 *   after it starts (or the next day, for a bare date), so "to 14:05" keeps an
 *   order created at 14:05:59.
 */
export function adminDateTimeBound(
  value: string,
  edge: "from" | "to",
): Date | null {
  const civil = parseCivil(value);
  if (!civil) {
    return null;
  }

  if (edge === "from") {
    return hubInstantFromCivil(
      civil.year,
      civil.month,
      civil.day,
      civil.hour,
      civil.minute,
    );
  }

  return civil.dateOnly
    ? hubInstantFromCivil(civil.year, civil.month, civil.day + 1, 0, 0)
    : hubInstantFromCivil(
        civil.year,
        civil.month,
        civil.day,
        civil.hour,
        civil.minute + 1,
      );
}

/**
 * The URL → a filter. Lenient by design, like the clients API's `parsePage`:
 * a malformed or hand-edited URL falls back to the default for that field
 * rather than erroring, since a read-only listing is not worth failing over a
 * bad `page=`.
 */
export function parseAdminOrderFilters(
  params: RawSearchParams,
): AdminOrderFilters {
  const P = ADMIN_ORDER_FILTER_PARAMS;

  const query = firstValue(params[P.query])
    .trim()
    .slice(0, ADMIN_ORDERS_MAX_QUERY_LENGTH);

  const rawStatus = firstValue(params[P.status]).trim().toUpperCase();
  const status = isOrderStatus(rawStatus) ? rawStatus : null;

  const rawGuest = firstValue(params[P.guest]).trim().toLowerCase();
  const guest: AdminOrderGuestFilter | null =
    rawGuest === "yes" || rawGuest === "no" ? rawGuest : null;

  // `Number` rather than `parseInt`, so "2abc" is rejected instead of read as 2.
  const parsedPage = Number(firstValue(params[P.page]));
  const page =
    Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  return {
    query,
    status,
    createdFrom: normaliseAdminDateTime(firstValue(params[P.createdFrom])),
    createdTo: normaliseAdminDateTime(firstValue(params[P.createdTo])),
    completedFrom: normaliseAdminDateTime(firstValue(params[P.completedFrom])),
    completedTo: normaliseAdminDateTime(firstValue(params[P.completedTo])),
    guest,
    reference: textField(params[P.reference]),
    type: oneOf(ORDER_TYPE_SET, params[P.type]),
    contact: textField(params[P.contact]),
    externalId: textField(params[P.externalId]),
    bankRrn: textField(params[P.bankRrn]),
    driverId: textField(params[P.driverId]),
    paymentMethod: oneOf(PAYMENT_METHOD_SET, params[P.paymentMethod]),
    paymentStatus: oneOf(PAYMENT_STATUS_SET, params[P.paymentStatus]),
    page,
  };
}

/** True when any filter (other than the page) is set. */
export function hasAdminOrderFilters(filters: AdminOrderFilters): boolean {
  return (Object.keys(EMPTY_ADMIN_ORDER_FILTERS) as (keyof AdminOrderFilters)[])
    .filter((key) => key !== "page")
    .some((key) => filters[key] !== EMPTY_ADMIN_ORDER_FILTERS[key]);
}

/**
 * The reference an "Identifier" filter names, normalised: `ge-48210`,
 * `GE48210`, ` 48210 ` all → `GE-48210`. Null when the input is not a
 * reference-shaped number, in which case the filter falls back to a
 * case-insensitive partial match.
 */
export function normaliseOrderReference(input: string): string | null {
  const match = /^(?:GE\s*-?\s*)?(\d+)$/.exec(input.trim().toUpperCase());
  return match ? `GE-${match[1]}` : null;
}

/** Matches no row — for a filter whose input can name no record. */
const MATCH_NOTHING: Prisma.OrderWhereInput = { id: { in: [] } };

/** `{ gte, lt }` for a datetime range, or null when neither bound is set. */
function dateRange(from: string, to: string): Prisma.DateTimeFilter | null {
  const gte = from ? adminDateTimeBound(from, "from") : null;
  const lt = to ? adminDateTimeBound(to, "to") : null;
  if (!gte && !lt) {
    return null;
  }

  return { ...(gte ? { gte } : {}), ...(lt ? { lt } : {}) };
}

/**
 * A filter → the `where` clause; every set filter is one more AND term.
 *
 * The free-text search covers the things staff have to hand when a ticket
 * comes in: the order reference read out over the phone, and the client's
 * account name or email — or, for a guest order, the name, email or phone the
 * guest left at checkout. `insensitive` so "ge-48210" finds "GE-48210",
 * `contains` so a partial reference works.
 *
 * A query that reads as a **Zomo ID** (`parseZomoId`: `IC-100001`, `zbd100004`,
 * a bare `100001`) also finds every order whose client, guest or driver
 * carries that number. Matched on the number alone — it is unique across all
 * three kinds of account — so the letters typed need not be current. Exact,
 * not `contains`: `IC-1000` must not drag in every account from 100000 up.
 */
export function buildAdminOrderWhere(
  partial: Partial<Omit<AdminOrderFilters, "page">>,
): Prisma.OrderWhereInput {
  // Any field left out is at its default, so a caller names only what it sets.
  const filters = { ...EMPTY_ADMIN_ORDER_FILTERS, ...partial };
  const where: Prisma.OrderWhereInput = {};
  const and: Prisma.OrderWhereInput[] = [];

  if (filters.status !== null) {
    where.status = filters.status;
  }

  if (filters.query !== "") {
    const or: Prisma.OrderWhereInput[] = [
      { reference: { contains: filters.query, mode: "insensitive" } },
      { client: { email: { contains: filters.query, mode: "insensitive" } } },
      { client: { name: { contains: filters.query, mode: "insensitive" } } },
      // A guest order has no account to search; its booker is in the contact
      // columns written at checkout.
      { guestFirstName: { contains: filters.query, mode: "insensitive" } },
      { guestLastName: { contains: filters.query, mode: "insensitive" } },
      { guestEmail: { contains: filters.query, mode: "insensitive" } },
      { guestPhone: { contains: filters.query } },
    ];

    const zomoId = parseZomoId(filters.query);
    if (zomoId) {
      or.push(
        { client: { clientProfile: { zomoNumber: zomoId.number } } },
        { guestClient: { zomoNumber: zomoId.number } },
        { driver: { driverProfile: { zomoNumber: zomoId.number } } },
      );
    }

    where.OR = or;
  }

  const created = dateRange(filters.createdFrom, filters.createdTo);
  if (created) {
    where.createdAt = created;
  }

  // An open order has no `completedAt`, so any bound leaves it out.
  const completed = dateRange(filters.completedFrom, filters.completedTo);
  if (completed) {
    where.completedAt = completed;
  }

  // "Not Authorized": a guest order is one with no account behind it.
  if (filters.guest === "yes") {
    where.clientId = null;
  } else if (filters.guest === "no") {
    where.clientId = { not: null };
  }

  if (filters.reference !== "") {
    const reference = normaliseOrderReference(filters.reference);
    where.reference = reference
      ? { equals: reference, mode: "insensitive" }
      : { contains: filters.reference, mode: "insensitive" };
  }

  if (filters.type !== null) {
    where.paymentType = filters.type;
  }

  if (filters.contact !== "") {
    const text = filters.contact;
    // Phones are stored E.164 (`+995555123456`); staff read them back with
    // spaces and dashes, so the phone columns are matched with those removed.
    const phone = text.replace(/[\s()-]/g, "");
    const contains = (value: string) =>
      ({ contains: value, mode: "insensitive" }) as const;
    and.push({
      OR: [
        { client: { email: contains(text) } },
        { client: { phoneNumber: contains(phone) } },
        { client: { clientProfile: { phone: contains(phone) } } },
        { guestEmail: contains(text) },
        { guestPhone: contains(phone) },
        { guestClient: { phone: contains(phone) } },
      ],
    });
  }

  if (filters.externalId !== "") {
    and.push({
      payment: {
        OR: [
          {
            providerPaymentId: {
              contains: filters.externalId,
              mode: "insensitive",
            },
          },
          {
            gatewayReference: {
              contains: filters.externalId,
              mode: "insensitive",
            },
          },
        ],
      },
    });
  }

  if (filters.bankRrn !== "") {
    and.push({
      payment: { bankRrn: { contains: filters.bankRrn, mode: "insensitive" } },
    });
  }

  if (filters.driverId !== "") {
    const zomoId = parseZomoId(filters.driverId);
    and.push(
      zomoId
        ? { driver: { driverProfile: { zomoNumber: zomoId.number } } }
        : MATCH_NOTHING,
    );
  }

  if (filters.paymentMethod !== null) {
    where.paymentMethodType = filters.paymentMethod;
  }

  if (filters.paymentStatus !== null) {
    and.push({ payment: { status: filters.paymentStatus } });
  }

  if (and.length > 0) {
    where.AND = and;
  }

  return where;
}

/**
 * The list URL's query string for `filters`, leaving out every field at its
 * default so the plain list stays `/admin/orders` rather than
 * `/admin/orders?q=&page=1`. Returned with its leading `?`, or `""`.
 */
export function adminOrdersQueryString(
  partial: Partial<AdminOrderFilters>,
): string {
  const filters = { ...EMPTY_ADMIN_ORDER_FILTERS, ...partial };
  const params = new URLSearchParams();

  for (const key of Object.keys(
    ADMIN_ORDER_FILTER_PARAMS,
  ) as (keyof AdminOrderFilters)[]) {
    const value = filters[key];
    if (value === EMPTY_ADMIN_ORDER_FILTERS[key] || value === null) {
      continue;
    }
    params.set(ADMIN_ORDER_FILTER_PARAMS[key], String(value));
  }

  const serialized = params.toString();

  return serialized === "" ? "" : `?${serialized}`;
}

/** Pages needed for `total` rows; at least 1, so "Page 1 of 1" still renders. */
export function adminOrdersPageCount(total: number): number {
  return Math.max(1, Math.ceil(total / ADMIN_ORDERS_PAGE_SIZE));
}

/**
 * What the client is charged for an order, in GEL: the quoted `price`, the
 * service tier's `serviceLevelAdjustment` (stored beside `price`, not folded
 * into it — see the schema), the VAT stamped at booking (`vatAmount`) and the overtime settled at completion — the
 * vehicle waiting `overtimeFee` and, since pricing model v1, the
 * `helperOvertimeFee` (`src/lib/orders/completion.ts`). Both overtimes are
 * billed the same way: on top of the quoted total, after the fact.
 * Rounded to whole tetri so the binary dust of adding `Float` columns never
 * reaches the screen.
 *
 * `helperOvertimeFee` is optional only so a caller that has not selected it
 * yet still compiles; select it wherever a client's total is shown (it is 0 on
 * every pre-v1 order and on every job whose helpers stayed within the hour).
 */
export function adminOrderTotalGel(order: {
  price: number;
  serviceLevelAdjustment: number;
  /**
   * VAT on top of the subtotal (`Order.vatAmount`; 0 on a pre-VAT order).
   * Required, so a caller cannot forget to select it and under-report.
   */
  vatAmount: number;
  overtimeFee: number;
  helperOvertimeFee?: number;
}): number {
  const sum =
    order.price +
    order.serviceLevelAdjustment +
    order.vatAmount +
    order.overtimeFee +
    (order.helperOvertimeFee ?? 0);

  return Math.round(sum * 100) / 100;
}
