-- Zomo IDs: a permanent, human-readable number for every client, driver and
-- guest, displayed as `IC-100001` (prefix derived at display time by
-- `src/lib/zomo-id.ts`; only the number is stored).
--
-- Additive only, and safe to apply while the previous deployment keeps serving
-- traffic (`scripts/migrate-deploy.mjs` runs this ahead of `next build`):
--
--   * every new column ends up with a database default drawing from the
--     sequence, so an insert from code that has never heard of `zomoNumber`
--     still gets a valid, unique number;
--   * `Order.guestClientId` stays nullable, so old code writing a guest order
--     without it is still valid (it is simply left unlinked);
--   * the add-nullable / backfill / constrain sequence below runs as one
--     statement batch, which Postgres executes as a single implicit
--     transaction, and the `ALTER TABLE`s hold their locks until it commits —
--     so no row can be inserted between the backfill and the `SET DEFAULT` and
--     slip through with a null number.
--
-- Numbering: one sequence for all three kinds of account, so a number alone
-- identifies exactly one of them. Existing profiles are numbered first, clients
-- and drivers interleaved in one `(createdAt, id)` order; existing guests after
-- them, by the date of each phone's first order.

-- CreateSequence
-- `AS integer` so the sequence can never issue a value the `INTEGER` columns
-- below cannot hold. Starts at 100001 so every ID is six digits from day one.
CREATE SEQUENCE "zomo_account_number_seq" AS INTEGER START WITH 100001 INCREMENT BY 1;

-- AlterTable
-- Nullable for now: the backfill below fills them, then they are constrained.
ALTER TABLE "ClientProfile" ADD COLUMN "zomoNumber" INTEGER;
ALTER TABLE "DriverProfile" ADD COLUMN "zomoNumber" INTEGER;

-- Backfill clients and drivers together, earliest account first.
--
-- `row_number()`, NOT `nextval` per row — see
-- `20260908120000_driver_load_board`: the planner does not promise to evaluate a
-- volatile function in a subquery's `ORDER BY` order, and on a large table the
-- numbers come out scrambled. A window function is ranked over an ordered frame
-- by definition. `"id"` then the table tag break `createdAt` ties, so the
-- assignment is deterministic and the migration reproducible.
--
-- One statement with a data-modifying CTE, so both tables are numbered from the
-- same ranking rather than from two rankings that could disagree.
--
-- 100000 + rn because `row_number()` is 1-based and the first account must land
-- on 100001, the sequence's own START WITH.
WITH ranked AS (
  SELECT
    "kind",
    "id",
    100000 + row_number() OVER (ORDER BY "createdAt" ASC, "id" ASC, "kind" ASC) AS "number"
  FROM (
    SELECT 'C' AS "kind", "id", "createdAt" FROM "ClientProfile"
    UNION ALL
    SELECT 'D' AS "kind", "id", "createdAt" FROM "DriverProfile"
  ) accounts
),
clients AS (
  UPDATE "ClientProfile" c
  SET "zomoNumber" = ranked."number"
  FROM ranked
  WHERE ranked."kind" = 'C' AND c."id" = ranked."id"
  RETURNING 1
)
UPDATE "DriverProfile" d
SET "zomoNumber" = ranked."number"
FROM ranked
WHERE ranked."kind" = 'D' AND d."id" = ranked."id";

-- CreateTable
CREATE TABLE "GuestClient" (
  "id"         TEXT NOT NULL,
  "phone"      TEXT NOT NULL,
  "zomoNumber" INTEGER NOT NULL,
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "GuestClient_pkey" PRIMARY KEY ("id")
);

-- One guest per distinct phone on an existing guest order, numbered after every
-- profile above, in the order each phone first booked (phone breaks ties).
-- `guestPhone` is already E.164 — `POST /api/orders/[id]/pay` stores it through
-- `normalizePhoneNumber`, the same function the new code upserts by — so equal
-- strings are the same guest. `clientId IS NULL` because only a guest order is
-- a guest's: an account order never carries `guestPhone`, and if one somehow
-- did, it must not mint a guest identity for a signed-in client.
--
-- The guest's `createdAt` is their first order's, which is when they first
-- became known. Ids are `gen_random_uuid()::text`, as in
-- `20261023100000_marketing_consent`: SQL has no cuid, and the column only
-- needs to be a unique string.
INSERT INTO "GuestClient" ("id", "phone", "zomoNumber", "createdAt")
SELECT
  gen_random_uuid()::text,
  guests."guestPhone",
  100000
    + (SELECT count(*) FROM "ClientProfile")
    + (SELECT count(*) FROM "DriverProfile")
    + row_number() OVER (ORDER BY guests."firstOrderAt" ASC, guests."guestPhone" ASC),
  guests."firstOrderAt"
FROM (
  SELECT "guestPhone", min("createdAt") AS "firstOrderAt"
  FROM "Order"
  WHERE "guestPhone" IS NOT NULL AND "clientId" IS NULL
  GROUP BY "guestPhone"
) guests;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN "guestClientId" TEXT;

-- Link every existing guest order to its guest.
UPDATE "Order" o
SET "guestClientId" = g."id"
FROM "GuestClient" g
WHERE o."guestPhone" = g."phone" AND o."clientId" IS NULL;

-- Advance the sequence past every number the backfills consumed. Neither
-- called `nextval`, so without this the defaults below would start issuing
-- 100001 again and collide on the unique indexes. `setval` sets `last_value`
-- (is_called true), so the next draw is 100001 + count — and on an empty
-- database it leaves the sequence at 100000, so the first account still gets
-- 100001.
SELECT setval(
  'zomo_account_number_seq',
  100000
    + (SELECT count(*) FROM "ClientProfile")
    + (SELECT count(*) FROM "DriverProfile")
    + (SELECT count(*) FROM "GuestClient")
);

-- Attach the defaults only now, after the backfill has numbered the existing
-- rows in creation order. Postgres stores each as
-- `nextval('zomo_account_number_seq'::regclass)`, which Prisma reads back as
-- `@default(autoincrement())` — hence that spelling in the schema, see
-- `DriverProfile.zomoNumber`.
ALTER TABLE "ClientProfile"
  ALTER COLUMN "zomoNumber" SET DEFAULT nextval('zomo_account_number_seq'),
  ALTER COLUMN "zomoNumber" SET NOT NULL;
ALTER TABLE "DriverProfile"
  ALTER COLUMN "zomoNumber" SET DEFAULT nextval('zomo_account_number_seq'),
  ALTER COLUMN "zomoNumber" SET NOT NULL;
ALTER TABLE "GuestClient"
  ALTER COLUMN "zomoNumber" SET DEFAULT nextval('zomo_account_number_seq');

-- CreateIndex
CREATE UNIQUE INDEX "ClientProfile_zomoNumber_key" ON "ClientProfile"("zomoNumber");
CREATE UNIQUE INDEX "DriverProfile_zomoNumber_key" ON "DriverProfile"("zomoNumber");
CREATE UNIQUE INDEX "GuestClient_phone_key" ON "GuestClient"("phone");
CREATE UNIQUE INDEX "GuestClient_zomoNumber_key" ON "GuestClient"("zomoNumber");
CREATE INDEX "Order_guestClientId_idx" ON "Order"("guestClientId");

-- AddForeignKey
-- `SET NULL`: removing a guest row must never take order history with it.
ALTER TABLE "Order"
  ADD CONSTRAINT "Order_guestClientId_fkey"
  FOREIGN KEY ("guestClientId") REFERENCES "GuestClient"("id") ON DELETE SET NULL ON UPDATE CASCADE;
