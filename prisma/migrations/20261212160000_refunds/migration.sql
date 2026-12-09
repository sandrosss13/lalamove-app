-- Refunds recorded by hand on the admin order page, and staff cancellation's
-- driver notification.
--
--   * `Refund`: money returned to an order's client (`RF-10001`, from its own
--     sequence), with an optional charge to the order's driver;
--   * `WalletLedgerEntry.refundId`: the driver charge's `ADJUSTMENT` debit
--     points at its refund, unique, so a refund charges its driver at most
--     once;
--   * `DriverNotificationType.ORDER_CANCELLED`: the inbox entry a driver (or
--     the fleet) gets when staff cancel their order.
--
-- Additive only, and safe to apply while the previous deployment keeps serving
-- traffic on the shared database: a new table, a nullable column, a new enum
-- value nothing old writes. No backfill.

-- CreateSequence
-- `RF-` + this, as `Order.reference` is `GE-` + `order_reference_seq`.
CREATE SEQUENCE "refund_reference_seq" AS INTEGER START WITH 10001 INCREMENT BY 1;

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "DriverNotificationType" ADD VALUE 'ORDER_CANCELLED';

-- AlterTable
ALTER TABLE "WalletLedgerEntry" ADD COLUMN     "refundId" TEXT;

-- CreateTable
CREATE TABLE "Refund" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL DEFAULT ('RF-' || nextval('refund_reference_seq')),
    "orderId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "driverChargeAmount" DOUBLE PRECISION,
    "driverProfileId" TEXT,
    "status" "RefundStatus" NOT NULL DEFAULT 'PENDING',
    "createdById" TEXT NOT NULL,
    "completedById" TEXT,
    "cancelledById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- The sequence belongs to the column, so dropping the table drops it too.
ALTER SEQUENCE "refund_reference_seq" OWNED BY "Refund"."reference";

-- CreateIndex
CREATE UNIQUE INDEX "Refund_reference_key" ON "Refund"("reference");

-- CreateIndex
CREATE INDEX "Refund_orderId_createdAt_idx" ON "Refund"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "Refund_driverProfileId_idx" ON "Refund"("driverProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "WalletLedgerEntry_refundId_key" ON "WalletLedgerEntry"("refundId");

-- AddForeignKey
ALTER TABLE "WalletLedgerEntry" ADD CONSTRAINT "WalletLedgerEntry_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_driverProfileId_fkey" FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
