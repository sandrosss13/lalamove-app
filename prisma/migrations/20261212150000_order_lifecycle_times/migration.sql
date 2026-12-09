-- Order.claimedAt / acceptedAt / cancelledAt: the exact time an order was
-- claimed (company claim or driver claim), got its driver (driver claim or
-- company dispatch) and was cancelled. Each is written by the same statement
-- that makes the transition; the admin order log reads them.
--
-- No backfill: historical orders have no reliable source for these times
-- (`updatedAt` is overwritten by every later write, and only load-offer
-- accepts kept a `respondedAt`), so they stay NULL on every existing row.
--
-- Additive only, and safe to apply while the previous deployment keeps serving
-- traffic on the shared database: three nullable columns, no table rewrite.

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "acceptedAt" TIMESTAMP(3),
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "claimedAt" TIMESTAMP(3);
