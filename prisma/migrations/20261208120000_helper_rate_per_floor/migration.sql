-- Helper pricing: a per-floor rate replaces the floor bands.
--
-- A stop's helper fee is now helpers x floor x helperRatePerFloor (less the
-- elevator discount when a cargo or passenger elevator is available); the
-- ground floor (0) costs nothing. Engine: helperStandardFee in
-- src/lib/pricing-engine.ts.
--
-- ADDITIVE ONLY: one defaulted column. The HelperFloorBand table is NOT
-- dropped — the code on main still reads it until this ships there — it is
-- simply no longer read or written by this code. Drop it in a later migration
-- once nothing reads it.
--
-- The existing PricingConfig singleton picks up the default (17 GEL) through
-- the column DEFAULT; no data statement is needed.

-- AlterTable
ALTER TABLE "PricingConfig" ADD COLUMN     "helperRatePerFloor" DOUBLE PRECISION NOT NULL DEFAULT 17;
