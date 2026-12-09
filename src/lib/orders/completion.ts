/**
 * The body rules of closing a delivery (`POST /api/orders/[id]/complete`),
 * with nothing else attached.
 *
 * Deliberately free of runtime imports — no `server-only`, no Prisma, no Next —
 * so `tests/order-completion.spec.ts` can pin every rule without a server or a
 * database, the arrangement `pod-rules.ts` has.
 *
 * ## No time charges
 *
 * Completion used to settle two after-the-fact charges from minutes the driver
 * reported: vehicle waiting overtime (`waitingMinutes` beyond the vehicle
 * type's `freeLoadingMinutes`, into `Order.overtimeFee`) and helper overtime
 * (`pickupHelperMinutes` / `dropoffHelperMinutes` beyond the included hour,
 * into `Order.helperOvertimeFee`). Both were removed: there is no time limit
 * on loading, waiting or helper work, and nothing is billed or paid for it.
 *
 * Completion therefore writes no money at all. The overtime columns keep their
 * default `0` on every new order, and only historic orders carry a non-zero
 * value — every display shows those lines only when they are above zero.
 *
 * ## Backward compatibility
 *
 * The separate driver app (and any older web client) still sends
 * `waitingMinutes` and, on some jobs, the two helper-minute fields. They are
 * accepted in any shape and ignored: never a 400, never stored, never charged.
 */

/**
 * How long a recipient's name may be.
 *
 * A cap rather than no cap, because this is free text a driver types on a phone
 * and nothing downstream truncates it. Generous rather than tight: the field
 * collects "who did you hand it to", and in Georgia that is routinely a full
 * name plus a role or a department in mixed Georgian and Latin script, which
 * runs long. Matched to `MAX_TITLE_LENGTH` in the admin content routes, the
 * closest existing precedent for a short free-text column.
 *
 * Counted in UTF-16 code units, as every other `MAX_*_LENGTH` in this API is.
 */
export const MAX_RECEIVED_BY_LENGTH = 200;

/** Why a completion body was refused; each maps to a localised message. */
export type CompletionBodyError =
  "NOT_AN_OBJECT" | "RECEIVED_BY_NOT_STRING" | "RECEIVED_BY_TOO_LONG";

/**
 * Parse a completion body. Hand-rolled, consistent with the rest of the API
 * (the project deliberately uses no validation library).
 *
 * `receivedBy` is optional in every sense: absent, `null`, and a string that is
 * empty once trimmed all resolve to `null`. A driver who does not catch the
 * recipient's name must still be able to close the delivery, so the only way
 * it produces a refusal is by being the wrong type or unreasonably long.
 *
 * Every other field — notably the legacy `waitingMinutes`,
 * `pickupHelperMinutes` and `dropoffHelperMinutes` — is ignored whatever its
 * value (see this module's doc comment).
 */
export function parseCompletionBody(
  body: unknown,
): { data: { receivedBy: string | null } } | { error: CompletionBodyError } {
  if (typeof body !== "object" || body === null) {
    return { error: "NOT_AN_OBJECT" };
  }

  const { receivedBy } = body as Record<string, unknown>;

  if (receivedBy === undefined || receivedBy === null) {
    return { data: { receivedBy: null } };
  }

  if (typeof receivedBy !== "string") {
    return { error: "RECEIVED_BY_NOT_STRING" };
  }

  const trimmed = receivedBy.trim();
  if (trimmed.length > MAX_RECEIVED_BY_LENGTH) {
    return { error: "RECEIVED_BY_TOO_LONG" };
  }

  // An empty box in the dialog means "not recorded", not an empty string in
  // the column — see `Order.receivedBy`.
  return { data: { receivedBy: trimmed === "" ? null : trimmed } };
}
