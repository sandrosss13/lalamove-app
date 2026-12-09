import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";

import { Link } from "@/i18n/navigation";
import {
  ADMIN_ORDER_DATE_TIME_FORMAT,
  ADMIN_ORDER_STATUS_KEYS,
  ADMIN_ORDER_STATUS_TONE,
  CHASSIS_TYPE_KEYS,
  CLIENT_ACCOUNT_TYPE_KEYS,
  PAYMENT_METHOD_TYPE_KEYS,
  PAYMENT_STATUS_KEYS,
  formatGel,
} from "@/components/admin/orders/order-format";
import { serviceLevelLabel } from "@/components/orders-format";
import { helperLocationLabel } from "@/app/[locale]/checkout/checkout-format";
import { InvoiceActions } from "@/components/admin/orders/invoice-actions";
import { OrderPhotoGallery } from "@/components/order-photo-gallery";
import { OrderDocumentDownload } from "@/components/orders/order-document-download";
import { Badge } from "@/components/ui/badge";
import { adminOrderTotalGel } from "@/lib/admin/orders-filters";
import { hasAdminRole, requireSystemUser } from "@/lib/admin/auth";
import { orderSubtotal, vatPercent } from "@/lib/pricing-engine";
import { cargoCategoryLabel, cargoHandlingTagLabel } from "@/lib/cargo";
import { loadOrderPhotoViews } from "@/lib/order-photos/views";
import {
  ORDER_GUEST_CONTACT_SELECT,
  orderClientDisplay,
} from "@/lib/orders/order-client-display";
import {
  MARK_INVOICE_PAID_ROLES,
  invoicePaymentState,
  invoiceResendRefusal,
} from "@/lib/orders/invoice-rules";
import { stopInfoOf, stopInfoRows } from "@/lib/orders/stop-info";
import { displayEmail } from "@/lib/phone-placeholder-email";
import { prisma } from "@/lib/prisma";
import { vehicleTypeSpecLabel } from "@/lib/vehicle-type-spec-labels";
import {
  formatClientZomoId,
  formatDriverZomoId,
  formatGuestZomoId,
} from "@/lib/zomo-id";

// Session + Prisma access can't be statically rendered.
export const dynamic = "force-dynamic";

/** One label/value row. `null`/`undefined`/`""` renders nothing at all. */
function Field({ label, value }: { label: string; value: React.ReactNode }) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  return (
    <div className="grid grid-cols-[minmax(7rem,40%)_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </div>
  );
}

/** A titled card holding a `<dl>` of `Field`s (or anything else). */
function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-border p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** A person's full name off a profile, or null when it carries neither part. */
function joinName(
  firstName: string | null | undefined,
  lastName: string | null | undefined,
): string | null {
  const name = [firstName, lastName]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(" ");

  return name === "" ? null : name;
}

/**
 * `/admin/orders/[id]` — one order in full, for staff: who placed it, where it
 * goes, what is being carried (photos included), who is carrying it and what
 * it costs.
 *
 * Read-only, except for an **invoice order**'s two actions — "Mark invoice
 * paid" and "Resend invoice" (`InvoiceActions`), each its own admin endpoint
 * with its own role check and audit row. The role gate is `../layout.tsx`; that gate is also what makes it
 * safe to sign the cargo photo URLs below, since `loadOrderPhotoViews` leaves
 * the access decision to its caller.
 *
 * Unlike the client's tracking page, an unknown id is a plain 404 — there is no
 * ownership to hide from staff who may read every order.
 */
export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const order = await prisma.order.findUnique({
    where: { id },
    select: {
      id: true,
      reference: true,
      status: true,
      createdAt: true,
      scheduledAt: true,
      pickupWindowStart: true,
      pickupWindowEnd: true,
      deliveryDeadline: true,
      inTransitAt: true,
      completedAt: true,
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
      // Pricing model v1: the work at each stop, and the helper minutes
      // actually reported at completion (null until then).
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
      baseFare: true,
      distanceFare: true,
      timeFare: true,
      helperFee: true,
      overtimeFee: true,
      // Pricing model v1's itemisation; 0/null on a pre-v1 order.
      returnFare: true,
      returnAllowance: true,
      transportFare: true,
      pickupHelperFee: true,
      dropoffHelperFee: true,
      helperOvertimeFee: true,
      assemblyFee: true,
      // VAT on top of the client's subtotal; 0 on a pre-VAT order.
      vatRate: true,
      vatAmount: true,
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
      price: true,
      serviceLevelAdjustment: true,
      commissionRate: true,
      driverPayout: true,
      overtimeDriverPayout: true,
      paymentMethodType: true,
      // Regular or Invoice (snapshotted at booking), and when the invoice
      // email was last accepted by the provider.
      paymentType: true,
      invoiceSentAt: true,
      purchaseOrderRef: true,
      receivedBy: true,
      vehicleTypeSpec: { select: { code: true, label: true } },
      ...ORDER_GUEST_CONTACT_SELECT,
      // A guest's `GC-…` Zomo ID; null on an account order, and on a guest
      // order not yet paid (the guest row is created with the payment).
      guestClient: { select: { zomoNumber: true } },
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
              companyName: true,
            },
          },
        },
      },
      driver: {
        select: {
          name: true,
          email: true,
          driverProfile: {
            select: {
              firstName: true,
              lastName: true,
              phone: true,
              accountType: true,
              companyId: true,
              zomoNumber: true,
            },
          },
        },
      },
      company: { select: { companyName: true, phone: true } },
      vehicle: {
        select: {
          plateNumber: true,
          make: true,
          model: true,
          year: true,
          vehicleTypeSpec: { select: { code: true, label: true } },
        },
      },
      payment: {
        select: {
          status: true,
          provider: true,
          amount: true,
          paidAt: true,
          // Invoice orders: "Mark invoice paid" is the gateway confirmation,
          // and the bank reference staff typed is the provider payment id.
          gatewayConfirmedAt: true,
          providerPaymentId: true,
        },
      },
    },
  });

  if (!order) {
    notFound();
  }

  // Only after the order is known to exist; the role gate already ran.
  const photos = await loadOrderPhotoViews(order.id);

  // Invoice orders: the payment state staff act on, and which of the two
  // actions this viewer gets (the endpoints re-check both).
  const invoiceState = invoicePaymentState(order);
  const isInvoice = invoiceState !== "NOT_INVOICE";
  const { systemUserProfile } = await requireSystemUser();
  const canMarkInvoicePaid =
    invoiceState === "AWAITING" &&
    hasAdminRole(systemUserProfile, MARK_INVOICE_PAID_ROLES);
  const canResendInvoice = isInvoice && invoiceResendRefusal(order) === null;

  const t = await getTranslations("admin.adminOrders");
  const tShared = await getTranslations("common.shared");
  // Root-scoped: every label helper below takes full dotted keys.
  const tRoot = await getTranslations();
  const format = await getFormatter();

  const formatDateTime = (value: Date | null): string | null =>
    value ? format.dateTime(value, ADMIN_ORDER_DATE_TIME_FORMAT) : null;
  const formatNumber = (value: number | null, unit: string): string | null =>
    value === null ? null : `${format.number(value)} ${unit}`;

  const pickupWindow =
    order.pickupWindowStart && order.pickupWindowEnd
      ? `${formatDateTime(order.pickupWindowStart)} – ${formatDateTime(order.pickupWindowEnd)}`
      : formatDateTime(order.pickupWindowStart ?? order.pickupWindowEnd);

  // Null on a guest order, which has no account and so no profile; its
  // contact comes from `orderClientDisplay` instead.
  const clientProfile = order.client?.clientProfile ?? null;
  const clientDisplay = orderClientDisplay(order);
  const profileName =
    joinName(clientProfile?.firstName, clientProfile?.lastName) ??
    clientProfile?.companyName?.trim() ??
    null;

  // The client's Zomo ID: `IC-`/`BC-` off the profile, `GC-` for a guest.
  const clientZomoId = clientProfile
    ? formatClientZomoId(clientProfile)
    : order.guestClient
      ? formatGuestZomoId(order.guestClient)
      : null;
  const driverProfile = order.driver?.driverProfile ?? null;

  const driverName = order.driver
    ? (joinName(
        order.driver.driverProfile?.firstName,
        order.driver.driverProfile?.lastName,
      ) ?? order.driver.name)
    : null;

  const hasAssignment =
    order.driver !== null || order.company !== null || order.vehicle !== null;
  // `price` already includes `helperFee`; the tier adjustment and any overtime
  // are settled on top — see `adminOrderTotalGel`.
  const total = adminOrderTotalGel(order);
  // A v1 order records helpers per stop; a pre-v1 one, one crew size.
  const isV1 = order.tariffVersion !== null;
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
        ? [t("helperMinutesWorked", { minutes: format.number(minutes) })]
        : []),
    ].join(" · ");
  const helperSplit =
    isV1 &&
    Math.abs(order.pickupHelperFee + order.dropoffHelperFee - order.helperFee) <
      0.005;
  // Each stop's Contact Info (building, entrance, floor, elevators, comment,
  // legacy details) as stacked lines, or null when the stop has none.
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
  const pickupInfo = stopInfoValue("pickup");
  const dropoffInfo = stopInfoValue("dropoff");
  const hasStopContacts =
    pickupInfo !== null ||
    dropoffInfo !== null ||
    [
      order.pickupContactName,
      order.pickupContactPhone,
      order.dropoffContactName,
      order.dropoffContactPhone,
    ].some((value) => value !== null && value !== "");

  return (
    <div className="flex flex-col gap-5">
      <Link
        href="/admin/orders"
        className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {t("backToOrders")}
      </Link>

      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-semibold tracking-tight">
          {t("orderTitle", { reference: order.reference })}
        </h1>
        <Badge
          variant="outline"
          className={ADMIN_ORDER_STATUS_TONE[order.status]}
        >
          {tRoot(ADMIN_ORDER_STATUS_KEYS[order.status])}
        </Badge>
      </div>

      {/* The client's order-details PDF, as they would download it. */}
      <OrderDocumentDownload
        orderId={order.id}
        status={order.status}
        surface="admin"
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("summary")}>
          <dl className="divide-y divide-border">
            <Field label={t("reference")} value={order.reference} />
            <Field
              label={tShared("status")}
              value={tRoot(ADMIN_ORDER_STATUS_KEYS[order.status])}
            />
            <Field
              label={t("created")}
              value={formatDateTime(order.createdAt)}
            />
            <Field
              label={tShared("scheduled")}
              value={formatDateTime(order.scheduledAt)}
            />
            <Field label={t("pickupWindow")} value={pickupWindow} />
            <Field
              label={t("deliveryDeadline")}
              value={formatDateTime(order.deliveryDeadline)}
            />
            <Field
              label={t("inTransitSince")}
              value={formatDateTime(order.inTransitAt)}
            />
            <Field
              label={t("completedAt")}
              value={formatDateTime(order.completedAt)}
            />
            <Field label={t("receivedBy")} value={order.receivedBy} />
          </dl>
        </Section>

        <Section title={tShared("client")}>
          <dl className="divide-y divide-border">
            {/* A guest has no account: staff see "Not authorized" and the
                guest's `GC-` ID rather than an account type. */}
            {clientDisplay.isGuest ? (
              <Field
                label={t("accountType")}
                value={
                  clientDisplay.name
                    ? t("notAuthorized")
                    : t("guestContactPending")
                }
              />
            ) : null}
            <Field
              label={tShared("zomoId")}
              value={
                clientZomoId ? (
                  <span className="font-mono">{clientZomoId}</span>
                ) : null
              }
            />
            <Field label={tShared("name")} value={clientDisplay.name} />
            {profileName && profileName !== clientDisplay.name ? (
              <Field label={t("profileName")} value={profileName} />
            ) : null}
            <Field
              label={tShared("email")}
              value={
                clientDisplay.email ? (
                  <a
                    href={`mailto:${clientDisplay.email}`}
                    className="underline-offset-4 hover:underline"
                  >
                    {clientDisplay.email}
                  </a>
                ) : null
              }
            />
            <Field
              label={tShared("phone")}
              value={clientProfile?.phone ?? clientDisplay.phone}
            />
            <Field
              label={t("accountType")}
              value={
                clientProfile
                  ? tRoot(CLIENT_ACCOUNT_TYPE_KEYS[clientProfile.accountType])
                  : null
              }
            />
            <Field
              label={t("purchaseOrderRef")}
              value={order.purchaseOrderRef}
            />
          </dl>
        </Section>

        <Section title={tShared("route")}>
          <dl className="divide-y divide-border">
            <Field label={tShared("pickup")} value={order.pickupAddress} />
            <Field label={tShared("dropoff")} value={order.dropoffAddress} />
            <Field
              label={t("distance")}
              value={formatNumber(order.distanceKm, t("kmUnit"))}
            />
            <Field
              label={tRoot("admin.adminPricing.simTripType")}
              value={
                order.tripType
                  ? tRoot(`admin.adminPricing.tripTypes.${order.tripType}`)
                  : null
              }
            />
            {hasStopContacts ? (
              <>
                <Field
                  label={t("pickupContact")}
                  value={[order.pickupContactName, order.pickupContactPhone]
                    .filter(Boolean)
                    .join(" · ")}
                />
                <Field label={t("pickupDetails")} value={pickupInfo} />
                <Field
                  label={t("dropoffContact")}
                  value={[order.dropoffContactName, order.dropoffContactPhone]
                    .filter(Boolean)
                    .join(" · ")}
                />
                <Field label={t("dropoffDetails")} value={dropoffInfo} />
              </>
            ) : null}
          </dl>
        </Section>

        <Section title={tShared("cargo")}>
          <dl className="divide-y divide-border">
            <Field
              label={t("category")}
              value={cargoCategoryLabel(order.cargoCategory, tRoot)}
            />
            <Field
              label={tShared("bodyType")}
              value={
                order.bodyType ? tRoot(CHASSIS_TYPE_KEYS[order.bodyType]) : null
              }
            />
            <Field
              label={t("vehicleType")}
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
              label={t("weight")}
              value={formatNumber(order.cargoWeightKg, t("kgUnit"))}
            />
            <Field
              label={tShared("length")}
              value={formatNumber(order.cargoLengthM, t("metreUnit"))}
            />
            <Field
              label={tShared("width")}
              value={formatNumber(order.cargoWidthM, t("metreUnit"))}
            />
            <Field
              label={tShared("height")}
              value={formatNumber(order.cargoHeightM, t("metreUnit"))}
            />
            <Field label={t("packaging")} value={order.packagingDescription} />
            <Field label={t("itemQuantity")} value={order.itemQuantity} />
            {order.items.length > 0 ? (
              <Field
                label={t("assemblyServices")}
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
              label={t("handling")}
              value={order.handlingTags
                .map((tag) => cargoHandlingTagLabel(tag, tRoot))
                .join(", ")}
            />
            <Field
              label={t("description")}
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

        <Section title={t("assignment")}>
          {hasAssignment ? (
            <dl className="divide-y divide-border">
              <Field
                label={tShared("company")}
                value={
                  order.company
                    ? `${order.company.companyName} · ${order.company.phone}`
                    : null
                }
              />
              <Field label={tShared("driver")} value={driverName} />
              <Field
                label={tShared("zomoId")}
                value={
                  driverProfile ? (
                    <span className="font-mono">
                      {formatDriverZomoId(driverProfile)}
                    </span>
                  ) : null
                }
              />
              <Field
                label={tShared("phone")}
                value={order.driver?.driverProfile?.phone}
              />
              <Field
                label={tShared("email")}
                value={displayEmail(order.driver?.email)}
              />
              <Field
                label={tShared("vehicle")}
                value={
                  order.vehicle
                    ? `${order.vehicle.make} ${order.vehicle.model} (${order.vehicle.year}) · ${vehicleTypeSpecLabel(
                        order.vehicle.vehicleTypeSpec.code,
                        order.vehicle.vehicleTypeSpec.label,
                        tRoot,
                      )}`
                    : null
                }
              />
              <Field
                label={tShared("plate")}
                value={order.vehicle?.plateNumber}
              />
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t("notAssignedYet")}
            </p>
          )}
        </Section>

        <Section title={t("priceAndPayment")}>
          <dl className="divide-y divide-border">
            <Field label={t("baseFare")} value={formatGel(order.baseFare)} />
            <Field
              label={t("distanceFare")}
              value={formatGel(order.distanceFare)}
            />
            <Field label={t("timeFare")} value={formatGel(order.timeFare)} />
            {order.returnFare !== 0 ? (
              <Field
                label={tRoot("admin.adminPricing.simReturnFare", {
                  percent: format.number(order.returnAllowance * 100, {
                    maximumFractionDigits: 1,
                  }),
                })}
                value={formatGel(order.returnFare)}
              />
            ) : null}
            {order.transportFare !== null ? (
              <Field
                label={tRoot("admin.adminPricing.simTransport")}
                value={formatGel(order.transportFare)}
              />
            ) : null}
            {helperSplit ? (
              <>
                {order.pickupHelperFee !== 0 ? (
                  <Field
                    label={tRoot("checkout.checkout.helpersAtPickup")}
                    value={formatGel(order.pickupHelperFee)}
                  />
                ) : null}
                {order.dropoffHelperFee !== 0 ? (
                  <Field
                    label={tRoot("checkout.checkout.helpersAtDropoff")}
                    value={formatGel(order.dropoffHelperFee)}
                  />
                ) : null}
              </>
            ) : order.helperFee !== 0 ? (
              <Field
                label={tShared("helperFee")}
                value={formatGel(order.helperFee)}
              />
            ) : null}
            {order.assemblyFee !== 0 ? (
              <Field
                label={tShared("assemblyFee")}
                value={formatGel(order.assemblyFee)}
              />
            ) : null}
            <Field label={t("quotedPrice")} value={formatGel(order.price)} />
            {order.serviceLevelAdjustment !== 0 ? (
              <Field
                label={t("serviceLevelAdjustment")}
                value={formatGel(order.serviceLevelAdjustment)}
              />
            ) : null}
            {order.overtimeFee !== 0 ? (
              <Field
                label={t("overtimeFee")}
                value={formatGel(order.overtimeFee)}
              />
            ) : null}
            {order.helperOvertimeFee !== 0 ? (
              <Field
                label={t("helperOvertimeFee")}
                value={formatGel(order.helperOvertimeFee)}
              />
            ) : null}
            {/* VAT (ZOMO's, never in the driver payout); absent on a
                pre-VAT order. */}
            {order.vatAmount !== 0 ? (
              <>
                <Field
                  label={tShared("subtotalExclVat")}
                  value={formatGel(orderSubtotal(order))}
                />
                <Field
                  label={tShared("vatLine", {
                    rate: vatPercent(order.vatRate),
                  })}
                  value={formatGel(order.vatAmount)}
                />
              </>
            ) : null}
            <Field
              label={
                order.vatAmount !== 0
                  ? tShared("totalInclVat")
                  : tShared("total")
              }
              value={<span className="font-semibold">{formatGel(total)}</span>}
            />
            <Field
              label={t("driverPayout")}
              value={formatGel(order.driverPayout + order.overtimeDriverPayout)}
            />
            <Field
              label={t("commission")}
              value={format.number(order.commissionRate, {
                style: "percent",
                maximumFractionDigits: 1,
              })}
            />
            <Field
              label={tShared("paymentMethod")}
              value={
                order.paymentMethodType
                  ? tRoot(PAYMENT_METHOD_TYPE_KEYS[order.paymentMethodType])
                  : null
              }
            />
            <Field
              label={t("paymentStatusLabel")}
              value={
                order.payment
                  ? tRoot(PAYMENT_STATUS_KEYS[order.payment.status])
                  : t("noPaymentRecord")
              }
            />
            <Field
              label={t("paidAt")}
              value={formatDateTime(order.payment?.paidAt ?? null)}
            />
            <Field
              label={tRoot("admin.clientPaymentType.label")}
              value={tRoot(`admin.clientPaymentType.${order.paymentType}`)}
            />
            {isInvoice ? (
              <>
                <Field
                  label={t("invoicePayment")}
                  value={
                    invoiceState === "PAID" ? (
                      <Badge variant="secondary">{t("invoicePaid")}</Badge>
                    ) : (
                      <Badge variant="outline">
                        {t("awaitingInvoicePayment")}
                      </Badge>
                    )
                  }
                />
                <Field
                  label={t("bankReference")}
                  value={order.payment?.providerPaymentId}
                />
                <Field
                  label={t("invoiceSent")}
                  value={
                    formatDateTime(order.invoiceSentAt) ?? t("invoiceNotSent")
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
        </Section>
      </div>
    </div>
  );
}
