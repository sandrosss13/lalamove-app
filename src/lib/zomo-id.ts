/**
 * **Zomo IDs** — the permanent, human-readable account number every client,
 * driver and guest is given, shown as `IC-100001`: a letter prefix, a dash and
 * the number.
 *
 * Only the **number** is stored (`ClientProfile.zomoNumber`,
 * `DriverProfile.zomoNumber`, `GuestClient.zomoNumber`). All three draw from
 * one Postgres sequence, `zomo_account_number_seq`, so a number is unique
 * across every kind of account and on its own identifies exactly one of them —
 * which is what lets a search take the number and ignore the letters.
 *
 * The **prefix is derived here, at display time**, from the account's current
 * type. The number never changes; the letters follow the account. A driver who
 * joins a fleet goes from `ZI-100004` to `ZBD-100004` and back again if they
 * leave, and a support agent who has the old ID to hand still finds them,
 * because `parseZomoId` hands back the number either way.
 *
 * Prefixes, as decided by the business:
 *
 * | Account                                   | Prefix |
 * | ----------------------------------------- | ------ |
 * | Client, INDIVIDUAL                         | `IC`   |
 * | Client, BUSINESS                           | `BC`   |
 * | Driver added by a fleet (`companyId` set)  | `ZBD`  |
 * | Driver, INDIVIDUAL                         | `ZI`   |
 * | Driver, INDIVIDUAL_ENTREPRENEUR            | `ZE`   |
 * | Driver, BUSINESS                           | `ZB`   |
 * | Guest (order placed without an account)    | `GC`   |
 *
 * `ZBD` outranks the driver's own `accountType`: a fleet's driver is the
 * fleet's, whatever they registered as.
 *
 * **Pure, and must stay pure**: no `server-only`, no Prisma *values* (the
 * Prisma imports below are type-only and erased), no next-intl. Admin client
 * components import it, and `tests/zomo-id.spec.ts` asserts it with no browser
 * and no database.
 */

import type { ClientAccountType, DriverAccountType } from "@prisma/client";

/** Every prefix a Zomo ID can carry. */
export type ZomoIdPrefix = "IC" | "BC" | "ZI" | "ZE" | "ZB" | "ZBD" | "GC";

/**
 * The first number `zomo_account_number_seq` issues (its `START WITH`, see
 * `prisma/migrations/20261212120000_zomo_ids`). Six digits from the start, so
 * every ID is the same length for the foreseeable future.
 */
export const ZOMO_NUMBER_START = 100001;

/**
 * The largest number `parseZomoId` accepts: Postgres `integer`'s maximum, the
 * column type of every `zomoNumber`. A longer string of digits can name no
 * account, and passing it to Prisma as an `Int` filter would fail the query
 * rather than match nothing.
 */
export const ZOMO_NUMBER_MAX = 2_147_483_647;

const CLIENT_PREFIX: Record<ClientAccountType, ZomoIdPrefix> = {
  INDIVIDUAL: "IC",
  BUSINESS: "BC",
};

const DRIVER_PREFIX: Record<DriverAccountType, ZomoIdPrefix> = {
  INDIVIDUAL: "ZI",
  INDIVIDUAL_ENTREPRENEUR: "ZE",
  BUSINESS: "ZB",
};

/** The prefix a guest's ID carries. */
export const GUEST_ZOMO_ID_PREFIX: ZomoIdPrefix = "GC";

/** The fleet-driver prefix, which overrides the driver's `accountType`. */
export const FLEET_DRIVER_ZOMO_ID_PREFIX: ZomoIdPrefix = "ZBD";

/** `IC-100001` — the display form, for any prefix and number. */
export function formatZomoId(prefix: ZomoIdPrefix, zomoNumber: number): string {
  return `${prefix}-${zomoNumber}`;
}

/** `IC` for an individual client, `BC` for a business one. */
export function clientZomoIdPrefix(
  accountType: ClientAccountType,
): ZomoIdPrefix {
  return CLIENT_PREFIX[accountType];
}

/**
 * A driver's prefix: `ZBD` whenever they are on a fleet's roster
 * (`DriverProfile.companyId` set), otherwise by their own `accountType`.
 */
export function driverZomoIdPrefix(driver: {
  accountType: DriverAccountType;
  companyId: string | null;
}): ZomoIdPrefix {
  return driver.companyId !== null
    ? FLEET_DRIVER_ZOMO_ID_PREFIX
    : DRIVER_PREFIX[driver.accountType];
}

/** A `ClientProfile`'s Zomo ID, e.g. `IC-100001` or `BC-100002`. */
export function formatClientZomoId(client: {
  accountType: ClientAccountType;
  zomoNumber: number;
}): string {
  return formatZomoId(
    clientZomoIdPrefix(client.accountType),
    client.zomoNumber,
  );
}

/** A `DriverProfile`'s Zomo ID, e.g. `ZI-100003` or `ZBD-100004`. */
export function formatDriverZomoId(driver: {
  accountType: DriverAccountType;
  companyId: string | null;
  zomoNumber: number;
}): string {
  return formatZomoId(driverZomoIdPrefix(driver), driver.zomoNumber);
}

/** A `GuestClient`'s Zomo ID, e.g. `GC-100005`. */
export function formatGuestZomoId(guest: { zomoNumber: number }): string {
  return formatZomoId(GUEST_ZOMO_ID_PREFIX, guest.zomoNumber);
}

/** What `parseZomoId` read: the prefix (null for a bare number) and number. */
export type ParsedZomoId = {
  prefix: ZomoIdPrefix | null;
  number: number;
};

/**
 * Any known prefix, then an optional dash, then the digits. `ZBD` is listed
 * before `ZB` so the alternation tries the longer one first — not strictly
 * needed (the regex would backtrack to it), but it states the intent.
 */
const ZOMO_ID_PATTERN = /^(ZBD|ZB|ZE|ZI|IC|BC|GC)?\s*-?\s*(\d+)$/;

/**
 * Read something a person typed as a Zomo ID: `IC-100001`, `ic100001`,
 * `zbd-100004`, `ZBD 100004`, or a bare `100001`. Case-insensitive, trimmed,
 * the dash optional. Returns null for anything else — an unknown prefix, a
 * number with no digits, zero, or a number too large to be any account's.
 *
 * The prefix is reported but **not checked against the account**: numbers are
 * unique across every kind of account, so callers search by `number` alone,
 * and a stale prefix (a driver who has since joined a fleet) still finds them.
 *
 * A bare number with no dash and no prefix is accepted too, since staff will
 * read back just the digits — callers OR it alongside their other matches
 * rather than treating it as the only interpretation.
 */
export function parseZomoId(input: string): ParsedZomoId | null {
  const match = ZOMO_ID_PATTERN.exec(input.trim().toUpperCase());
  if (!match) {
    return null;
  }

  const number = Number(match[2]);
  if (!Number.isSafeInteger(number) || number < 1 || number > ZOMO_NUMBER_MAX) {
    return null;
  }

  return { prefix: (match[1] as ZomoIdPrefix | undefined) ?? null, number };
}
