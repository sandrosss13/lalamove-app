-- Furniture disassembly / assembly service (owner-approved 2026-12).
--
-- ADDITIVE AND IDEMPOTENT: this runs against the shared production database
-- while older code is still deployed. Every column is new and defaulted, the
-- enum is created only when missing, and every data statement is guarded so a
-- re-run (or a database an admin has since edited) is left alone.
--
-- 1. Schema: catalogue assembly flags/prices, per-line service + locked unit
--    price + custom-item room on OrderItem, the order's pass-through
--    assemblyFee/assemblyPayout, and the PricingConfig knobs (reassembly
--    discount, custom "Other item" prices for the living room and bedroom).
-- 2. Data: the owner's spreadsheet — the eligible catalogue entries get their
--    prices (only while still at the untouched defaults), the new
--    "Book Wardrobe" entry is inserted right after Bookcase, and two Georgian
--    labels are corrected.

-- CreateEnum
DO $$
BEGIN
  CREATE TYPE "AssemblyServiceKind" AS ENUM ('DISASSEMBLY', 'ASSEMBLY', 'DISASSEMBLY_REASSEMBLY');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

-- AlterTable
ALTER TABLE "ItemCatalogEntry"
  ADD COLUMN IF NOT EXISTS "assemblyService" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "disassemblyPrice" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "assemblyPrice" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "OrderItem"
  ADD COLUMN IF NOT EXISTS "assemblyService" "AssemblyServiceKind",
  ADD COLUMN IF NOT EXISTS "assemblyUnitPrice" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "customGroup" "ItemGroup";

-- AlterTable
ALTER TABLE "Order"
  ADD COLUMN IF NOT EXISTS "assemblyFee" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "assemblyPayout" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PricingConfig"
  ADD COLUMN IF NOT EXISTS "reassemblyDiscount" DOUBLE PRECISION NOT NULL DEFAULT 0.1,
  ADD COLUMN IF NOT EXISTS "customLivingRoomDisassemblyPrice" DOUBLE PRECISION NOT NULL DEFAULT 50,
  ADD COLUMN IF NOT EXISTS "customLivingRoomAssemblyPrice" DOUBLE PRECISION NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS "customBedroomDisassemblyPrice" DOUBLE PRECISION NOT NULL DEFAULT 70,
  ADD COLUMN IF NOT EXISTS "customBedroomAssemblyPrice" DOUBLE PRECISION NOT NULL DEFAULT 90;

-- New catalogue entry: Book Wardrobe, right after Bookcase (same cargo
-- category, body and handling as Bookcase; the owner gave no size, so 70 kg and
-- 1.0 x 0.45 x 2.0 m, L x W x H). Sorted half a step (5) after Bookcase, which the editor
-- numbers in steps of 10. INSERT-ONLY: a code that already exists is untouched.
INSERT INTO "ItemCatalogEntry" (
  "id", "code", "group", "labelEn", "labelKa", "synonymsEn", "synonymsKa",
  "weightKg", "lengthM", "widthM", "heightM", "stackable", "needsTwoPeople",
  "requiredBody", "handlingTags", "cargoCategory", "sortOrder", "active",
  "assemblyService", "disassemblyPrice", "assemblyPrice",
  "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid()::text, 'BOOK_WARDROBE', 'LIVING_ROOM'::"ItemGroup",
  'Book Wardrobe', 'წიგნების კარადა',
  ARRAY['bookcase', 'bookshelf', 'book cabinet', 'cabinet']::TEXT[],
  ARRAY['წიგნების კარადა', 'კარადა', 'თარო']::TEXT[],
  70, 1.0, 0.45, 2.0, true, true,
  COALESCE(bookcase."requiredBody", NULL),
  COALESCE(bookcase."handlingTags", ARRAY[]::"CargoHandlingTag"[]),
  COALESCE(bookcase."cargoCategory", 'FURNITURE_FURNISHINGS'::"CargoCategory"),
  COALESCE(bookcase."sortOrder" + 5, 85),
  true,
  true, 20, 30,
  CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (SELECT 1) AS one
LEFT JOIN "ItemCatalogEntry" AS bookcase ON bookcase."code" = 'BOOKCASE'
ON CONFLICT ("code") DO NOTHING;

-- Assembly prices (GEL per unit: disassembly, assembly) for the eligible
-- catalogue entries. Only rows still at the column defaults are written, so an
-- admin's later tuning is never overwritten by a re-run.
UPDATE "ItemCatalogEntry" AS entry
SET "assemblyService" = true,
    "disassemblyPrice" = prices.disassembly,
    "assemblyPrice" = prices.assembly,
    "updatedAt" = CURRENT_TIMESTAMP
FROM (VALUES
  ('TV_UNIT', 20::DOUBLE PRECISION, 30::DOUBLE PRECISION),
  ('BOOK_WARDROBE', 20, 30),
  ('BED_DOUBLE_FRAME', 70, 90),
  ('WARDROBE_2_DOOR', 30, 50),
  ('WARDROBE_3_DOOR', 40, 60),
  ('COT', 25, 35),
  ('DESK', 40, 70),
  ('FILING_CABINET', 25, 40)
) AS prices (code, disassembly, assembly)
WHERE entry."code" = prices.code
  AND entry."assemblyService" = false
  AND entry."disassemblyPrice" = 0
  AND entry."assemblyPrice" = 0;

-- Georgian label corrections from the owner's sheet.
UPDATE "ItemCatalogEntry"
SET "labelKa" = 'წიგნების თარო', "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'BOOKCASE' AND "labelKa" <> 'წიგნების თარო';

UPDATE "ItemCatalogEntry"
SET "labelKa" = 'კარადა, სამკარიანი (დაშლილი)', "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'WARDROBE_3_DOOR' AND "labelKa" <> 'კარადა, სამკარიანი (დაშლილი)';
