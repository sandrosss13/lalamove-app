import { getTranslations } from "next-intl/server";

import { Link } from "@/i18n/navigation";
import { localeHref } from "@/i18n/server";
import { adminNavSection } from "@/components/admin/admin-nav";
import {
  ORDER_MANAGEMENT_STATUS_KEYS,
  ADMIN_ORDER_STATUS_TONE,
  ORDER_MANAGEMENT_PAYMENT_METHOD_KEYS,
  ORDER_MANAGEMENT_PAYMENT_STATUS_KEYS,
  formatGel,
} from "@/components/admin/orders/order-format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  adminOrderContact,
  adminOrderMoney,
  formatAdminDateTime,
} from "@/lib/admin/order-view";
import {
  ADMIN_ORDER_FILTER_PARAMS as P,
  ADMIN_ORDER_PAYMENT_METHODS,
  ADMIN_ORDER_PAYMENT_STATUSES,
  ADMIN_ORDER_STATUSES,
  ADMIN_ORDER_TYPES,
  ADMIN_ORDERS_MAX_FIELD_LENGTH,
  ADMIN_ORDERS_MAX_QUERY_LENGTH,
  ADMIN_ORDERS_PAGE_SIZE,
  adminOrdersPageCount,
  adminOrdersQueryString,
  buildAdminOrderWhere,
  hasAdminOrderFilters,
  parseAdminOrderFilters,
} from "@/lib/admin/orders-filters";
import { refundTotals } from "@/lib/orders/refund-rules";
import { prisma } from "@/lib/prisma";
import { cn } from "@/lib/utils";

// Session + Prisma access can't be statically rendered.
export const dynamic = "force-dynamic";

/** Columns in the table, so the full-width empty row can span all of them. */
const COLUMN_COUNT = 7;

/**
 * Native `<select>` styled to sit beside the shadcn `Input`. Native rather than
 * the Radix `Select` because the filter is a plain GET form: a native control
 * submits its own value with no client JavaScript at all.
 */
const SELECT_CLASSES =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

/** A labelled filter control in the filter grid. */
function FilterField({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}

/** A `Label: value` line inside a stacked cell; `—` for a missing value. */
function Line({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  const empty = value === null || value === undefined || value === "";
  return (
    <span
      className="block truncate"
      title={typeof value === "string" ? value : undefined}
    >
      <span className="text-muted-foreground">{label}:</span>{" "}
      <span className={cn(mono && !empty && "font-mono")}>
        {empty ? "—" : value}
      </span>
    </span>
  );
}

/**
 * `/admin/orders` — Orders management: every order on the platform, newest
 * first, with the owner's filter set (all combinable, all in the URL).
 *
 * A server component querying Prisma directly, with all state in the URL:
 * the filter is a GET form, pagination is plain links, so a filtered page is
 * shareable and the back button works without any client code.
 *
 * The role gate lives in `./layout.tsx`. The page is read-only, so there is no
 * mutation here to re-check. Admin labels are English in both locales (the
 * owner's decision); dates are Tbilisi time, `dd/MM/yyyy HH:mm`.
 */
export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const filters = parseAdminOrderFilters(await searchParams);
  const where = buildAdminOrderWhere(filters);

  const [total, orders] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (filters.page - 1) * ADMIN_ORDERS_PAGE_SIZE,
      take: ADMIN_ORDERS_PAGE_SIZE,
      select: {
        id: true,
        reference: true,
        createdAt: true,
        completedAt: true,
        status: true,
        paymentType: true,
        paymentMethodType: true,
        price: true,
        serviceLevelAdjustment: true,
        vatRate: true,
        vatAmount: true,
        overtimeFee: true,
        helperOvertimeFee: true,
        transportFare: true,
        helperFee: true,
        assemblyFee: true,
        commissionRate: true,
        driverPayout: true,
        overtimeDriverPayout: true,
        helperPayout: true,
        assemblyPayout: true,
        guestFirstName: true,
        guestLastName: true,
        guestEmail: true,
        guestPhone: true,
        guestClient: { select: { zomoNumber: true, phone: true } },
        client: {
          select: {
            name: true,
            email: true,
            phoneNumber: true,
            clientProfile: {
              select: {
                accountType: true,
                zomoNumber: true,
                firstName: true,
                lastName: true,
                phone: true,
              },
            },
          },
        },
        payment: {
          select: {
            status: true,
            providerPaymentId: true,
            gatewayReference: true,
          },
        },
        // The Price column's "Refunded" / "Refund pending" lines.
        refunds: {
          where: { status: { not: "CANCELLED" } },
          select: { status: true, amount: true, driverChargeAmount: true },
        },
      },
    }),
  ]);

  const pageCount = adminOrdersPageCount(total);
  const t = await getTranslations("admin.orderManagement");
  const tOrders = await getTranslations("admin.adminOrders");
  const tShared = await getTranslations("common.shared");
  // Root-scoped: the nav label and the status keys are full dotted paths.
  const tRoot = await getTranslations();
  const formAction = await localeHref("/admin/orders");
  const hasFilters = hasAdminOrderFilters(filters);

  const pageHref = (page: number): string =>
    `/admin/orders${adminOrdersQueryString({ ...filters, page })}`;

  const textInput = (
    key: "reference" | "contact" | "externalId" | "bankRrn" | "driverId",
    label: string,
    placeholder?: string,
  ) => (
    <FilterField label={label} htmlFor={`f-${P[key]}`}>
      <Input
        id={`f-${P[key]}`}
        name={P[key]}
        defaultValue={filters[key]}
        maxLength={ADMIN_ORDERS_MAX_FIELD_LENGTH}
        placeholder={placeholder}
        className="h-8"
      />
    </FilterField>
  );

  const dateInput = (
    key: "createdFrom" | "createdTo" | "completedFrom" | "completedTo",
    label: string,
  ) => (
    <FilterField label={label} htmlFor={`f-${P[key]}`}>
      <Input
        id={`f-${P[key]}`}
        type="datetime-local"
        name={P[key]}
        // A bare date from a hand-typed URL shows as that day's midnight.
        defaultValue={
          filters[key] && !filters[key].includes("T")
            ? `${filters[key]}T00:00`
            : filters[key]
        }
        className="h-8"
      />
    </FilterField>
  );

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-lg font-semibold tracking-tight">
        {tRoot(adminNavSection("orders").labelKey)}
      </h1>

      <form
        action={formAction}
        method="get"
        role="search"
        aria-label={t("filters")}
        className="flex flex-col gap-3 rounded-xl border border-border p-4"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
          {dateInput("createdFrom", t("startsAtFrom"))}
          {dateInput("createdTo", t("startsAtTo"))}
          {dateInput("completedFrom", t("endsAtFrom"))}
          {dateInput("completedTo", t("endsAtTo"))}
          <FilterField label={t("notAuthorized")} htmlFor={`f-${P.guest}`}>
            <select
              id={`f-${P.guest}`}
              name={P.guest}
              defaultValue={filters.guest ?? ""}
              className={SELECT_CLASSES}
            >
              <option value="">{t("all")}</option>
              <option value="yes">{t("yes")}</option>
              <option value="no">{t("no")}</option>
            </select>
          </FilterField>
          {textInput("reference", t("identifier"), "GE-48210")}
          <FilterField label={t("type")} htmlFor={`f-${P.type}`}>
            <select
              id={`f-${P.type}`}
              name={P.type}
              defaultValue={filters.type ?? ""}
              className={SELECT_CLASSES}
            >
              <option value="">{t("all")}</option>
              {ADMIN_ORDER_TYPES.map((type) => (
                <option key={type} value={type}>
                  {tRoot(`admin.clientPaymentType.${type}`)}
                </option>
              ))}
            </select>
          </FilterField>
          <FilterField label={t("status")} htmlFor={`f-${P.status}`}>
            <select
              id={`f-${P.status}`}
              name={P.status}
              defaultValue={filters.status ?? ""}
              className={SELECT_CLASSES}
            >
              <option value="">{t("all")}</option>
              {ADMIN_ORDER_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {tRoot(ORDER_MANAGEMENT_STATUS_KEYS[status])}
                </option>
              ))}
            </select>
          </FilterField>
          {textInput("contact", t("contactInfo"), t("contactPlaceholder"))}
          {textInput("externalId", t("externalId"))}
          {textInput("bankRrn", t("bankRrn"))}
          {textInput("driverId", t("driverId"), "ZI-100003")}
          <FilterField
            label={t("paymentType")}
            htmlFor={`f-${P.paymentMethod}`}
          >
            <select
              id={`f-${P.paymentMethod}`}
              name={P.paymentMethod}
              defaultValue={filters.paymentMethod ?? ""}
              className={SELECT_CLASSES}
            >
              <option value="">{t("all")}</option>
              {ADMIN_ORDER_PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {tRoot(ORDER_MANAGEMENT_PAYMENT_METHOD_KEYS[method])}
                </option>
              ))}
            </select>
          </FilterField>
          <FilterField
            label={t("paymentStatus")}
            htmlFor={`f-${P.paymentStatus}`}
          >
            <select
              id={`f-${P.paymentStatus}`}
              name={P.paymentStatus}
              defaultValue={filters.paymentStatus ?? ""}
              className={SELECT_CLASSES}
            >
              <option value="">{t("all")}</option>
              {ADMIN_ORDER_PAYMENT_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {tRoot(ORDER_MANAGEMENT_PAYMENT_STATUS_KEYS[status])}
                </option>
              ))}
            </select>
          </FilterField>
          <FilterField label={t("search")} htmlFor={`f-${P.query}`}>
            <Input
              id={`f-${P.query}`}
              type="search"
              name={P.query}
              defaultValue={filters.query}
              maxLength={ADMIN_ORDERS_MAX_QUERY_LENGTH}
              placeholder={tOrders("searchPlaceholder")}
              className="h-8"
            />
          </FilterField>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button type="submit" size="sm">
              {t("apply")}
            </Button>
            {hasFilters ? (
              <Button asChild variant="ghost" size="sm">
                <Link href="/admin/orders">{t("clear")}</Link>
              </Button>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">
            {tOrders("orderCount", { count: total })}
          </p>
        </div>
      </form>

      <div className="overflow-x-auto rounded-xl border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("actions")}</TableHead>
              <TableHead>{t("identifier")}</TableHead>
              <TableHead>{t("typeStatusCreated")}</TableHead>
              <TableHead>{t("contactInfo")}</TableHead>
              <TableHead>{t("price")}</TableHead>
              <TableHead>{t("payment")}</TableHead>
              <TableHead>{t("completedAt")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={COLUMN_COUNT}
                  className="py-10 text-center text-muted-foreground"
                >
                  {hasFilters
                    ? tOrders("noOrdersMatch")
                    : tOrders("noOrdersYet")}
                </TableCell>
              </TableRow>
            ) : (
              orders.map((order) => {
                const contact = adminOrderContact(order);
                const money = adminOrderMoney(order);
                const refunds = refundTotals(order.refunds);
                const externalId =
                  [
                    order.payment?.providerPaymentId,
                    order.payment?.gatewayReference,
                  ]
                    .filter(
                      (value, index, all): value is string =>
                        Boolean(value) && all.indexOf(value) === index,
                    )
                    .join(" · ") || null;

                return (
                  <TableRow key={order.id} className="align-top">
                    <TableCell>
                      <Button asChild variant="outline" size="sm">
                        <Link href={`/admin/orders/${order.id}`}>
                          {t("details")}
                        </Link>
                      </Button>
                    </TableCell>
                    <TableCell className="font-medium whitespace-nowrap">
                      {order.reference}
                    </TableCell>
                    <TableCell className="text-xs">
                      <Line
                        label={t("type")}
                        value={tRoot(
                          `admin.clientPaymentType.${order.paymentType}`,
                        )}
                      />
                      <span className="block">
                        <span className="text-muted-foreground">
                          {t("status")}:
                        </span>{" "}
                        <Badge
                          variant="outline"
                          className={ADMIN_ORDER_STATUS_TONE[order.status]}
                        >
                          {tRoot(ORDER_MANAGEMENT_STATUS_KEYS[order.status])}
                        </Badge>
                      </span>
                      <Line
                        label={t("createdAt")}
                        value={formatAdminDateTime(order.createdAt)}
                      />
                    </TableCell>
                    <TableCell className="max-w-64 text-xs">
                      <Line
                        label={t("clientId")}
                        value={
                          contact.isGuest
                            ? [t("notAuthorized"), contact.zomoId]
                                .filter(Boolean)
                                .join(" · ")
                            : contact.zomoId
                        }
                        mono={!contact.isGuest}
                      />
                      <Line label={t("firstName")} value={contact.firstName} />
                      <Line label={t("lastName")} value={contact.lastName} />
                      <Line label={t("email")} value={contact.email} />
                      <Line label={t("tel")} value={contact.phone} />
                    </TableCell>
                    <TableCell className="text-xs whitespace-nowrap tabular-nums">
                      <Line
                        label={t("paidAmount")}
                        value={formatGel(money.paidAmount)}
                      />
                      <Line
                        label={t("discount")}
                        value={formatGel(money.discount)}
                      />
                      <Line
                        label={t("feeAmount")}
                        value={formatGel(money.feeAmount)}
                      />
                      <Line
                        label={t("driverCost")}
                        value={formatGel(money.totalDriverCost)}
                      />
                      {refunds.refunded > 0 ? (
                        <Line
                          label={t("refunded")}
                          value={formatGel(refunds.refunded)}
                        />
                      ) : null}
                      {refunds.pending > 0 ? (
                        <Line
                          label={t("refundPending")}
                          value={formatGel(refunds.pending)}
                        />
                      ) : null}
                    </TableCell>
                    <TableCell className="max-w-56 text-xs">
                      <Line
                        label={t("paymentStatus")}
                        value={
                          order.payment
                            ? tRoot(
                                ORDER_MANAGEMENT_PAYMENT_STATUS_KEYS[
                                  order.payment.status
                                ],
                              )
                            : t("noPayment")
                        }
                      />
                      <Line label={t("externalId")} value={externalId} mono />
                      <Line
                        label={t("paymentType")}
                        value={
                          order.paymentMethodType
                            ? tRoot(
                                ORDER_MANAGEMENT_PAYMENT_METHOD_KEYS[
                                  order.paymentMethodType
                                ],
                              )
                            : null
                        }
                      />
                    </TableCell>
                    <TableCell className="text-xs whitespace-nowrap">
                      {formatAdminDateTime(order.completedAt) ?? "—"}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {pageCount > 1 ? (
        <nav
          aria-label={tOrders("pagination")}
          className="flex items-center justify-end gap-3"
        >
          <span className="text-sm text-muted-foreground">
            {tShared("pageOf", {
              page: Math.min(filters.page, pageCount),
              pageCount,
            })}
          </span>
          <PageLink
            // Clamped so a hand-typed `?page=99` past the end steps back onto
            // the last real page rather than to 98.
            href={pageHref(Math.min(filters.page - 1, pageCount))}
            disabled={filters.page <= 1}
            label={tShared("previous")}
          />
          <PageLink
            href={pageHref(filters.page + 1)}
            disabled={filters.page >= pageCount}
            label={tShared("next")}
          />
        </nav>
      ) : null}
    </div>
  );
}

/**
 * A previous/next control. A disabled one is a real disabled `<button>` rather
 * than a link with `aria-disabled`, so it is neither focusable nor followable.
 */
function PageLink({
  href,
  disabled,
  label,
}: {
  href: string;
  disabled: boolean;
  label: string;
}) {
  if (disabled) {
    return (
      <Button variant="outline" size="sm" disabled>
        {label}
      </Button>
    );
  }

  return (
    <Button asChild variant="outline" size="sm">
      <Link href={href}>{label}</Link>
    </Button>
  );
}
