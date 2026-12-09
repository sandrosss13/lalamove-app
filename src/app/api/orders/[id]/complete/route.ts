import { NextResponse } from "next/server";
import { OrderStatus } from "@prisma/client";

import { getRequestTranslations } from "@/i18n/request-locale";
import { auth } from "@/lib/auth";
import { sendOrderEmail } from "@/lib/email/order-emails/send";
import { runMatchingWithinBudget } from "@/lib/background/request-budget";
import { dispatchOfferForDriver } from "@/lib/offers/dispatch";
import { CARRIER_ORDER_PARTY_SELECT } from "@/lib/order-response-select";
import {
  orderActionError,
  passwordChangeRefusal,
} from "@/lib/orders/action-errors";
import {
  MAX_RECEIVED_BY_LENGTH,
  parseCompletionBody,
  type CompletionBodyError,
} from "@/lib/orders/completion";
import {
  isPodWaived,
  podCompletionDenial,
  type PodCompletionDenial,
} from "@/lib/orders/pod-rules";
import { prisma } from "@/lib/prisma";
import { creditWalletForOrderSafely } from "@/lib/wallet/ledger";

/** The message key each missing piece of proof is localised from. */
const POD_DENIAL_MESSAGE_KEYS: Record<PodCompletionDenial, string> = {
  POD_PHOTO_REQUIRED: "errors.ordersComplete.photoRequired",
  POD_SIGNATURE_REQUIRED: "errors.ordersComplete.signatureRequired",
};

/** The message key each body refusal is localised from. */
const BODY_ERROR_MESSAGE_KEYS: Record<CompletionBodyError, string> = {
  NOT_AN_OBJECT: "common.shared.requestBodyMustBeAJson",
  RECEIVED_BY_NOT_STRING: "errors.ordersComplete.receivedByMustBeStringOrNull",
  RECEIVED_BY_TOO_LONG: "errors.ordersComplete.receivedByTooLong",
};

/**
 * POST /api/orders/[id]/complete — the assigned driver closes their delivery
 * (IN_TRANSIT → COMPLETED).
 *
 * ## No time charges
 *
 * Completion charges and pays nothing. Vehicle waiting overtime and helper
 * overtime were removed, so `overtimeFee`, `helperOvertimeFee` and
 * `overtimeDriverPayout` keep their default `0`, and the quoted fare is the
 * whole bill. For backward compatibility with the driver app and older
 * clients, the legacy `waitingMinutes`, `pickupHelperMinutes` and
 * `dropoffHelperMinutes` body fields are still accepted in any shape — and
 * ignored: never a 400, never stored. See `src/lib/orders/completion.ts`.
 *
 * The body also accepts an optional `receivedBy`, the name of whoever took
 * delivery, collected in the job sheet's confirmation dialog. It is optional in the API because it is optional in the dialog: a
 * driver who did not catch a name must still be able to close the job, so a
 * missing `receivedBy` is a valid completion and never a 400. It changes no
 * money and no state — it is recorded exactly as given, trimmed — and it is not
 * itself proof of delivery.
 *
 * ## Proof of delivery
 *
 * The proof is one to three photos and the recipient's signature, registered
 * beforehand through `POST /api/orders/[id]/pod` while the order is
 * `IN_TRANSIT`. **This route refuses to complete without them** — 409
 * `POD_PHOTO_REQUIRED`, then 409 `POD_SIGNATURE_REQUIRED` — and the body is
 * unchanged: the proof is read from the database, never sent here.
 *
 * Required by default, for every caller, with one declared exemption: the web
 * hub's job sheet has no capture step (the design draws the camera and the
 * signature pad for the phone only), so its dialog sends the
 * `x-pod-waiver: web-hub` header and completes as it always has. See
 * `POD_WAIVER_HEADER` in `src/lib/orders/pod-rules.ts` for why that is an
 * exemption and not a security boundary, and when it goes.
 *
 * The check and the status change share one transaction under the order's row
 * lock — the same lock every POD write takes — so a photo cannot be deleted
 * between "there is one" and "completed".
 *
 * Every refusal carries a stable `code` beside the localised `error` (see
 * `OrderActionErrorCode`); the wording and statuses of the refusals that
 * existed before are unchanged.
 *
 * It is deliberately absent from the response. `CARRIER_ORDER_PARTY_SELECT` is
 * the shape all six lifecycle endpoints answer with, and adding a column to it
 * for one route's benefit widens the other five as well. The only caller that
 * wants the value back is the job sheet, which re-reads the order through
 * `getHubJobSheet` (`src/lib/dashboard/hub/job-sheet.ts`) on the refresh that
 * follows this call — and which already has the string, having just sent it.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const t = await getRequestTranslations();

  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return orderActionError(
      t("common.shared.unauthorized"),
      "UNAUTHENTICATED",
      401,
    );
  }

  const passwordRefusal = passwordChangeRefusal(session.user, t);
  if (passwordRefusal) {
    return passwordRefusal;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return orderActionError(
      t("common.shared.requestBodyMustBeValidJson"),
      "INVALID_REQUEST",
      400,
    );
  }

  const parsed = parseCompletionBody(rawBody);
  if ("error" in parsed) {
    return orderActionError(
      t(BODY_ERROR_MESSAGE_KEYS[parsed.error], {
        max: MAX_RECEIVED_BY_LENGTH,
      }),
      "INVALID_REQUEST",
      400,
    );
  }

  const { receivedBy } = parsed.data;
  const { id } = await params;

  const order = await prisma.order.findUnique({
    where: { id },
    select: {
      id: true,
      driverId: true,
      status: true,
    },
  });

  if (!order) {
    return orderActionError(t("common.shared.orderNotFound"), "NOT_FOUND", 404);
  }

  if (order.driverId !== session.user.id) {
    return orderActionError(
      t("common.shared.youAreNotAssignedToThis"),
      "NOT_ASSIGNED",
      403,
    );
  }

  const invalidState = () =>
    orderActionError(
      t("errors.ordersComplete.thisDeliveryCannotBeCompletedRight"),
      "INVALID_STATE",
      409,
    );

  if (order.status !== OrderStatus.IN_TRANSIT) {
    return invalidState();
  }

  const proofWaived = isPodWaived(request.headers);

  const outcome = await prisma.$transaction(async (tx) => {
    // The lock every POD write also takes (`lockOrderForPod`): from here to the
    // commit no photo can be added or removed and no second completion can run.
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${id} FOR UPDATE`;

    const locked = await tx.order.findUnique({
      where: { id },
      select: {
        status: true,
        podSignaturePath: true,
        _count: { select: { podPhotos: true } },
      },
    });

    // Re-checked under the lock: the read above was a pre-check for readable
    // refusals, and a second device may have completed the job since.
    if (!locked || locked.status !== OrderStatus.IN_TRANSIT) {
      return { kind: "INVALID_STATE" } as const;
    }

    if (!proofWaived) {
      const denial = podCompletionDenial({
        photoCount: locked._count.podPhotos,
        hasSignature: locked.podSignaturePath !== null,
      });

      if (denial !== null) {
        return { kind: "PROOF_MISSING", denial } as const;
      }
    }

    // No money is written: the overtime columns keep their default `0` (time
    // charges were removed), and the legacy minute fields are not stored.
    const updated = await tx.order.update({
      where: { id },
      data: {
        status: OrderStatus.COMPLETED,
        completedAt: new Date(),
        // Written unconditionally, `null` included. This is the only write path
        // for the column and it only ever runs once per order — the IN_TRANSIT
        // guard above makes a second completion a 409 — so there is no earlier
        // value a null here could erase.
        receivedBy,
      },
      // Carrier-only response — see `CARRIER_ORDER_PARTY_SELECT`'s doc comment;
      // never `ORDER_PARTY_SELECT` here. Only the order's assigned driver reaches
      // this update. It still carries `waitingMinutes` and
      // `overtimeDriverPayout` (null / 0 now) for clients that read them.
      select: CARRIER_ORDER_PARTY_SELECT,
    });

    return { kind: "COMPLETED", updated } as const;
  });

  if (outcome.kind === "INVALID_STATE") {
    return invalidState();
  }

  if (outcome.kind === "PROOF_MISSING") {
    return orderActionError(
      t(POD_DENIAL_MESSAGE_KEYS[outcome.denial]),
      outcome.denial,
      409,
    );
  }

  // The job is done: credit the driver's wallet **if** a payment gateway has
  // already confirmed the client's payment — or, for an invoice order, at once:
  // the company pays the invoice after delivery and the driver does not wait
  // for it (see `walletCreditDecisionFor`). No card gateway is integrated, so
  // today a card job credits nothing here. When a confirmation arrives after
  // completion instead, `confirmGatewayPayment` makes the same call. Never throws: the completion has committed and is what this request
  // reports, and the credit is idempotent, so a failure here is recoverable.
  await creditWalletForOrderSafely(id);

  // The client's "delivered" email, with the final total. Only an outcome of
  // COMPLETED reaches here. Queued for after the response; never throws.
  await sendOrderEmail(id, "ORDER_DELIVERED");

  // The driver is free again: offer them the best load waiting on the board.
  // Never throws — the completion above has committed and is what this
  // request reports. A driver who went offline meanwhile is offered nothing.
  //
  // Within the matching budget only: a slow match is finished after the
  // response rather than holding "Delivered" open — see
  // `runMatchingWithinBudget`. (The wallet credit above is *not* budgeted: it
  // is the driver's money, one short transaction, and is worth the wait.)
  const userId = session.user.id;

  await runMatchingWithinBudget(() => dispatchOfferForDriver(userId));

  return NextResponse.json(outcome.updated, { status: 200 });
}
