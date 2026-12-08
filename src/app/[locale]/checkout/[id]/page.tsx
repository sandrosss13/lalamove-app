import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { OrderStatus } from "@prisma/client";
import type {
  AssemblyServiceKind,
  CargoCategory,
  ChassisType,
  ServiceLevel,
  TripType,
} from "@prisma/client";
import { useLocale, useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";

import { localeHref } from "@/i18n/server";
import { auth } from "@/lib/auth";
import { useCargoCategoryLabel } from "@/lib/cargo";
import { loadBookingPaymentOptions } from "@/lib/home/booking-payment-options";
import { assemblyLineTexts } from "@/lib/orders/assembly-format";
import { loadAccessibleOrder } from "@/lib/orders/load-accessible-order";
import { helperTimeRulesOf, loadPricingConfig } from "@/lib/pricing";
import { vehicleTypeSpecLabel } from "@/lib/vehicle-type-spec-labels";
import { BreakdownRow } from "@/components/home/booking-form-primitives";
import {
  helperTimeNoteValues,
  minimumFareApplied,
  type HelperTimeNoteValues,
} from "@/components/home/booking-pricing";
import { formatGel, useServiceLevelLabel } from "@/components/orders-format";
import { StopContactLines } from "@/components/orders/stop-contact-lines";
import { stopInfoOf, type StopInfo } from "@/lib/orders/stop-info";
import { CheckoutPaymentPanel } from "../checkout-payment-panel";
import {
  formatBookedDistanceKm,
  formatScheduledAt,
  helperFeeSplit,
  transportationCost,
  useCheckoutLabels,
} from "../checkout-format";
import {
  CheckoutHeader,
  CheckoutOrderNotFoundNotice,
  CheckoutSignInNotice,
} from "../checkout-shell";

// Session + Prisma access can't be statically rendered.
export const dynamic = "force-dynamic";

/**
 * The `Order` columns this page reads, and the only ones it may read.
 *
 * A `select` and never an `include`, even though every row here is the reader's
 * own: an unselected query returns every scalar on `Order`, so each column added
 * to the model silently joins the RSC payload. `/orders` documents the one place
 * that convenience is taken and why it is not to be carried anywhere else — an
 * unselected query handed to a response or an RSC tree is how
 * `GET /api/orders` and `GET /api/logistics-company/orders` both leaked.
 *
 * `savedCardId` and `purchaseOrderRef` are deliberately absent. The payment
 * panel collects both afresh, and neither has any business being serialised to
 * the browser to be shown back.
 *
 * `clientId` is not selected either, because it is never compared here: the
 * query below is *scoped* by it (or, for a guest order, by the guest cookie's
 * token hash — see `loadAccessibleOrder`), which is what makes somebody else's
 * order indistinguishable from a nonexistent one.
 */
const CHECKOUT_ORDER_SELECT = {
  id: true,
  status: true,
  pickupAddress: true,
  dropoffAddress: true,
  // Each stop's Contact Info, shown under its address for the client to
  // review before paying (the client's own booking — never a carrier's view).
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
  scheduledAt: true,
  cargoCategory: true,
  bodyType: true,
  helperCount: true,
  description: true,
  distanceKm: true,
  helperFee: true,
  // Pricing model v1: the helper charge split by end (0 on a pre-v1 order,
  // which keeps its one helper line — see `helperFeeSplit`).
  pickupHelperFee: true,
  dropoffHelperFee: true,
  // Furniture disassembly / assembly — a pass-through line like the helpers.
  assemblyFee: true,
  // The serviced lines, named in the summary ("Desk × 1 — Assembly").
  items: {
    where: { assemblyService: { not: null } },
    orderBy: { id: "asc" },
    select: { label: true, quantity: true, assemblyService: true },
  },
  price: true,
  serviceLevel: true,
  serviceLevelAdjustment: true,
  // Pricing model v1: the transport charge and its trip type (intercity
  // carries the return-trip allowance), the fare components the minimum-fare
  // note is judged from, and the helpers/floor/elevator at each end. All the
  // client's own quote. `tariffVersion` is null on a pre-v1 order.
  baseFare: true,
  distanceFare: true,
  timeFare: true,
  returnFare: true,
  transportFare: true,
  tripType: true,
  pickupHelpers: true,
  pickupFloor: true,
  pickupCargoElevator: true,
  pickupPassengerElevator: true,
  dropoffHelpers: true,
  dropoffFloor: true,
  dropoffCargoElevator: true,
  dropoffPassengerElevator: true,
  tariffVersion: true,
  // A relation, so it is not returned unless it is asked for — and only the one
  // column the summary prints.
  vehicleTypeSpec: { select: { code: true, label: true } },
} as const;

/**
 * `/checkout/[id]` — review the delivery just booked, and pay for it.
 *
 * The order arrives here `INITIATED`: created, unpaid and deliberately *off* the
 * open market. `POST /api/orders/[id]/pay` is what settles it to `PENDING`, and
 * that transition is the moment drivers and companies can see the job at all
 * (both load boards filter `status: PENDING` by equality). So this page is not a
 * formality between booking and dispatch — nothing is dispatched until the
 * button on it is pressed.
 *
 * Every figure below is read from the *persisted* order row and never re-quoted.
 * The price the client agreed to is the price stored on the order; asking
 * `estimateDelivery` again here would let a retuned `PricingRule` change the
 * total between the booking form and this page, which is the one thing a
 * checkout may never do.
 */
export default async function CheckoutPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  const t = await getTranslations("checkout.checkout");

  // Checkout is a client's own step. Drivers and logistics companies take and
  // dispatch deliveries on /dashboard instead — the same redirect `/orders` and
  // the wallet make.
  if (session && session.user.role !== "CLIENT") {
    redirect(await localeHref("/dashboard"));
  }

  const { id } = await params;

  // The signed-in client's own order first, then a guest order this browser
  // holds the cookie for (see `loadAccessibleOrder`). Scoped either way, which
  // is what collapses "not yours" into "not found". The two must stay
  // indistinguishable, or this page becomes a way to probe which order ids
  // exist — see `CheckoutOrderNotFoundNotice`.
  const accessible = await loadAccessibleOrder(
    id,
    session,
    CHECKOUT_ORDER_SELECT,
  );

  if (!accessible) {
    // Signed out with no guest cookie for this order: it may well be theirs,
    // booked on their account, so offer sign-in rather than "not found".
    if (!session) {
      return <CheckoutSignInNotice prompt={t("signInToReviewAndPay")} />;
    }
    return <CheckoutOrderNotFoundNotice />;
  }

  const { order } = accessible;
  const isGuestOrder = accessible.access.kind === "guest";

  // Anything past `INITIATED` has already been paid for, so there is nothing to
  // check out: send the client to the confirmation rather than re-offering a
  // payment their order no longer needs. This is also what makes the back button
  // harmless after paying.
  if (order.status !== OrderStatus.INITIATED) {
    redirect(await localeHref(`/checkout/${order.id}/success`));
  }

  // What the client owes: the quoted fare plus whatever the tier did to it.
  // `overtimeFee` is deliberately excluded — it is settled after the delivery,
  // against minutes nobody has spent yet, and putting it here would present a
  // charge that does not exist as part of the total being paid.
  const total = order.price + order.serviceLevelAdjustment;

  // Which methods admin has switched on, the client's saved cards and their
  // account type — all three resolved server-side, because none is a decision
  // the browser is in a position to make. The pay endpoint re-checks all of
  // them anyway.
  const loadedPaymentOptions = await loadBookingPaymentOptions();
  // A guest order is paid as a guest even when the browser also holds a
  // session (someone who booked signed out, then signed in): card only, no
  // saved cards, treated as an individual — what the pay endpoint enforces for
  // an order with no client.
  const paymentOptions = isGuestOrder
    ? {
        enabledPaymentMethods:
          loadedPaymentOptions.enabledPaymentMethods.filter(
            (method) => method === "CARD",
          ),
        savedCards: [],
        accountType: "INDIVIDUAL" as const,
      }
    : loadedPaymentOptions;

  // The helper-time note quotes the LIVE rules (what completion will bill),
  // not a copy of the defaults. Only read when the note will be shown.
  const helperNote =
    order.tariffVersion !== null && order.helperFee > 0
      ? helperTimeNoteValues(helperTimeRulesOf(await loadPricingConfig()))
      : null;

  return (
    // The background is painted on `main` rather than on the centred column so
    // it covers the full viewport: `body` still resolves `--background`, which is
    // near-black under a dark system preference, and a column-width background
    // would leave that showing down both gutters.
    <main className="min-h-screen bg-ink text-paper">
      <div className="mx-auto flex max-w-5xl flex-col gap-6 px-5 pt-8 pb-16 sm:px-8">
        <CheckoutHeader
          eyebrow={t("almostThere")}
          title={t("reviewAndPay")}
          backHref={isGuestOrder ? "/book" : "/"}
          backLabel={t("backToBooking")}
        />

        {/* Two columns from `lg` up — the summary to read on one side, the
            decision to make on the other, which is the conventional shape for a
            checkout. It collapses to a single column below that, summary first,
            so a client on a phone reads what they are paying for before they are
            asked to pay for it. */}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:items-start">
          <div className="flex flex-col gap-6">
            <OrderSummaryPanel order={order} />
            <PriceBreakdownPanel
              order={order}
              total={total}
              helperNote={helperNote}
            />
          </div>

          {/* Sticky only where there is room for it to be: on a tall column the
              Pay button should not scroll away while the summary is read. */}
          <div className={isGuestOrder ? undefined : "lg:sticky lg:top-8"}>
            <CheckoutPaymentPanel
              orderId={order.id}
              guest={isGuestOrder}
              totalGel={total}
              enabledPaymentMethods={paymentOptions.enabledPaymentMethods}
              savedCards={paymentOptions.savedCards}
              accountType={paymentOptions.accountType}
            />
          </div>
        </div>
      </div>
    </main>
  );
}

/** The shape both panels below read — the selected row, nothing wider. */
type CheckoutOrder = {
  pickupAddress: string;
  dropoffAddress: string;
  pickupContactName: string | null;
  pickupContactPhone: string | null;
  pickupContactDetails: string | null;
  pickupBuildingName: string | null;
  pickupEntrance: string | null;
  pickupComment: string | null;
  dropoffContactName: string | null;
  dropoffContactPhone: string | null;
  dropoffContactDetails: string | null;
  dropoffBuildingName: string | null;
  dropoffEntrance: string | null;
  dropoffComment: string | null;
  scheduledAt: Date | null;
  cargoCategory: CargoCategory;
  bodyType: ChassisType | null;
  helperCount: number;
  description: string | null;
  distanceKm: number;
  helperFee: number;
  pickupHelperFee: number;
  dropoffHelperFee: number;
  assemblyFee: number;
  items: {
    label: string;
    quantity: number;
    assemblyService: AssemblyServiceKind | null;
  }[];
  price: number;
  serviceLevel: ServiceLevel;
  serviceLevelAdjustment: number;
  vehicleTypeSpec: { code: string; label: string };
  baseFare: number;
  distanceFare: number;
  timeFare: number;
  returnFare: number;
  transportFare: number | null;
  tripType: TripType | null;
  pickupHelpers: number;
  pickupFloor: number;
  pickupCargoElevator: boolean;
  pickupPassengerElevator: boolean;
  dropoffHelpers: number;
  dropoffFloor: number;
  dropoffCargoElevator: boolean;
  dropoffPassengerElevator: boolean;
  tariffVersion: number | null;
};

/** What was booked: the route, then everything that describes the job. */
function OrderSummaryPanel({ order }: { order: CheckoutOrder }) {
  const t = useTranslations("checkout.checkout");
  const tShared = useTranslations("common.shared");
  const tRoot = useTranslations();
  const locale = useLocale();
  const cargoCategoryLabel = useCargoCategoryLabel();
  const serviceLevelLabel = useServiceLevelLabel();
  const labels = useCheckoutLabels();
  const helperLocations = labels.helperLocations(order);

  return (
    <section
      aria-labelledby="checkout-summary-heading"
      className="rounded-xl border border-line bg-surface p-5"
    >
      <h2
        id="checkout-summary-heading"
        className="font-display text-base font-semibold text-paper"
      >
        {t("yourDelivery")}
      </h2>

      <div className="mt-4 flex flex-col gap-2">
        <RouteEndpoint
          badge="P"
          name={tShared("pickup")}
          address={order.pickupAddress}
          contactName={order.pickupContactName}
          contactPhone={order.pickupContactPhone}
          info={stopInfoOf(order, "pickup")}
        />
        <RouteEndpoint
          badge="D"
          name={tShared("dropoff")}
          address={order.dropoffAddress}
          contactName={order.dropoffContactName}
          contactPhone={order.dropoffContactPhone}
          info={stopInfoOf(order, "dropoff")}
        />
      </div>

      <dl className="mt-4 grid gap-x-6 gap-y-3 border-t border-line pt-4 sm:grid-cols-2">
        {/* Nullable on the column: every order placed before the date step
            existed has none, and there is nothing to invent one from. */}
        {order.scheduledAt ? (
          <DetailRow
            label={tShared("scheduled")}
            value={formatScheduledAt(order.scheduledAt, locale)}
          />
        ) : null}
        <DetailRow
          label={tShared("vehicle")}
          value={vehicleTypeSpecLabel(
            order.vehicleTypeSpec.code,
            order.vehicleTypeSpec.label,
            tRoot,
          )}
        />
        <DetailRow
          label={t("goods")}
          value={cargoCategoryLabel(order.cargoCategory)}
        />
        {/* Pricing model v1 asks per end; a pre-v1 order keeps its one crew
            size (`helperLocations` returns null for it). */}
        {helperLocations ? (
          <>
            <DetailRow
              label={t("helpersAtPickup")}
              value={helperLocations.pickup}
            />
            <DetailRow
              label={t("helpersAtDropoff")}
              value={helperLocations.dropoff}
            />
          </>
        ) : (
          <DetailRow
            label={t("helpers")}
            value={labels.helperCount(order.helperCount)}
          />
        )}
        {/* The furniture services booked, one line per item. */}
        {order.items.some((item) => item.assemblyService !== null) ? (
          <DetailRow
            label={tShared("assemblyFee")}
            value={assemblyLineTexts(order.items, (kind) =>
              tShared(`assemblyKind.${kind}`),
            ).join("\n")}
            className="sm:col-span-2 whitespace-pre-line"
          />
        ) : null}
        {/* Also nullable, and for the same reason as the schedule. */}
        {order.bodyType ? (
          <DetailRow
            label={t("loadSpace")}
            value={labels.bodyType(order.bodyType)}
          />
        ) : null}
        <DetailRow
          label={tShared("serviceLevel")}
          value={serviceLevelLabel(order.serviceLevel)}
        />
        {/* Full width, because it is the one free-text field here and a note
            about the load has no business being squeezed into half a row. The
            span is passed to the row rather than wrapped around it: a `dl` whose
            groups are `div`s may not nest a second `div` between them. */}
        {order.description ? (
          <DetailRow
            label={t("notes")}
            value={order.description}
            className="sm:col-span-2"
          />
        ) : null}
      </dl>
    </section>
  );
}

/**
 * What it costs, itemised from the stored row.
 *
 * The lines reconcile exactly: transportation cost plus helper fee is the quoted
 * fare, and the tier's adjustment on top of that is the total. `overtimeFee` is
 * absent on purpose — it is charged after completion, and no figure that might
 * appear later belongs in a total being paid now.
 */
function PriceBreakdownPanel({
  order,
  total,
  helperNote,
}: {
  order: CheckoutOrder;
  total: number;
  /** The live helper-time rules, or null when the note is not shown. */
  helperNote: HelperTimeNoteValues | null;
}) {
  const helperSplit = helperFeeSplit(order);
  const t = useTranslations("checkout.checkout");
  const tShared = useTranslations("common.shared");
  const tBooking = useTranslations("home.bookingForm");

  return (
    <section
      aria-labelledby="checkout-price-heading"
      className="rounded-xl border border-line bg-surface p-5"
    >
      <h2
        id="checkout-price-heading"
        className="font-display text-base font-semibold text-paper"
      >
        {tShared("price")}
      </h2>

      <dl className="mt-4 flex flex-col gap-1.5">
        <BreakdownRow
          label={tShared("distance")}
          value={formatBookedDistanceKm(order.distanceKm)}
        />
        {/* A v1 order names it "Transport" (base, distance, time and, for an
            intercity trip, the return allowance); a pre-v1 one keeps the
            wording it was booked under. */}
        <BreakdownRow
          label={
            order.tariffVersion === null
              ? tShared("transportationCost")
              : tBooking("transport")
          }
          value={formatGel(transportationCost(order))}
        />
        {/* Only worth a line when at least one helper was actually requested.
            A v1 order itemises the charge per end ("Helpers at pickup" /
            "Helpers at drop-off", each only when it costs something); a
            pre-v1 order stored one total and keeps one line. */}
        {helperSplit ? (
          <>
            {helperSplit.pickup > 0 ? (
              <BreakdownRow
                label={t("helpersAtPickup")}
                value={formatGel(helperSplit.pickup)}
              />
            ) : null}
            {helperSplit.dropoff > 0 ? (
              <BreakdownRow
                label={t("helpersAtDropoff")}
                value={formatGel(helperSplit.dropoff)}
              />
            ) : null}
          </>
        ) : order.helperFee > 0 ? (
          <BreakdownRow
            label={
              order.tariffVersion === null
                ? tShared("helperFee")
                : t("helperServices")
            }
            value={formatGel(order.helperFee)}
          />
        ) : null}
        {order.assemblyFee > 0 ? (
          <BreakdownRow
            label={tShared("assemblyFee")}
            value={formatGel(order.assemblyFee)}
          />
        ) : null}
        {/* Exactly one of these, or neither: Regular is the tier the quote is
            already priced at, so it books at a zero adjustment and there is
            nothing to itemise. */}
        {order.serviceLevelAdjustment !== 0 ? (
          <BreakdownRow
            label={
              order.serviceLevel === "PRIORITY"
                ? tBooking("priorityFee")
                : tBooking("poolingDiscount")
            }
            value={
              order.serviceLevelAdjustment > 0
                ? `+${formatGel(order.serviceLevelAdjustment)}`
                : // A real minus sign, not a hyphen, so a Pooling discount sits
                  // where a Priority order's "+" of the same weight sits — the
                  // same character the booking form's breakdown uses.
                  `−${formatGel(Math.abs(order.serviceLevelAdjustment))}`
            }
          />
        ) : null}

        {/* Not a `BreakdownRow`: that primitive gives every line the same
            weight, and this is the figure the button beside it commits to. */}
        <div className="mt-1.5 flex items-baseline justify-between gap-4 border-t border-line pt-3">
          <dt className="text-sm font-semibold text-paper">
            {tShared("total")}
          </dt>
          <dd className="font-price text-lg font-semibold text-paper tabular-nums">
            {formatGel(total)}
          </dd>
        </div>
      </dl>

      {order.tripType === "INTERCITY" ? (
        <p className="mt-3 text-xs leading-snug text-muted">
          {tBooking("intercityIncludesReturn")}
        </p>
      ) : minimumFareApplied(order) ? (
        <p className="mt-3 text-xs leading-snug text-muted">
          {tBooking("minimumFareAppliedForThisVehicle")}
        </p>
      ) : null}
      {order.tariffVersion !== null && order.serviceLevelAdjustment !== 0 ? (
        <p className="mt-1.5 text-xs leading-snug text-muted">
          {tBooking("tierAppliesToTransport")}
        </p>
      ) : null}
      {helperNote ? (
        <p className="mt-1.5 text-xs leading-snug text-muted">
          {tBooking("helperOvertimeNote", {
            minutes: helperNote.includedMinutes,
            fee: helperNote.fee,
            increment: helperNote.incrementMinutes,
          })}
        </p>
      ) : null}
      <p className="mt-3 text-xs leading-snug text-muted">
        {t("loadingAndUnloadingTimeBeyondThe")}
      </p>
    </section>
  );
}

/**
 * A pickup or dropoff row, matching the route summary on the order card. The
 * badge is a bare initial, so the stop it names is carried by the adjacent
 * `sr-only` word rather than left to a screen reader to guess.
 */
function RouteEndpoint({
  badge,
  name,
  address,
  contactName,
  contactPhone,
  info,
}: {
  badge: string;
  name: string;
  address: string;
  contactName: string | null;
  contactPhone: string | null;
  info: StopInfo;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <span
        aria-hidden="true"
        className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/10 text-[10px] font-semibold text-accent"
      >
        {badge}
      </span>
      <span className="sr-only">{name}</span>
      <div className="min-w-0">
        <span className="text-[14px] leading-snug text-paper">{address}</span>
        {/* Nothing at all for a stop with no Contact Info: it is optional,
            and the review step has no use for a "none given" line. */}
        <StopContactLines name={contactName} phone={contactPhone} info={info} />
      </div>
    </div>
  );
}

/** One labelled fact about the job — a `dt`/`dd` pair and the `div` that groups
 *  them, which is what lets the summary lay its rows out on a grid. */
function DetailRow({
  label,
  value,
  className,
}: {
  label: string;
  value: string;
  /** Grid placement for the one row that wants the full width. */
  className?: string;
}) {
  return (
    <div className={`min-w-0 ${className ?? ""}`}>
      <dt className="text-[11px] font-semibold tracking-[0.1em] text-muted uppercase">
        {label}
      </dt>
      <dd className="mt-1 text-[13px] font-medium text-paper">{value}</dd>
    </div>
  );
}
