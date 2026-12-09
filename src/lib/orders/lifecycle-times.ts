/**
 * Which of `Order.claimedAt` / `acceptedAt` / `cancelledAt` a status
 * transition writes. Spread the result into the `data` of the very statement
 * that changes the status, so the time and the transition can never disagree.
 *
 * Pure (no Prisma values, no server-only) so `tests/order-lifecycle-times.spec.ts`
 * can pin every case.
 */

export type OrderLifecycleTransition =
  /** A driver takes a PENDING load: `PENDING -> ACCEPTED` in one step. */
  | "DRIVER_CLAIM"
  /** A logistics company claims a PENDING load: `PENDING -> CLAIMED`. */
  | "COMPANY_CLAIM"
  /** A company dispatches its claimed order to a driver: `CLAIMED -> ACCEPTED`. */
  | "COMPANY_DISPATCH"
  /** Any move to `CANCELLED`. */
  | "CANCEL"
  /**
   * Back on the open market (`CLAIMED`/`ACCEPTED -> PENDING`). No code path
   * does this today; the rule is fixed here so one added later stays honest:
   * the claim it undoes is gone, so its times are cleared.
   */
  | "RETURN_TO_MARKET";

export type OrderLifecycleTimes = {
  claimedAt?: Date | null;
  acceptedAt?: Date | null;
  cancelledAt?: Date | null;
};

export function orderLifecycleTimes(
  transition: OrderLifecycleTransition,
  now: Date = new Date(),
): OrderLifecycleTimes {
  switch (transition) {
    case "DRIVER_CLAIM":
      // A driver's claim is also the acceptance: one act, one instant.
      return { claimedAt: now, acceptedAt: now };
    case "COMPANY_CLAIM":
      return { claimedAt: now };
    case "COMPANY_DISPATCH":
      // `claimedAt` stays the company's claim.
      return { acceptedAt: now };
    case "CANCEL":
      // Claim/accept times are history and stay.
      return { cancelledAt: now };
    case "RETURN_TO_MARKET":
      return { claimedAt: null, acceptedAt: null };
  }
}
