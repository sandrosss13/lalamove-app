-- Invoice clients: a client can pay by invoice (bank transfer) instead of by
-- card at checkout. See `ClientPaymentType` in schema.prisma and
-- `src/lib/orders/invoice-rules.ts`.
--
-- Additive only, and safe to apply while the previous deployment keeps serving
-- traffic on the shared database:
--
--   * a new enum type, which nothing old reads;
--   * two NOT NULL columns with a constant DEFAULT 'REGULAR' — Postgres fills
--     existing rows from the default without a table rewrite, and an insert
--     from code that has never heard of the columns still gets REGULAR, which
--     is exactly what every client and order has been until now;
--   * one nullable timestamp.
--
-- Nothing is backfilled: no client is invoiced until staff switch one in
-- admin, and no existing order changes how it was paid.

-- CreateEnum
CREATE TYPE "ClientPaymentType" AS ENUM ('REGULAR', 'INVOICE');

-- AlterTable
ALTER TABLE "ClientProfile" ADD COLUMN     "paymentType" "ClientPaymentType" NOT NULL DEFAULT 'REGULAR';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "invoiceSentAt" TIMESTAMP(3),
ADD COLUMN     "paymentType" "ClientPaymentType" NOT NULL DEFAULT 'REGULAR';
