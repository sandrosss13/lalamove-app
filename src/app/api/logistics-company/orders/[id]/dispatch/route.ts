import { NextResponse } from "next/server";
import { OrderStatus } from "@prisma/client";

import { getRequestTranslations } from "@/i18n/request-locale";
import { auth } from "@/lib/auth";
import { sendOrderEmail } from "@/lib/email/order-emails/send";
import { CARRIER_ORDER_PARTY_SELECT } from "@/lib/order-response-select";
import {
  bookedClassFor,
  dispatchVerdictFor,
  isDispatchApproved,
  type DispatchVerdict,
} from "@/lib/orders/dispatch-fit";
import { orderLifecycleTimes } from "@/lib/orders/lifecycle-times";
import { prisma } from "@/lib/prisma";

/** The request-locale translator the body parsers below phrase their errors with. */
type RequestTranslator = Awaited<ReturnType<typeof getRequestTranslations>>;

/** Validated shape of a dispatch request body. */
type DispatchInput = {
  driverUserId: string;
  vehicleId: string;
};

/**
 * The refusal copy, one sentence per way a vehicle can fail to be dispatchable.
 *
 * **Verbatim the four strings this handler has always returned**, and all four
 * are still a 400: each is a fact about the vehicle named in the request body,
 * which is a bad-request condition rather than an authorisation one (the 403s in
 * this file are about the *caller*, not about the row they pointed at). The
 * checks themselves moved to `dispatchVerdictFor`; only the mapping from its
 * answer back to a response lives here, because what a dispatcher reads is a
 * property of this endpoint and not of the arithmetic.
 *
 * Keyed by `DispatchVerdict["kind"]` minus `"FITS"`, so a fifth refusal added to
 * the verdict type fails typecheck here until it has been given copy — which is
 * the one drift this table is for. `Record` rather than a `switch` for the same
 * reason: exhaustiveness is checked at the declaration instead of depending on
 * somebody remembering a `default` branch.
 *
 * `OVER_CARGO`'s sentence names no axis even though the verdict carries them.
 * That is unchanged behaviour and deliberately kept: this is a refactor, and the
 * per-axis phrasing belongs to the dispatch dialog, which reads the axes from
 * `GET .../dispatch-options` and can say "too heavy and too long" *before* a
 * dispatcher submits anything. By the time this string is reached the useful
 * moment has passed.
 */
const DISPATCH_REFUSALS: Record<
  Exclude<DispatchVerdict["kind"], "FITS">,
  string
> = {
  // Message keys (full paths), resolved with the request's translator.
  NOT_APPROVED:
    "errors.logisticsCompanyOrdersDispatch.thisVehicleHasnTBeenApproved",
  UNDER_BOOKED_CLASS:
    "errors.logisticsCompanyOrdersDispatch.thisVehicleIsSmallerThanThe",
  WRONG_BODY_TYPE:
    "errors.logisticsCompanyOrdersDispatch.thisVehicleDoesnTOfferThe",
  OVER_CARGO: "errors.logisticsCompanyOrdersDispatch.thisVehicleCanTCarryThis",
};

/**
 * Hand-rolled body validation, consistent with the rest of the API (the project
 * deliberately uses no validation library).
 */
function parseDispatchBody(
  body: unknown,
  t: RequestTranslator,
): { data: DispatchInput } | { error: string } {
  if (typeof body !== "object" || body === null) {
    return { error: t("common.shared.requestBodyMustBeAJson") };
  }

  const { driverUserId, vehicleId } = body as Record<string, unknown>;

  if (typeof driverUserId !== "string" || driverUserId.trim() === "") {
    return { error: t("common.shared.driveruseridIsRequired") };
  }

  if (typeof vehicleId !== "string" || vehicleId.trim() === "") {
    return { error: t("common.shared.vehicleidIsRequired") };
  }

  return {
    data: { driverUserId: driverUserId.trim(), vehicleId: vehicleId.trim() },
  };
}

/**
 * POST /api/logistics-company/orders/[id]/dispatch — a company assigns one of
 * its claimed deliveries to a driver on its roster, in one of its own fleet
 * vehicles (CLAIMED → ACCEPTED). From here the delivery behaves exactly like one
 * an independent driver accepted: the assigned driver starts and completes it.
 *
 * Every lookup is scoped to the caller's own company, so an order, driver or
 * vehicle belonging to someone else is reported as 404 rather than 403 — the
 * same reasoning as the roster and fleet endpoints: a 403 would confirm the id
 * exists, letting a caller enumerate a competitor's fleet and staff.
 *
 * The write itself is a plain `update` rather than a conditional `updateMany`:
 * the CLAIMED-by-this-company lookup above already establishes exclusive
 * ownership, so there is no second claimant to race with.
 *
 * **This is where the fleet's optimism is settled.** The claim endpoint admits a
 * load against `widestCapability` — the per-axis maximum across the company's
 * type-matching trucks, which describes a composite vehicle that may not exist
 * (see that function's own doc comment) — on the explicit promise that the
 * company names a real vehicle here and any mismatch is caught at a desk before
 * anything rolls. This handler is the other half of that promise: it re-checks
 * the declared cargo against the capability of the vehicle actually being
 * assigned.
 *
 * The success response carries no client money at all — not `Order.price` and
 * not the fare components it is built from. See the select at the bottom of this
 * handler for why.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const t = await getRequestTranslations();

  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return NextResponse.json(
      { error: t("common.shared.unauthorized") },
      { status: 401 },
    );
  }

  if (session.user.role !== "COMPANY") {
    return NextResponse.json(
      { error: t("common.shared.onlyLogisticsCompaniesCanDispatchDeliveries") },
      { status: 403 },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: t("common.shared.requestBodyMustBeValidJson") },
      { status: 400 },
    );
  }

  const parsed = parseDispatchBody(rawBody, t);
  if ("error" in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const { driverUserId, vehicleId } = parsed.data;
  const { id } = await params;

  const company = await prisma.logisticsCompany.findUnique({
    where: { userId: session.user.id },
    select: { id: true, activatedAt: true },
  });

  if (!company) {
    return NextResponse.json(
      { error: t("common.shared.orderNotFound") },
      { status: 404 },
    );
  }

  // The activation gate. `LogisticsCompany.activatedAt` is set only by the admin
  // activate endpoint, which refuses unless the company's details are verified
  // and at least one vehicle is approved — so this one column is the whole
  // "is this fleet allowed on the road" question, and the "at least one approved
  // vehicle" half of the requirement is enforced there rather than re-derived
  // here. Checked server-side and not only in the dashboard, because hiding a
  // button does nothing about a direct POST.
  //
  // A 403 with a specific message, unlike the 404s around it: those conceal
  // whether another company's id exists, whereas this is a fact about the
  // caller's *own* company and there is nothing to hide.
  if (company.activatedAt === null) {
    return NextResponse.json(
      {
        error: t("common.shared.yourFleetIsStillUnderReview2"),
      },
      { status: 403 },
    );
  }

  // Scoped by ownership *and* status: an order this company hasn't claimed, or
  // has already dispatched, is not dispatchable and is reported as missing.
  //
  // The cargo columns feed the physical fit re-check further down — the load has
  // to fit the vehicle this request names, not merely the widest set of figures
  // the fleet could muster at claim time.
  //
  // **`bodyType` and the booked class's four capacity columns join the bare
  // `vehicleTypeSpecId` this route used to compare the assigned vehicle
  // against.** Nothing checks class ids for equality here any more; the id goes
  // to `meetsBookedClass`, whose identity clause admits a vehicle registered
  // under the booked class, and the figures give that same function the floor
  // every other vehicle has to clear.
  const order = await prisma.order.findFirst({
    where: { id, companyId: company.id, status: OrderStatus.CLAIMED },
    select: {
      id: true,
      bodyType: true,
      vehicleTypeSpecId: true,
      vehicleTypeSpec: {
        select: {
          maxPayloadKg: true,
          cargoLengthM: true,
          cargoWidthM: true,
          cargoHeightM: true,
        },
      },
      cargoWeightKg: true,
      cargoLengthM: true,
      cargoWidthM: true,
      cargoHeightM: true,
    },
  });

  if (!order) {
    return NextResponse.json(
      { error: t("common.shared.orderNotFound") },
      { status: 404 },
    );
  }

  // Scoped by roster membership, so this returns nothing for an independent
  // driver or one on another company's roster.
  const driverProfile = await prisma.driverProfile.findFirst({
    where: { userId: driverUserId, companyId: company.id },
    select: { id: true },
  });

  if (!driverProfile) {
    return NextResponse.json(
      { error: t("common.shared.driverNotFound") },
      { status: 404 },
    );
  }

  // Scoped by owner, so this returns nothing for another company's vehicle or
  // for one owned by an independent driver.
  //
  // Both capacity sources are selected because `capabilityOf` needs both: this
  // vehicle's OWN driver-declared `payloadKg`/`cargoLengthM`/`cargoWidthM`/
  // `cargoHeightM`, preferred per field, with the class spec as the fallback
  // wherever one is null. Selecting the spec alone would make this route
  // systematically stricter than the claim that preceded it — `model Vehicle`
  // records a submit-time check forcing a declared `payloadKg` to be at or above
  // its class spec's `maxPayloadKg` — and refuse dispatches for loads the fleet
  // can genuinely take. The accept route selects exactly this pair for exactly
  // this reason.
  //
  // `vehicleTypeSpec.bodyTypes` is selected for the substitution check below and
  // is the one field here that is not a capacity figure: it is which load spaces
  // this vehicle's class offers, which no amount of payload stands in for.
  // `vehicleTypeSpecId` is selected for one purpose only: `meetsBookedClass`'s
  // identity clause. Nothing here compares the two ids by hand.
  const vehicle = await prisma.vehicle.findFirst({
    where: { id: vehicleId, companyId: company.id },
    select: {
      id: true,
      vehicleTypeSpecId: true,
      payloadKg: true,
      cargoLengthM: true,
      cargoWidthM: true,
      cargoHeightM: true,
      vehicleTypeSpec: {
        select: {
          maxPayloadKg: true,
          cargoLengthM: true,
          cargoWidthM: true,
          cargoHeightM: true,
          bodyTypes: true,
        },
      },
      // The review row for this vehicle, or null for a vehicle that predates
      // business applications (admin-created, or added through the fleet form).
      // Singular, because `BusinessApplicationVehicle.vehicleId` is `@unique`.
      applicationVehicle: { select: { status: true } },
    },
  });

  if (!vehicle) {
    return NextResponse.json(
      { error: t("common.shared.vehicleNotFound") },
      { status: 404 },
    );
  }

  // **The four refusals, now asked as one question.** Approval, the booked-class
  // floor, the body type and the cargo fit were four inline blocks here, each
  // returning its own `NextResponse`. They are unchanged in content, order and
  // precedence — `src/lib/orders/dispatch-fit.ts` is a transcription of them —
  // and the only thing that moved is where they are written down.
  //
  // **The reason they moved is the dispatch dialog.** Its vehicle picker has to
  // tell a dispatcher which of the fleet can take this load, and why the rest
  // cannot, *before* anything is submitted. Re-deriving that rule in the UI
  // would be a second copy of it, free to drift from this handler — a picker
  // offering a vehicle this endpoint then bounces, or hiding one it would have
  // accepted. `GET .../dispatch-options` feeds the dialog from the very function
  // this refusal is computed by, so the two cannot disagree by construction
  // rather than by vigilance. Same argument, and the same failure history, as
  // `hasDeclaredEnvelope` and `driverVehiclesWhere`.
  //
  // The precedence the old blocks encoded is preserved by that function and
  // documented on it: approval is tested first, so a vehicle that is both
  // unapproved and unfit for the booking is still reported as unapproved.
  //
  // **The booked class is a floor, not an identity.** This was
  // `vehicle.vehicleTypeSpecId !== order.vehicleTypeSpecId` — a dispatcher could
  // only ever assign a vehicle of the one exact class the client picked — which
  // read the booking form's step 5, titled *"Recommended vehicle"*, as a
  // guarantee that one specific model turns up. It never was one: the class is
  // what the fare was quoted on and the minimum the client is owed, so the
  // promise forbids assigning *less* than they paid for and nothing more. A
  // client booked an MPV (400 kg, 1.8 x 1.3 x 1.1 m, DRY_BOX) and a Minivan
  // (500 kg, 2 x 1.4 x 1.3 m, DRY_BOX) that beats it on every axis could not be
  // assigned, on an order no MPV exists on the platform to serve.
  //
  // The same two tests the claim route applies to the fleet, applied here to the
  // one vehicle being assigned, so a dispatcher cannot assign a vehicle that
  // could not have claimed the load. They are two tests because a bigger hold is
  // not the same promise as the right *kind* of hold: `meetsBookedClass` is the
  // four-axis floor plus an identity clause for a vehicle of the booked class
  // itself (registration floors only `payloadKg`, so such a vehicle can measure
  // under its own class and must not be refused its own work), `offersBodyType`
  // is the load space (a null `bodyType` on the order asked for no particular
  // body and imposes no requirement).
  //
  // Both come from `@/lib/orders/class-substitution`, read by `GET /api/loads`
  // and both claim routes as well — one definition of "may this vehicle fulfil
  // this booking", for the same reason `vehicle-fit.ts` is one definition of
  // "fits". The booked side goes through `specCapability` and never through the
  // four spec columns read by hand, because `capabilityOf` is where
  // `cargoHeightM: 0` becomes `Infinity` for an open bed; a literal would give a
  // flatbed booking a height floor of zero that anything clears.
  // The third check, independent of the two above — and
  // the one the claim endpoint's optimism was sold against.
  //
  // **Clearing the booked class is not a fit check.** The substitution rule says
  // the company sent a vehicle at least as big as the *class* the client booked
  // and offering the right body; it says nothing about whether this particular
  // truck can carry this particular load. The two came apart the moment
  // `capabilityOf` started resolving each vehicle's own declared `payloadKg` and
  // hold dimensions ahead of its class figures — two trucks of one class no
  // longer have the same capacity — and they stay apart under substitution for a
  // second reason: a load can be oversized for the class it was booked as, in
  // which case a vehicle that merely meets that class still cannot take it.
  //
  // That gap had a concrete victim. `POST .../claim` filters the load against
  // `widestCapability` — the per-axis maximum across the fleet's type-matching
  // trucks — which knowingly describes a composite vehicle that may not exist:
  // in a two-truck fleet whose heaviest truck is not its longest, it reports the
  // heavy truck's payload beside the long truck's length. That optimism is right
  // for a claim, and its own doc comment justifies it by promising this handler
  // catches the mismatch: *"the company names a real vehicle at dispatch and
  // sees any mismatch there, at a desk, before anything rolls."* Until now no
  // such check existed, so the composite vehicle went unchallenged all the way
  // to the dock and the driver discovered it there — the exact failure
  // `loadFits` was written to prevent, with the fuel and the wasted trip already
  // spent. This block is that promise, kept.
  //
  // Same trio as `GET /api/loads`, the accept route and the claim route:
  // `capabilityOf` + `loadFits` from `src/lib/orders/vehicle-fit.ts`, the one
  // and only definition of "fits" in the codebase. Refusing here costs a
  // dispatcher one re-assignment at a desk, which is precisely the cheap failure
  // the claim endpoint traded for.
  //
  // **The null pre-check is `hasDeclaredEnvelope`, the same exported predicate
  // the claim and accept routes and the board all read, for the same reason.**
  // `loadFits` resolves a null load dimension to "does not fit", which is wrong
  // here: this is also the legacy dispatch path, and every order claimed before
  // cargo capture existed has null weight and dimensions. Applying that rule
  // would strand all of them in CLAIMED, undispatchable by the same endpoint
  // that has always dispatched them. So an order with no declared cargo AT ALL
  // skips the check (there is nothing to measure), and an order declaring any
  // cargo is measured exactly as the board measures it — including the
  // all-or-nothing rule under which a partially declared load does not fit. That
  // case cannot strand a dispatcher, because the claim route applies the
  // identical rule one step earlier.
  //
  // Written out inline in all four places until `GET /api/loads` was found to
  // have quietly disagreed with the other three — listing nothing where they
  // claimed happily. One exported predicate is what keeps that fixed.
  //
  // `isDispatchApproved` is that same argument applied to the review verdict:
  // the grandfathering rule (no review row at all is permitted) was written out
  // here, in the Driver Hub's `dispatchable` field and — as a `where` clause —
  // in `visibleVehicleTypeWhere`. The first two now read the one predicate.
  const { verdict } = dispatchVerdictFor(
    {
      vehicleTypeSpecId: vehicle.vehicleTypeSpecId,
      approved: isDispatchApproved(vehicle.applicationVehicle),
      payloadKg: vehicle.payloadKg,
      cargoLengthM: vehicle.cargoLengthM,
      cargoWidthM: vehicle.cargoWidthM,
      cargoHeightM: vehicle.cargoHeightM,
      vehicleTypeSpec: vehicle.vehicleTypeSpec,
    },
    {
      bodyType: order.bodyType,
      cargo: {
        weightKg: order.cargoWeightKg,
        lengthM: order.cargoLengthM,
        widthM: order.cargoWidthM,
        heightM: order.cargoHeightM,
      },
      bookedClass: bookedClassFor(order),
    },
  );

  // One refusal per non-`FITS` verdict, with the copy this handler has always
  // returned. The narrowing is what makes `DISPATCH_REFUSALS` exhaustive: a new
  // verdict kind is a typecheck failure at the table above rather than a
  // silently unhandled case that falls through to a successful dispatch.
  if (verdict.kind !== "FITS") {
    return NextResponse.json(
      { error: t(DISPATCH_REFUSALS[verdict.kind]) },
      { status: 400 },
    );
  }

  // Carrier-only response — see `CARRIER_ORDER_PARTY_SELECT`'s doc comment;
  // never `ORDER_PARTY_SELECT` here. The company is the carrier on the order it
  // is dispatching, entitled to its own payout and to nothing about what the
  // client paid to get it.
  const updated = await prisma.order.update({
    where: { id },
    data: {
      driverId: driverUserId,
      vehicleId: vehicle.id,
      status: OrderStatus.ACCEPTED,
      ...orderLifecycleTimes("COMPANY_DISPATCH"),
    },
    select: CARRIER_ORDER_PARTY_SELECT,
  });

  // A driver and vehicle are now on the job: tell the client. The company's
  // claim (no driver yet) sends nothing; this is the email for it. Queued for
  // after the response; never throws.
  await sendOrderEmail(id, "DRIVER_ASSIGNED");

  return NextResponse.json(updated, { status: 200 });
}
