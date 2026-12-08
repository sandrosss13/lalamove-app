-- Public /vehicles page: per-type cooling range, page visibility and an
-- optional marketing blurb (Admin -> Content -> Vehicles).
--
-- ADDITIVE AND IDEMPOTENT: runs against the shared production database while
-- older code is still deployed. Every column is new and either nullable or
-- defaulted; no data is written (admins fill the values in).

-- AlterTable
ALTER TABLE "VehicleTypeSpec"
  ADD COLUMN IF NOT EXISTS "minTempC" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "maxTempC" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "showOnVehiclesPage" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "descriptionEn" TEXT,
  ADD COLUMN IF NOT EXISTS "descriptionKa" TEXT;
