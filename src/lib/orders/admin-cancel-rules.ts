/**
 * Staff cancelling an order from the admin order page
 * (`POST /api/admin/orders/[id]/cancel`): who may, from which statuses, and
 * what the request body must hold.
 *
 * Pure — no Prisma values, no `server-only`, no next-intl — so
 * `tests/admin-order-cancel-rules.spec.ts` pins it without a server.
 */

/** Mirrors the Prisma enum `OrderStatus`, spelled without Prisma. */
export type OrderStatusValue =
  | "INITIATED"
  | "PENDING"
  | "CLAIMED"
  | "ACCEPTED"
  | "IN_TRANSIT"
  | "COMPLETED"
  | "CANCELLED";

/** Staff roles that may cancel an order: the owner's decision, super admins only. */
export const ADMIN_CANCEL_ORDER_ROLES = ["SUPER_ADMIN"] as const;

/**
 * The statuses staff may cancel from: every status but the two terminal ones.
 *
 * An allow-list, not a `notIn` of `COMPLETED`/`CANCELLED`, for the reason the
 * company cancel route gives: a status added to `OrderStatus` later must be
 * made cancellable on purpose, not by omission. The route's conditional
 * update keys on this same list, so the check and the write cannot disagree.
 */
export const ADMIN_CANCELLABLE_STATUSES = [
  "INITIATED",
  "PENDING",
  "CLAIMED",
  "ACCEPTED",
  "IN_TRANSIT",
] as const satisfies readonly OrderStatusValue[];

/** Whether staff may cancel an order in `status`. */
export function isAdminCancellableStatus(status: string): boolean {
  return (ADMIN_CANCELLABLE_STATUSES as readonly string[]).includes(status);
}

/** The longest cancellation reason accepted. */
export const MAX_ADMIN_CANCEL_REASON_LENGTH = 1000;

/**
 * `{ reason: string }` — the reason is required: trimmed, non-empty, at most
 * `MAX_ADMIN_CANCEL_REASON_LENGTH` characters.
 */
export function parseAdminCancelBody(
  raw: unknown,
):
  | { reason: string }
  | { error: "INVALID_BODY" | "REASON_REQUIRED" | "REASON_TOO_LONG" } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { error: "INVALID_BODY" };
  }

  const reason = (raw as { reason?: unknown }).reason;

  if (typeof reason !== "string" || reason.trim() === "") {
    return { error: "REASON_REQUIRED" };
  }

  const trimmed = reason.trim();

  if (trimmed.length > MAX_ADMIN_CANCEL_REASON_LENGTH) {
    return { error: "REASON_TOO_LONG" };
  }

  return { reason: trimmed };
}
