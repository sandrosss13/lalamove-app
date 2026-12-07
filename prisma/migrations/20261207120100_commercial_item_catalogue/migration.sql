-- Retire the "Event equipment" item group and seed the four "Commercial
-- products" groups added by 20261207120000_commercial_item_groups.
--
-- Separate from that migration because PostgreSQL will not let a newly added
-- enum value be used in the transaction that added it.
--
-- 1. EVENT_EQUIPMENT entries are DEACTIVATED, not deleted: historic OrderItem
--    rows still reference the group, and admins can re-activate an entry from
--    the back office. Only active rows are touched, so a re-run is a no-op.
--
-- 2. The commercial rows are INSERT-ONLY, like 20261013090100_seed_item_catalogue:
--    the catalogue is edited in place from the admin back office, so every
--    insert is ON CONFLICT ("code") DO NOTHING and never overwrites a row. On a
--    database where a code already exists (an earlier run, or an admin-added
--    entry with the same code) it is a no-op, and re-running the file changes
--    nothing.
--
-- Ids: gen_random_uuid()::text. Prisma's cuid() default is applied client-side
-- and does not exist in SQL; the id column is plain TEXT and nothing parses it.
-- "updatedAt" has no database default (Prisma's @updatedAt is client-side), so
-- it is set explicitly.
--
-- Figures are one unit AS TRANSPORTED, in kg and metres, length >= width, every
-- value inside CARGO_MEASUREMENT_BOUNDS (src/lib/cargo.ts). Every row is
-- RETAIL_STOCK, so commercial goods never force a heavy-only vehicle category.
-- CAR_BATTERY deliberately carries no handling tags (not treated as HAZMAT).
--
-- AWAITING REVIEW — see specs/goods-first-booking/action-required.md:
--   * "labelKa" and "synonymsKa" are first drafts and need a native speaker.
--   * Weights and dimensions are typical-unit estimates for ops to sign off.

UPDATE "ItemCatalogEntry"
SET "active" = false, "updatedAt" = CURRENT_TIMESTAMP
WHERE "group" = 'EVENT_EQUIPMENT'::"ItemGroup" AND "active" = true;

INSERT INTO "ItemCatalogEntry" (
  "id", "code", "group", "labelEn", "labelKa", "synonymsEn", "synonymsKa",
  "weightKg", "lengthM", "widthM", "heightM", "stackable", "needsTwoPeople",
  "requiredBody", "handlingTags", "cargoCategory", "sortOrder", "active",
  "createdAt", "updatedAt"
) VALUES
  (gen_random_uuid()::text, 'TIRE', 'COMMERCIAL_AUTOMOTIVE'::"ItemGroup", 'Tire', 'საბურავი', ARRAY['tyre', 'tires', 'wheel']::TEXT[], ARRAY['საბურავი', 'საბურავები', 'ბორბალი', 'რეზინა']::TEXT[], 10, 0.7, 0.7, 0.25, true, false, NULL, ARRAY[]::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 10, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'CAR_BATTERY', 'COMMERCIAL_AUTOMOTIVE'::"ItemGroup", 'Car battery', 'აკუმულატორი', ARRAY['battery', 'accumulator']::TEXT[], ARRAY['აკუმულატორი', 'ბატარეა', 'აკუმლიატორი']::TEXT[], 18, 0.35, 0.2, 0.2, false, false, NULL, ARRAY[]::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 20, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'OIL_LUBRICANTS', 'COMMERCIAL_AUTOMOTIVE'::"ItemGroup", 'Oils & lubricants (canister, up to 20 L)', 'ზეთები და საპოხი საშუალებები (კანისტრა, 20 ლ-მდე)', ARRAY['engine oil', 'motor oil', 'lubricant', 'grease', 'canister']::TEXT[], ARRAY['ზეთი', 'ძრავის ზეთი', 'საპოხი', 'ანტიფრიზი', 'კანისტრა']::TEXT[], 19, 0.35, 0.25, 0.45, true, false, NULL, ARRAY['UPRIGHT_ONLY']::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 30, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'SPARE_PARTS_BOX', 'COMMERCIAL_AUTOMOTIVE'::"ItemGroup", 'Spare parts (box)', 'სათადარიგო ნაწილები (ყუთი)', ARRAY['auto parts', 'car parts', 'parts']::TEXT[], ARRAY['ავტონაწილები', 'ნაწილები', 'დეტალები', 'ზაპჩასტები']::TEXT[], 20, 0.6, 0.4, 0.4, true, false, NULL, ARRAY[]::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 40, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'AUTO_OTHER_BOX', 'COMMERCIAL_AUTOMOTIVE'::"ItemGroup", 'Other automotive products (box)', 'სხვა ავტოპროდუქცია (ყუთი)', ARRAY['accessories', 'car care']::TEXT[], ARRAY['ავტოაქსესუარები', 'აქსესუარები', 'ავტოქიმია']::TEXT[], 15, 0.6, 0.4, 0.4, true, false, NULL, ARRAY[]::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 50, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'MEDICATIONS_BOX', 'COMMERCIAL_PHARMA'::"ItemGroup", 'Medications (carton)', 'მედიკამენტები (ყუთი)', ARRAY['medicine', 'drugs', 'pharmacy', 'tablets']::TEXT[], ARRAY['წამლები', 'მედიკამენტები', 'აფთიაქი', 'ტაბლეტები']::TEXT[], 10, 0.5, 0.4, 0.3, true, false, NULL, ARRAY[]::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 10, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'COSMETICS_BOX', 'COMMERCIAL_PHARMA'::"ItemGroup", 'Cosmetics (carton)', 'კოსმეტიკა (ყუთი)', ARRAY['beauty', 'skincare', 'perfume', 'toiletries']::TEXT[], ARRAY['კოსმეტიკა', 'პარფიუმერია', 'სუნამო', 'კრემი']::TEXT[], 10, 0.5, 0.4, 0.3, true, false, NULL, ARRAY['FRAGILE']::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 20, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'MEDICAL_DEVICES_BOX', 'COMMERCIAL_PHARMA'::"ItemGroup", 'Medical devices (box)', 'სამედიცინო მოწყობილობები (ყუთი)', ARRAY['medical equipment', 'instruments', 'devices']::TEXT[], ARRAY['სამედიცინო აპარატურა', 'აპარატი', 'ინსტრუმენტები']::TEXT[], 15, 0.6, 0.4, 0.4, true, false, NULL, ARRAY['FRAGILE']::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 30, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'BABY_MOTHER_BOX', 'COMMERCIAL_PHARMA'::"ItemGroup", 'Baby & mother products (carton)', 'დედისა და ბავშვის პროდუქცია (ყუთი)', ARRAY['baby', 'nappies', 'diapers', 'formula', 'baby food']::TEXT[], ARRAY['ბავშვის', 'საფენები', 'პამპერსი', 'ბავშვის კვება']::TEXT[], 8, 0.6, 0.4, 0.4, true, false, NULL, ARRAY[]::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 40, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'MEDICAL_SUPPLIES_BOX', 'COMMERCIAL_PHARMA'::"ItemGroup", 'Medical supplies (gloves, masks, bandages)', 'სამედიცინო სახარჯი მასალა (ხელთათმანები, ნიღბები, ბინტი)', ARRAY['gloves', 'masks', 'bandages', 'syringes']::TEXT[], ARRAY['ხელთათმანები', 'ნიღბები', 'ბინტი', 'შპრიცები']::TEXT[], 6, 0.6, 0.4, 0.4, true, false, NULL, ARRAY[]::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 50, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'PHARMA_OTHER_BOX', 'COMMERCIAL_PHARMA'::"ItemGroup", 'Other pharmacy products (carton)', 'სხვა ფარმაცევტული პროდუქცია (ყუთი)', ARRAY['vitamins', 'supplements']::TEXT[], ARRAY['ვიტამინები', 'დანამატები']::TEXT[], 10, 0.5, 0.4, 0.3, true, false, NULL, ARRAY[]::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 60, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'WATER_DRINKS_PACK', 'COMMERCIAL_FOOD_BEVERAGE'::"ItemGroup", 'Bottled water / drinks (pack of 6 × 1.5 L)', 'ბოთლის წყალი / სასმელები (შეკვრა 6 × 1.5 ლ)', ARRAY['water', 'soda', 'drinks', 'bottles']::TEXT[], ARRAY['წყალი', 'მინერალური წყალი', 'ლიმონათი', 'სასმელი']::TEXT[], 9.5, 0.3, 0.2, 0.33, true, false, NULL, ARRAY[]::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 10, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'GLASS_BOTTLES_CRATE', 'COMMERCIAL_FOOD_BEVERAGE'::"ItemGroup", 'Crate of glass bottles (beer, wine, juice)', 'მინის ბოთლების ყუთი (ლუდი, ღვინო, წვენი)', ARRAY['beer', 'wine', 'juice', 'crate']::TEXT[], ARRAY['ლუდი', 'ღვინო', 'წვენი', 'ბოთლები']::TEXT[], 16, 0.4, 0.3, 0.3, true, false, NULL, ARRAY['FRAGILE']::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 20, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'DRY_GOODS_SACK_50', 'COMMERCIAL_FOOD_BEVERAGE'::"ItemGroup", 'Sack of dry goods (flour, sugar, rice, 50 kg)', 'მშრალი პროდუქტის ტომარა (ფქვილი, შაქარი, ბრინჯი, 50 კგ)', ARRAY['flour', 'sugar', 'rice', 'grain', 'sack']::TEXT[], ARRAY['ფქვილი', 'შაქარი', 'ბრინჯი', 'მარცვლეული', 'ტომარა']::TEXT[], 50, 0.9, 0.5, 0.15, true, false, NULL, ARRAY[]::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 30, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'CANNED_GOODS_CASE', 'COMMERCIAL_FOOD_BEVERAGE'::"ItemGroup", 'Case of canned / jarred goods', 'კონსერვების ყუთი', ARRAY['cans', 'tins', 'canned food', 'jars']::TEXT[], ARRAY['კონსერვი', 'ქილები', 'მურაბა', 'თუშონკა']::TEXT[], 12, 0.4, 0.3, 0.2, true, false, NULL, ARRAY[]::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 40, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'PACKAGED_FOOD_BOX', 'COMMERCIAL_FOOD_BEVERAGE'::"ItemGroup", 'Packaged food (carton: pasta, snacks, sweets)', 'შეფუთული საკვები (ყუთი: მაკარონი, სნეკები, ტკბილეული)', ARRAY['pasta', 'snacks', 'sweets', 'groceries']::TEXT[], ARRAY['მაკარონი', 'ტკბილეული', 'სნეკები', 'ჩიფსები']::TEXT[], 8, 0.6, 0.4, 0.4, true, false, NULL, ARRAY[]::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 50, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'FOOD_OTHER_BOX', 'COMMERCIAL_FOOD_BEVERAGE'::"ItemGroup", 'Other food products (box)', 'სხვა საკვები პროდუქტი (ყუთი)', ARRAY['food', 'groceries']::TEXT[], ARRAY['საკვები', 'პროდუქტები']::TEXT[], 12, 0.5, 0.4, 0.3, true, false, NULL, ARRAY[]::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 60, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'HOUSEHOLD_CHEMICALS_BOX', 'COMMERCIAL_OTHER'::"ItemGroup", 'Household chemicals (carton)', 'საყოფაცხოვრებო ქიმია (ყუთი)', ARRAY['detergent', 'cleaning products', 'washing powder']::TEXT[], ARRAY['სარეცხი ფხვნილი', 'საწმენდი საშუალებები', 'ქიმია']::TEXT[], 12, 0.5, 0.35, 0.3, true, false, NULL, ARRAY['UPRIGHT_ONLY']::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 10, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'TEXTILES_BALE', 'COMMERCIAL_OTHER'::"ItemGroup", 'Clothing / textiles (bale or bag)', 'ტანსაცმელი / ტექსტილი (შეკვრა)', ARRAY['clothes', 'fabric', 'textiles', 'shoes']::TEXT[], ARRAY['ტანსაცმელი', 'ქსოვილი', 'ტექსტილი', 'ფეხსაცმელი']::TEXT[], 20, 0.8, 0.5, 0.4, true, false, NULL, ARRAY[]::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 20, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'SMALL_ELECTRONICS_BOX', 'COMMERCIAL_OTHER'::"ItemGroup", 'Small electronics (carton)', 'მცირე ელექტრონიკა (ყუთი)', ARRAY['phones', 'gadgets', 'electronics']::TEXT[], ARRAY['ტელეფონები', 'ელექტრონიკა', 'გაჯეტები']::TEXT[], 10, 0.5, 0.4, 0.3, true, false, NULL, ARRAY['FRAGILE']::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 30, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'COMMERCIAL_OTHER_BOX', 'COMMERCIAL_OTHER'::"ItemGroup", 'Other goods (box)', 'სხვა საქონელი (ყუთი)', ARRAY['box', 'carton', 'goods', 'stock']::TEXT[], ARRAY['ყუთი', 'საქონელი', 'შერეული']::TEXT[], 15, 0.6, 0.4, 0.4, true, false, NULL, ARRAY[]::"CargoHandlingTag"[], 'RETAIL_STOCK'::"CargoCategory", 40, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
