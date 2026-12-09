import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";

import { Link } from "@/i18n/navigation";
import {
  ORDER_MANAGEMENT_STATUS_KEYS,
  ADMIN_ORDER_STATUS_TONE,
  CHASSIS_TYPE_KEYS,
  CLIENT_ACCOUNT_TYPE_KEYS,
  ORDER_MANAGEMENT_PAYMENT_METHOD_KEYS,
  ORDER_MANAGEMENT_PAYMENT_STATUS_KEYS,
  formatGel,
} from "@/components/admin/orders/order-format";
import { serviceLevelLabel } from "@/components/orders-format";
import { helperLocationLabel } from "@/app/[locale]/checkout/checkout-format";
import { InvoiceActions } from "@/components/admin/orders/invoice-actions";
import {
  AdminCancelOrder,
  CreateRefund,
  RefundRowActions,
} from "@/components/admin/orders/order-staff-actions";
import { OrderPhotoGallery } from "@/components/order-photo-gallery";
import { OrderDocumentDownload } from "@/components/orders/order-document-download";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { hasAdminRole, requireSystemUser } from "@/lib/admin/auth";
import {
  adminDriverCompanyName,
  adminOrderContact,
  adminOrderMoney,
  adminPaymentAttempts,
  buildOrderLog,
  formatAdminDateTime,
} from "@/lib/admin/order-view";
import { vatPercent } from "@/lib/pricing-engine";
import { cargoCategoryLabel, cargoHandlingTagLabel } from "@/lib/cargo";
import { loadOrderPhotoViews } from "@/lib/order-photos/views";
import {
  MARK_INVOICE_PAID_ROLES,
  invoicePaymentState,
  invoiceResendRefusal,
  markInvoicePaidRefusal,
} from "@/lib/orders/invoice-rules";
import {
  ADMIN_CANCEL_ORDER_ROLES,
  isAdminCancellableStatus,
} from "@/lib/orders/admin-cancel-rules";
import {
  REFUND_ROLES,
  canChargeDriverForOrder,
  refundCaps,
} from "@/lib/orders/refund-rules";
import { stopInfoOf, stopInfoRows } from "@/lib/orders/stop-info";
import { prisma } from "@/lib/prisma";
import { vehicleTypeSpecLabel } from "@/lib/vehicle-type-spec-labels";
import { formatDriverZomoId } from "@/lib/zomo-id";

// Session + Prisma access can't be statically rendered.
export const dynamic = "force-dynamic";

/** Shown for a field that has no value. */
const DASH = "—";

/** Tone of a refund's status badge, over the `outline` variant. */
const REFUND_STATUS_TONE: Record<"PENDING" | "COMPLETED" | "CANCELLED", string> =
  {
    PENDING: "border-transparent bg-amber-100 text-amber-800",
    COMPLETED: "border-transparent bg-emerald-100 text-emerald-700",
    CANCELLED: "border-transparent bg-slate-100 text-slate-600",
  };

/**
 * One label/value row. With `always`, a missing value shows `—` (the owner's
 * fixed field lists); otherwise `null`/`undefined`/`""` renders nothing.
 */
function Field({
  label,
  value,
  always = false,
}: {
  label: string;
  value: React.ReactNode;
  always?: boolean;
}) {
  const empty = value === null || value === undefined || value === "";
  if (empty && !always) {
    return null;
  }

  return (
    <div className="grid grid-cols-[minmax(7rem,40%)_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{empty ? DASH : value}</dd>
    </div>
  );
}

/** A titled card holding a `<dl>` of `Field`s (or anything else). */
function Section({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`flex min-w-0 flex-col gap-2 rounded-xl border border-border p-4 ${className ?? ""}`}
    >
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** A titled table card; `empty` is shown as a single spanning row. */
function TableSection({
  title,
  headers,
  rows,
  empty,
}: {
  title: string;
  headers: string[];
  rows: React.ReactNode[][];
  empty: string;
}) {
  return (
    <Section title={title}>
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              {headers.map((header) => (
                <TableHead key={header}>{header}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={headers.length}
                  className="py-6 text-center text-muted-foreground"
                >
                  {empty}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((cells, rowIndex) => (
                <TableRow key={rowIndex} className="align-top">
                  {cells.map((cell, cellIndex) => (
                    <TableCell key={cellIndex} className="text-sm">
                      {cell === null || cell === undefined || cell === ""
                        ? DASH
                        : cell}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </Section>
  );
}

/**
 * `/admin/orders/[id]` — one order in full, for staff, in the owner's section
 * order: order info, amounts, contact, driver; then the route and cargo (with
 * photos); then the order row, refunds, payment attempts and the order log.
 *
 * Read-only, except for an **invoice order**'s two actions — "Mark invoice
 * paid" and "Resend invoice" (`InvoiceActions`) — and the super admin's
 * "Cancel order" and refunds (create / mark completed / void,
 * `order-staff-actions.tsx`), each its own admin endpoint with its own role
 * check and audit row. `?refund=new` opens the refund form (where a
 * cancellation of a paid order lands). The role gate is `../layout.tsx`;
 * that gate is also what makes it safe to sign the cargo photo URLs below,
 * since `loadOrderPhotoViews` leaves the access decision to its caller.
 *
 * Unlike the client's tracking page, an unknown id is a plain 404 — there is no
 * ownership to hide from staff who may read every order.
 */
export default async function AdminOrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const openRefundForm = (await searchParams).refund === "new";

  const order = await prisma.order.findUnique({
    where: { id },
    select: {
      id: true,
      reference: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      claimedAt: true,
      acceptedAt: true,
      cancelledAt: true,
      scheduledAt: true,
      pickupWindowStart: true,
      pickupWindowEnd: true,
      deliveryDeadline: true,
      inTransitAt: true,
      completedAt: true,
      waitingMinutes: true,
      pickupAddress: true,
      dropoffAddress: true,
      pickupContactName: true,
      pickupContactPhone: true,
      pickupContactDetails: true,
      pickupBuildingName: true,
      pickupEntrance: true,
      pickupComment: true,
      dropoffContactName: true,
      dropoffContactPhone: true,
      dropoffContactDetails: true,
      dropoffBuildingName: true,
      dropoffEntrance: true,
      dropoffComment: true,
      distanceKm: true,
      cargoCategory: true,
      bodyType: true,
      helperCount: true,
      pickupHelpers: true,
      pickupFloor: true,
      pickupCargoElevator: true,
      pickupPassengerElevator: true,
      pickupHelperMinutes: true,
      dropoffHelpers: true,
      dropoffFloor: true,
      dropoffCargoElevator: true,
      dropoffPassengerElevator: true,
      dropoffHelperMinutes: true,
      tripType: true,
      tariffVersion: true,
      description: true,
      serviceLevel: true,
      cargoWeightKg: true,
      cargoLengthM: true,
      cargoWidthM: true,
      cargoHeightM: true,
      packagingDescription: true,
      itemQuantity: true,
      handlingTags: true,
      // Lines with a furniture service booked, for the "Assembly" field.
      items: {
        where: { assemblyService: { not: null } },
        orderBy: { id: "asc" },
        select: {
          label: true,
          quantity: true,
          assemblyService: true,
          assemblyUnitPrice: true,
        },
      },
      // Money: every column `adminOrderMoney` reads.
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
      paymentMethodType: true,
      paymentType: true,
      companyId: true,
      driverClaimedAs: true,
      invoiceSentAt: true,
      purchaseOrderRef: true,
      receivedBy: true,
      vehicleTypeSpec: { select: { code: true, label: true } },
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
              phone: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      },
      driver: {
        select: {
          name: true,
          driverProfile: {
            select: {
              firstName: true,
              lastName: true,
              accountType: true,
              companyId: true,
              companyName: true,
              zomoNumber: true,
              company: { select: { companyName: true } },
            },
          },
        },
      },
      company: { select: { companyName: true } },
      vehicle: {
        select: {
          plateNumber: true,
          make: true,
          model: true,
          payloadKg: true,
          vehicleTypeSpec: {
            select: { code: true, label: true, maxPayloadKg: true },
          },
        },
      },
      // Frozen at trip start; the fallback for a vehicle since deleted.
      serviceSnapshot: {
        select: {
          lockedAt: true,
          vehicleMake: true,
          vehicleModel: true,
          vehiclePlate: true,
        },
      },
      savedCard: {
        select: { brand: true, last4: true, expMonth: true, expYear: true },
      },
      payment: {
        select: {
          id: true,
          status: true,
          provider: true,
          amount: true,
          createdAt: true,
          paidAt: true,
          gatewayConfirmedAt: true,
          gatewayName: true,
          gatewayReference: true,
          providerPaymentId: true,
          bankRrn: true,
          cardBrand: true,
          cardLast4: true,
        },
      },
      // The order log's sources.
      loadOffers: {
        select: {
          status: true,
          createdAt: true,
          expiresAt: true,
          respondedAt: true,
          driverProfile: {
            select: { accountType: true, companyId: true, zomoNumber: true },
          },
        },
      },
      rejections: {
        select: {
          createdAt: true,
          driverProfile: {
            select: { accountType: true, companyId: true, zomoNumber: true },
          },
          company: { select: { companyName: true } },
        },
      },
      photos: { select: { createdAt: true } },
      podPhotos: { select: { createdAt: true, takenAt: true } },
      walletEntries: {
        select: {
          type: true,
          amountTetri: true,
          createdAt: true,
          driverProfile: {
            select: { accountType: true, companyId: true, zomoNumber: true },
          },
        },
      },
      walletCreditHold: {
        select: { reason: true, amountTetri: true, createdAt: true },
      },
      refunds: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          reference: true,
          title: true,
          reason: true,
          amount: true,
          driverChargeAmount: true,
          status: true,
          createdAt: true,
          completedAt: true,
          driverProfile: {
            select: { accountType: true, companyId: true, zomoNumber: true },
          },
        },
      },
    },
  });

  if (!order) {
    notFound();
  }

  // Only after the order is known to exist; the role gate already ran.
  const [photos, audits] = await Promise.all([
    loadOrderPhotoViews(order.id),
    prisma.auditLog.findMany({
      where: { entityType: "Order", entityId: order.id },
      orderBy: { createdAt: "asc" },
      select: {
        action: true,
        metadata: true,
        createdAt: true,
        actor: { select: { email: true } },
      },
    }),
  ]);

  // Invoice orders: the payment state staff act on, and which of the two
  // actions this viewer gets (the endpoints re-check both).
  const invoiceState = invoicePaymentState(order);
  const isInvoice = invoiceState !== "NOT_INVOICE";
  const { systemUserProfile } = await requireSystemUser();
  // Not for a cancelled order (the endpoint refuses it too); any other status
  // is fine — a company may pay before delivery.
  const canMarkInvoicePaid =
    invoiceState === "AWAITING" &&
    markInvoicePaidRefusal(order) === null &&
    hasAdminRole(systemUserProfile, MARK_INVOICE_PAID_ROLES);
  const canResendInvoice = isInvoice && invoiceResendRefusal(order) === null;

  const t = await getTranslations("admin.orderManagement");
  const tOrders = await getTranslations("admin.adminOrders");
  const tShared = await getTranslations("common.shared");
  // Root-scoped: every label helper below takes full dotted keys.
  const tRoot = await getTranslations();
  const format = await getFormatter();

  const formatNumber = (value: number | null, unit: string): string | null =>
    value === null ? null : `${format.number(value)} ${unit}`;
  const percent = (fraction: number): string =>
    format.number(fraction, { style: "percent", maximumFractionDigits: 1 });

  const money = adminOrderMoney(order);
  const contact = adminOrderContact(order);

  // Staff cancel and refunds: super admins only (the endpoints re-check).
  const canCancelOrder =
    isAdminCancellableStatus(order.status) &&
    hasAdminRole(systemUserProfile, ADMIN_CANCEL_ORDER_ROLES);
  const canManageRefunds = hasAdminRole(systemUserProfile, REFUND_ROLES);
  const caps = refundCaps({
    paidAmount: money.paidAmount,
    totalDriverCost: money.totalDriverCost,
    refunds: order.refunds,
  });
  const canCreateRefund =
    canManageRefunds &&
    order.payment?.status === "PAID" &&
    caps.remainingTetri > 0;
  const chargeableDriver = order.driver?.driverProfile ?? null;
  const driverChargeable =
    chargeableDriver !== null &&
    canChargeDriverForOrder({ ...order, driver: chargeableDriver }) &&
    caps.remainingDriverChargeTetri > 0;
  const statusLabel = tRoot(ORDER_MANAGEMENT_STATUS_KEYS[order.status]);
  const typeLabel = tRoot(`admin.clientPaymentType.${order.paymentType}`);

  // Driver info.
  const driverProfile = order.driver?.driverProfile ?? null;
  const driverZomoId = driverProfile ? formatDriverZomoId(driverProfile) : null;
  const driverCompany = adminDriverCompanyName({
    orderCompanyName: order.company?.companyName ?? null,
    driver: driverProfile,
  });
  const vehicle = order.vehicle;
  const snapshot = order.serviceSnapshot;
  const car = vehicle
    ? `${vehicle.make} ${vehicle.model}`
    : [snapshot?.vehicleMake, snapshot?.vehicleModel]
        .filter(Boolean)
        .join(" ") || null;
  const payloadKg =
    vehicle?.payloadKg ?? vehicle?.vehicleTypeSpec.maxPayloadKg ?? null;
  const driverName = order.driver
    ? [driverProfile?.firstName, driverProfile?.lastName]
        .filter((part) => part?.trim())
        .join(" ") || order.driver.name
    : null;

  const attempts = adminPaymentAttempts(order);
  const log = buildOrderLog({
    order: {
      ...order,
      paidAmount: money.paidAmount,
      driverZomoId,
      companyName: order.company?.companyName ?? null,
    },
    payment: order.payment,
    offers: order.loadOffers.map((offer) => ({
      ...offer,
      driverZomoId: formatDriverZomoId(offer.driverProfile),
    })),
    rejections: order.rejections.map((rejection) => ({
      createdAt: rejection.createdAt,
      by: rejection.driverProfile
        ? formatDriverZomoId(rejection.driverProfile)
        : (rejection.company?.companyName ?? null),
    })),
    cargoPhotos: order.photos,
    podPhotos: order.podPhotos,
    walletEntries: order.walletEntries.map((entry) => ({
      ...entry,
      driverZomoId: formatDriverZomoId(entry.driverProfile),
    })),
    creditHold: order.walletCreditHold,
    serviceSnapshotLockedAt: snapshot?.lockedAt ?? null,
    audits: audits.map((audit) => ({
      action: audit.action,
      actor: audit.actor.email,
      metadata: audit.metadata,
      createdAt: audit.createdAt,
    })),
  });

  // Route/cargo details, kept from the previous page.
  const isV1 = order.tariffVersion !== null;
  const pickupWindow =
    order.pickupWindowStart && order.pickupWindowEnd
      ? `${formatAdminDateTime(order.pickupWindowStart)} – ${formatAdminDateTime(order.pickupWindowEnd)}`
      : formatAdminDateTime(order.pickupWindowStart ?? order.pickupWindowEnd);
  const stopHelpLabel = (
    help: {
      helpers: number;
      floor: number;
      cargoElevator: boolean;
      passengerElevator: boolean;
    },
    minutes: number | null,
  ): string =>
    [
      helperLocationLabel(help, tRoot),
      ...(minutes !== null
        ? [
            tOrders("helperMinutesWorked", {
              minutes: format.number(minutes),
            }),
          ]
        : []),
    ].join(" · ");
  const tStopInfo = (key: string, values?: Record<string, string | number>) =>
    tRoot(`common.stopInfo.${key}`, values);
  const stopInfoValue = (stop: "pickup" | "dropoff"): React.ReactNode => {
    const rows = stopInfoRows(stopInfoOf(order, stop), tStopInfo);
    return rows.length === 0 ? null : (
      <>
        {rows.map((row) => (
          <span
            key={row.key}
            className={row.multiline ? "block whitespace-pre-line" : "block"}
          >
            <span className="text-muted-foreground">{row.label}:</span>{" "}
            {row.value}
          </span>
        ))}
      </>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <Link
        href="/admin/orders"
        className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {tOrders("backToOrders")}
      </Link>

      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-semibold tracking-tight">
          {tOrders("orderTitle", { reference: order.reference })}
        </h1>
        <Badge
          variant="outline"
          className={ADMIN_ORDER_STATUS_TONE[order.status]}
        >
          {statusLabel}
        </Badge>
      </div>

      {/* The client's order-details PDF, as they would download it. */}
      <OrderDocumentDownload
        orderId={order.id}
        status={order.status}
        surface="admin"
      />

      <div className="grid gap-4 lg:grid-cols-2">
        {/* 1. Order info */}
        <Section title={t("orderInfo")}>
          <dl className="divide-y divide-border">
            <Field
              always
              label={t("startsAt")}
              value={formatAdminDateTime(order.createdAt)}
            />
            <Field always label={t("type")} value={typeLabel} />
            <Field always label={t("status")} value={statusLabel} />
            <Field always label={t("identifier")} value={order.reference} />
            <Field
              always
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
            <Field
              always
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
            {isInvoice ? (
              <>
                <Field
                  label={tOrders("invoicePayment")}
                  value={
                    invoiceState === "PAID" ? (
                      <Badge variant="secondary">
                        {tOrders("invoicePaid")}
                      </Badge>
                    ) : (
                      <Badge variant="outline">
                        {tOrders("awaitingInvoicePayment")}
                      </Badge>
                    )
                  }
                />
                <Field
                  label={tOrders("bankReference")}
                  value={order.payment?.providerPaymentId}
                />
                <Field
                  label={tOrders("invoiceSent")}
                  value={
                    formatAdminDateTime(order.invoiceSentAt) ??
                    tOrders("invoiceNotSent")
                  }
                />
              </>
            ) : null}
          </dl>
          {isInvoice ? (
            <InvoiceActions
              orderId={order.id}
              canMarkPaid={canMarkInvoicePaid}
              canResend={canResendInvoice}
            />
          ) : null}
          {canCancelOrder ? (
            <div className="pt-2">
              <AdminCancelOrder orderId={order.id} />
            </div>
          ) : null}
          {order.status === "CANCELLED" && canCreateRefund ? (
            <p className="pt-2 text-sm text-amber-800">
              {t("cancelledPaidNotice")}
            </p>
          ) : null}
        </Section>

        {/* 2. Amount info: what the client paid, then the driver cost. */}
        <Section title={t("amountInfo")}>
          <h3 className="text-sm font-medium text-muted-foreground">
            {t("clientPaid")}
          </h3>
          <dl className="divide-y divide-border tabular-nums">
            <Field
              always
              label={t("transportation")}
              value={formatGel(money.transportation)}
            />
            <Field always label={t("helper")} value={formatGel(money.helper)} />
            <Field
              always
              label={t("additionalService")}
              value={formatGel(money.additionalService)}
            />
            {money.surcharge > 0 ? (
              <Field
                label={t("prioritySurcharge")}
                value={formatGel(money.surcharge)}
              />
            ) : null}
            <Field
              always
              label={t("discount")}
              value={
                money.discount > 0
                  ? `−${formatGel(money.discount)}`
                  : formatGel(0)
              }
            />
            {money.overtime > 0 ? (
              <Field
                label={t("overtimeHistoric")}
                value={formatGel(money.overtime)}
              />
            ) : null}
            <Field
              always
              label={t("zomoFee")}
              value={`${formatGel(money.feeAmount)} (${percent(money.commissionRate)})`}
            />
            <Field
              always
              label={t("vat")}
              value={`${formatGel(money.vatAmount)} (${vatPercent(money.vatRate)}%)`}
            />
            <Field
              always
              label={t("totalPaid")}
              value={
                <span className="font-semibold">
                  {formatGel(money.paidAmount)}
                </span>
              }
            />
          </dl>
          <h3 className="pt-3 text-sm font-medium text-muted-foreground">
            {t("driverSide")}
          </h3>
          <dl className="divide-y divide-border tabular-nums">
            <Field
              always
              label={t("driverTransportPayout")}
              value={formatGel(money.driverTransport)}
            />
            <Field
              always
              label={t("driverHelperPayout")}
              value={
                money.driverHelper === null
                  ? t("notStoredSeparately")
                  : formatGel(money.driverHelper)
              }
            />
            <Field
              always
              label={t("driverAdditionalServicePayout")}
              value={
                money.driverAdditionalService === null
                  ? t("notStoredSeparately")
                  : formatGel(money.driverAdditionalService)
              }
            />
            {money.driverOvertime > 0 ? (
              <Field
                label={t("overtimeHistoric")}
                value={formatGel(money.driverOvertime)}
              />
            ) : null}
            <Field
              always
              label={t("totalDriverCost")}
              value={
                <span className="font-semibold">
                  {formatGel(money.totalDriverCost)}
                </span>
              }
            />
          </dl>
        </Section>

        {/* 3. Contact info */}
        <Section title={t("contactInfo")}>
          <dl className="divide-y divide-border">
            <Field
              always
              label={t("clientId")}
              value={
                contact.isGuest ? (
                  [t("notAuthorized"), contact.zomoId]
                    .filter(Boolean)
                    .join(" · ")
                ) : contact.zomoId ? (
                  <span className="font-mono">{contact.zomoId}</span>
                ) : null
              }
            />
            <Field
              always
              label={t("nameSurname")}
              value={[contact.firstName, contact.lastName]
                .filter(Boolean)
                .join(" ")}
            />
            <Field
              always
              label={t("email")}
              value={
                contact.email ? (
                  <a
                    href={`mailto:${contact.email}`}
                    className="underline-offset-4 hover:underline"
                  >
                    {contact.email}
                  </a>
                ) : null
              }
            />
            <Field always label={t("phone")} value={contact.phone} />
            <Field
              label={tOrders("accountType")}
              value={
                order.client?.clientProfile
                  ? tRoot(
                      CLIENT_ACCOUNT_TYPE_KEYS[
                        order.client.clientProfile.accountType
                      ],
                    )
                  : null
              }
            />
            <Field
              label={tOrders("purchaseOrderRef")}
              value={order.purchaseOrderRef}
            />
          </dl>
        </Section>

        {/* 4. Driver info */}
        <Section title={t("driverInfo")}>
          {order.driver || vehicle || order.company ? (
            <dl className="divide-y divide-border">
              <Field
                always
                label={t("driverId")}
                value={
                  driverZomoId ? (
                    <span className="font-mono">{driverZomoId}</span>
                  ) : null
                }
              />
              <Field label={tShared("driver")} value={driverName} />
              <Field
                always
                label={t("businessDriverCompany")}
                value={driverCompany}
              />
              <Field always label={t("car")} value={car} />
              <Field
                always
                label={t("licencePlate")}
                value={vehicle?.plateNumber ?? snapshot?.vehiclePlate}
              />
              <Field
                always
                label={t("carType")}
                value={
                  vehicle
                    ? vehicleTypeSpecLabel(
                        vehicle.vehicleTypeSpec.code,
                        vehicle.vehicleTypeSpec.label,
                        tRoot,
                      )
                    : null
                }
              />
              <Field
                always
                label={t("payloadKg")}
                value={payloadKg === null ? null : format.number(payloadKg)}
              />
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">{t("noDriver")}</p>
          )}
        </Section>

        {/* Kept from the previous page: route and cargo (with photos). */}
        <Section title={tShared("route")}>
          <dl className="divide-y divide-border">
            <Field label={tShared("pickup")} value={order.pickupAddress} />
            <Field label={tShared("dropoff")} value={order.dropoffAddress} />
            <Field
              label={tOrders("distance")}
              value={formatNumber(order.distanceKm, tOrders("kmUnit"))}
            />
            <Field
              label={tRoot("admin.adminPricing.simTripType")}
              value={
                order.tripType
                  ? tRoot(`admin.adminPricing.tripTypes.${order.tripType}`)
                  : null
              }
            />
            <Field
              label={tShared("scheduled")}
              value={formatAdminDateTime(order.scheduledAt)}
            />
            <Field label={tOrders("pickupWindow")} value={pickupWindow} />
            <Field
              label={tOrders("deliveryDeadline")}
              value={formatAdminDateTime(order.deliveryDeadline)}
            />
            <Field
              label={tOrders("inTransitSince")}
              value={formatAdminDateTime(order.inTransitAt)}
            />
            <Field label={tOrders("receivedBy")} value={order.receivedBy} />
            <Field
              label={tOrders("pickupContact")}
              value={[order.pickupContactName, order.pickupContactPhone]
                .filter(Boolean)
                .join(" · ")}
            />
            <Field
              label={tOrders("pickupDetails")}
              value={stopInfoValue("pickup")}
            />
            <Field
              label={tOrders("dropoffContact")}
              value={[order.dropoffContactName, order.dropoffContactPhone]
                .filter(Boolean)
                .join(" · ")}
            />
            <Field
              label={tOrders("dropoffDetails")}
              value={stopInfoValue("dropoff")}
            />
          </dl>
        </Section>

        <Section title={tShared("cargo")}>
          <dl className="divide-y divide-border">
            <Field
              label={tOrders("category")}
              value={cargoCategoryLabel(order.cargoCategory, tRoot)}
            />
            <Field
              label={tShared("bodyType")}
              value={
                order.bodyType ? tRoot(CHASSIS_TYPE_KEYS[order.bodyType]) : null
              }
            />
            <Field
              label={tOrders("vehicleType")}
              value={vehicleTypeSpecLabel(
                order.vehicleTypeSpec.code,
                order.vehicleTypeSpec.label,
                tRoot,
              )}
            />
            {isV1 ? (
              <>
                <Field
                  label={tRoot("checkout.checkout.helpersAtPickup")}
                  value={stopHelpLabel(
                    {
                      helpers: order.pickupHelpers,
                      floor: order.pickupFloor,
                      cargoElevator: order.pickupCargoElevator,
                      passengerElevator: order.pickupPassengerElevator,
                    },
                    order.pickupHelperMinutes,
                  )}
                />
                <Field
                  label={tRoot("checkout.checkout.helpersAtDropoff")}
                  value={stopHelpLabel(
                    {
                      helpers: order.dropoffHelpers,
                      floor: order.dropoffFloor,
                      cargoElevator: order.dropoffCargoElevator,
                      passengerElevator: order.dropoffPassengerElevator,
                    },
                    order.dropoffHelperMinutes,
                  )}
                />
              </>
            ) : (
              <Field
                label={tShared("helpers")}
                value={String(order.helperCount)}
              />
            )}
            <Field
              label={tShared("serviceLevel")}
              value={serviceLevelLabel(order.serviceLevel, tRoot)}
            />
            <Field
              label={tOrders("weight")}
              value={formatNumber(order.cargoWeightKg, tOrders("kgUnit"))}
            />
            <Field
              label={tShared("length")}
              value={formatNumber(order.cargoLengthM, tOrders("metreUnit"))}
            />
            <Field
              label={tShared("width")}
              value={formatNumber(order.cargoWidthM, tOrders("metreUnit"))}
            />
            <Field
              label={tShared("height")}
              value={formatNumber(order.cargoHeightM, tOrders("metreUnit"))}
            />
            <Field
              label={tOrders("packaging")}
              value={order.packagingDescription}
            />
            <Field label={tOrders("itemQuantity")} value={order.itemQuantity} />
            {order.items.length > 0 ? (
              <Field
                label={tOrders("assemblyServices")}
                value={order.items.map((item, index) => (
                  <span key={index} className="block">
                    {`${item.label} × ${format.number(item.quantity)} — ${
                      item.assemblyService
                        ? tShared(`assemblyKind.${item.assemblyService}`)
                        : ""
                    }${
                      item.assemblyUnitPrice !== null
                        ? ` (${formatGel(item.assemblyUnitPrice)})`
                        : ""
                    }`}
                  </span>
                ))}
              />
            ) : null}
            <Field
              label={tOrders("handling")}
              value={order.handlingTags
                .map((tag) => cargoHandlingTagLabel(tag, tRoot))
                .join(", ")}
            />
            <Field
              label={tOrders("description")}
              value={
                order.description ? (
                  <span className="whitespace-pre-line">
                    {order.description}
                  </span>
                ) : null
              }
            />
          </dl>
          <OrderPhotoGallery
            photos={photos}
            className="pt-2"
            headingLevel="h3"
            headingClassName="text-sm font-medium text-muted-foreground"
          />
        </Section>
      </div>

      {/* 5. The order itself, as a row. */}
      <TableSection
        title={t("orderRow")}
        headers={[
          t("identifier"),
          t("status"),
          t("createdAt"),
          t("claimedAt"),
          t("acceptedAt"),
          t("completedAt"),
          t("cancelledAt"),
        ]}
        rows={[
          [
            order.reference,
            statusLabel,
            formatAdminDateTime(order.createdAt),
            formatAdminDateTime(order.claimedAt),
            formatAdminDateTime(order.acceptedAt),
            formatAdminDateTime(order.completedAt),
            formatAdminDateTime(order.cancelledAt),
          ],
        ]}
        empty=""
      />

      {/* 6. Refunds, recorded by hand (`Refund`); super admins act on them. */}
      <div id="refunds" className="flex flex-col gap-3">
        <TableSection
          title={t("refund")}
          headers={[
            t("title"),
            t("identifier"),
            t("amount"),
            t("driverCharge"),
            t("driverId"),
            t("status"),
            t("createdAt"),
            t("completedAt"),
            ...(canManageRefunds ? [t("actions")] : []),
          ]}
          rows={order.refunds.map((refund) => [
            <span key="title" className="block max-w-64">
              <span className="block font-medium">{refund.title}</span>
              <span className="block text-xs whitespace-pre-line text-muted-foreground">
                {refund.reason}
              </span>
            </span>,
            <span key="ref" className="font-mono text-xs">
              {refund.reference}
            </span>,
            <span key="amount" className="tabular-nums">
              {formatGel(refund.amount)}
            </span>,
            refund.driverChargeAmount === null ? null : (
              <span key="charge" className="tabular-nums">
                {formatGel(refund.driverChargeAmount)}
              </span>
            ),
            refund.driverProfile ? (
              <span key="driver" className="font-mono text-xs">
                {formatDriverZomoId(refund.driverProfile)}
              </span>
            ) : null,
            <Badge
              key="status"
              variant="outline"
              className={REFUND_STATUS_TONE[refund.status]}
            >
              {t(`refundStatus.${refund.status.toLowerCase()}`)}
            </Badge>,
            formatAdminDateTime(refund.createdAt),
            formatAdminDateTime(refund.completedAt),
            ...(canManageRefunds
              ? [
                  refund.status === "PENDING" ? (
                    <RefundRowActions
                      key="actions"
                      orderId={order.id}
                      refundId={refund.id}
                      reference={refund.reference}
                    />
                  ) : null,
                ]
              : []),
          ])}
          empty={t("noRefunds")}
        />
        {canCreateRefund ? (
          <CreateRefund
            // Remounted when `?refund=new` arrives after a client-side
            // cancel, so the form opens.
            key={openRefundForm ? "open" : "closed"}
            orderId={order.id}
            initiallyOpen={openRefundForm}
            remainingLabel={formatGel(caps.remainingTetri / 100)}
            driverChargeMaxLabel={
              driverChargeable
                ? formatGel(caps.remainingDriverChargeTetri / 100)
                : null
            }
          />
        ) : null}
      </div>

      {/* 7. Payment attempts */}
      <TableSection
        title={t("paymentAttempts")}
        headers={[
          t("identifier"),
          t("isSuccessful"),
          t("cardNumber"),
          t("cardType"),
          t("paymentProviderId"),
          t("externalId"),
          t("bankRrn"),
          t("cardExpiresAt"),
        ]}
        rows={attempts.map((attempt) => [
          <span key="id" className="font-mono text-xs">
            {attempt.identifier}
          </span>,
          attempt.isSuccessful === null
            ? t("pending")
            : attempt.isSuccessful
              ? t("yes")
              : t("no"),
          attempt.cardNumber,
          attempt.cardType === "saved"
            ? t("savedCard")
            : attempt.cardType === "oneOff"
              ? t("oneOffCard")
              : null,
          attempt.providerId,
          attempt.externalId,
          attempt.bankRrn,
          attempt.cardExpiresAt,
        ])}
        empty={t("noPaymentAttempts")}
      />

      {/* 8. Order log */}
      <TableSection
        title={t("orderLog")}
        headers={[t("actionType"), t("occurredAt"), t("parsedPayload")]}
        rows={log.map((entry) => [
          <span key="type" className="font-mono text-xs">
            {entry.type}
          </span>,
          <span key="at" className="whitespace-nowrap">
            {formatAdminDateTime(entry.at)}
          </span>,
          entry.payload.length === 0 ? null : (
            <dl key="payload" className="text-xs">
              {entry.payload.map(([key, value], index) => (
                <div key={index} className="flex gap-1.5">
                  <dt className="text-muted-foreground">{key}:</dt>
                  <dd className="min-w-0 break-all">{value}</dd>
                </div>
              ))}
            </dl>
          ),
        ])}
        empty={t("noLogs")}
      />
    </div>
  );
}
