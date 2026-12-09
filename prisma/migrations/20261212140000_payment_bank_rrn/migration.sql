-- Payment.bankRrn: the retrieval reference number (RRN) the acquiring bank
-- assigns to a card transaction, which bank statements and dispute requests
-- quote. Admin's Orders list filters on it ("Bank RRN").
--
-- No payment gateway is integrated yet, so nothing writes it: it stays NULL on
-- every row until a gateway integration records the bank's RRN.
--
-- Additive only, and safe to apply while the previous deployment keeps serving
-- traffic on the shared database: one nullable column (no table rewrite, no
-- backfill) and a plain index over it, which on a column that is NULL
-- everywhere is near-instant to build.

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "bankRrn" TEXT;

-- CreateIndex
CREATE INDEX "Payment_bankRrn_idx" ON "Payment"("bankRrn");
