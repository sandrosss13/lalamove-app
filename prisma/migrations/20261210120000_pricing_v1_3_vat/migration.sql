-- Pricing sheet v1.3 + VAT 18% (owner-approved 2026-12).
--
-- ADDITIVE AND IDEMPOTENT: this runs against the shared production database
-- while older code is still deployed. Schema changes are new defaulted
-- columns (ADD COLUMN IF NOT EXISTS) and two column-DEFAULT changes; there is
-- no DROP, no type change and no NOT NULL on an existing column. Every data
-- statement writes fixed values and only touches rows that differ, and the
-- tariff version is bumped only when this run actually changed a price, so a
-- re-run is a no-op.
--
-- 1. Schema: PricingConfig.vatRate (0.18); Order.vatRate / Order.vatAmount
--    (0 on every existing order, which therefore totals exactly as before).
--    The client is charged price + serviceLevelAdjustment + vatAmount;
--    commission and driver payout are computed before VAT.
-- 2. Data: the v1.3 vehicle tariffs (by VehicleTypeSpec.code), payloads,
--    helper rate per floor 10, manual-quote threshold 1200 km, VAT 0.18,
--    three catalogue label renames, and tariffVersion + 1.

-- AlterTable
ALTER TABLE "PricingConfig"
  ADD COLUMN IF NOT EXISTS "vatRate" DOUBLE PRECISION NOT NULL DEFAULT 0.18;

-- New defaults for a freshly created config row (the existing row is
-- updated below). Metadata-only; no existing value changes.
ALTER TABLE "PricingConfig" ALTER COLUMN "helperRatePerFloor" SET DEFAULT 10;
ALTER TABLE "PricingConfig" ALTER COLUMN "manualQuoteThresholdKm" SET DEFAULT 1200;

-- AlterTable
ALTER TABLE "Order"
  ADD COLUMN IF NOT EXISTS "vatRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "vatAmount" DOUBLE PRECISION NOT NULL DEFAULT 0;

DO $$
DECLARE
  changed_rules INTEGER := 0;
  changed_config INTEGER := 0;
BEGIN
  -- Vehicle tariffs. Vehicles not on the sheet take the closest one's prices:
  -- MPV = MINIVAN, CLOSED_BOX_VAN = CARGO_VAN, CURTAINSIDER_TRUCK /
  -- LARGE_FREIGHT_TRUCK / TRAILER_TRUCK = FLATBED_TRUCK. City minimum = city
  -- base fare. Commission 18% city / 13% intercity for every vehicle. Only the
  -- v1 columns are written; the legacy baseFare/pricePerKm/pricePerMinute/
  -- minimumFare columns are left alone.
  UPDATE "PricingRule" AS rule
  SET "cityBaseFare" = tariff.city_base,
      "cityPricePerKm" = tariff.city_km,
      "cityPricePerMinute" = tariff.city_min,
      "cityMinimumFare" = tariff.city_base,
      "intercityBaseFare" = tariff.ic_base,
      "intercityPricePerKm" = tariff.ic_km,
      "cityCommissionRate" = 0.18,
      "intercityCommissionRate" = 0.13,
      "updatedAt" = CURRENT_TIMESTAMP
  FROM "VehicleTypeSpec" AS spec,
    (VALUES
      ('MINIVAN',             60::DOUBLE PRECISION, 1.70::DOUBLE PRECISION, 0.20::DOUBLE PRECISION, 40::DOUBLE PRECISION, 1.65::DOUBLE PRECISION),
      ('MPV',                 60, 1.70, 0.20,  40, 1.65),
      ('CARGO_VAN',           80, 2.61, 0.25,  60, 2.45),
      ('CLOSED_BOX_VAN',      80, 2.61, 0.25,  60, 2.45),
      ('REFRIGERATED_VAN',   100, 2.61, 0.30,  80, 2.70),
      ('BOX_TRUCK',          150, 4.25, 0.40, 100, 4.15),
      ('REFRIGERATED_TRUCK', 170, 5.00, 0.45, 120, 4.90),
      ('FLATBED_TRUCK',      250, 5.20, 0.35, 150, 5.00),
      ('CURTAINSIDER_TRUCK', 250, 5.20, 0.35, 150, 5.00),
      ('LARGE_FREIGHT_TRUCK',250, 5.20, 0.35, 150, 5.00),
      ('TRAILER_TRUCK',      250, 5.20, 0.35, 150, 5.00)
    ) AS tariff (code, city_base, city_km, city_min, ic_base, ic_km)
  WHERE rule."vehicleTypeSpecId" = spec."id"
    AND spec."code" = tariff.code
    AND (
      rule."cityBaseFare" IS DISTINCT FROM tariff.city_base
      OR rule."cityPricePerKm" IS DISTINCT FROM tariff.city_km
      OR rule."cityPricePerMinute" IS DISTINCT FROM tariff.city_min
      OR rule."cityMinimumFare" IS DISTINCT FROM tariff.city_base
      OR rule."intercityBaseFare" IS DISTINCT FROM tariff.ic_base
      OR rule."intercityPricePerKm" IS DISTINCT FROM tariff.ic_km
      OR rule."cityCommissionRate" IS DISTINCT FROM 0.18::DOUBLE PRECISION
      OR rule."intercityCommissionRate" IS DISTINCT FROM 0.13::DOUBLE PRECISION
    );
  GET DIAGNOSTICS changed_rules = ROW_COUNT;

  -- Platform knobs: helper rate per floor, manual-quote distance, VAT.
  UPDATE "PricingConfig"
  SET "helperRatePerFloor" = 10,
      "manualQuoteThresholdKm" = 1200,
      "vatRate" = 0.18,
      "updatedAt" = CURRENT_TIMESTAMP
  WHERE "id" = 1
    AND (
      "helperRatePerFloor" IS DISTINCT FROM 10::DOUBLE PRECISION
      OR "manualQuoteThresholdKm" IS DISTINCT FROM 1200::DOUBLE PRECISION
      OR "vatRate" IS DISTINCT FROM 0.18::DOUBLE PRECISION
    );
  GET DIAGNOSTICS changed_config = ROW_COUNT;

  -- A price changed: quotes shown before this migration are refused at
  -- booking (409 tariff_changed) and re-quoted, never booked at old figures.
  IF changed_rules > 0 OR changed_config > 0 THEN
    UPDATE "PricingConfig"
    SET "tariffVersion" = "tariffVersion" + 1,
        "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = 1;
  END IF;
END
$$;

-- Payload capacities from the sheet (other vehicles unchanged).
UPDATE "VehicleTypeSpec" AS spec
SET "maxPayloadKg" = payload.kg,
    "updatedAt" = CURRENT_TIMESTAMP
FROM (VALUES
  ('MINIVAN', 500::DOUBLE PRECISION),
  ('CARGO_VAN', 1100),
  ('REFRIGERATED_VAN', 1000),
  ('BOX_TRUCK', 4000),
  ('REFRIGERATED_TRUCK', 3000),
  ('FLATBED_TRUCK', 4500)
) AS payload (code, kg)
WHERE spec."code" = payload.code
  AND spec."maxPayloadKg" IS DISTINCT FROM payload.kg;

-- Catalogue label renames from the sheet.
UPDATE "ItemCatalogEntry"
SET "labelEn" = 'Wardrobe, 2-door',
    "labelKa" = 'კარადა, ორკარიანი',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'WARDROBE_2_DOOR'
  AND ("labelEn" <> 'Wardrobe, 2-door' OR "labelKa" <> 'კარადა, ორკარიანი');

UPDATE "ItemCatalogEntry"
SET "labelKa" = 'კარადა, სამკარიანი',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'WARDROBE_3_DOOR'
  AND "labelKa" <> 'კარადა, სამკარიანი';

UPDATE "ItemCatalogEntry"
SET "labelEn" = 'Safe',
    "labelKa" = 'სეიფი',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'SAFE_SMALL'
  AND ("labelEn" <> 'Safe' OR "labelKa" <> 'სეიფი');
