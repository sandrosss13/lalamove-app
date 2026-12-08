-- Add the four "Commercial products" item groups to the ItemGroup enum.
--
-- ENUM VALUES ONLY. The catalogue rows that use them are seeded by the next
-- migration, 20261207120100_commercial_item_catalogue. PostgreSQL does not let
-- a value added with ALTER TYPE ... ADD VALUE be used in the same transaction
-- that added it ("unsafe use of new value"), and Prisma runs each migration
-- file in its own transaction, so the INSERTs must live in a separate file.
--
-- New values go at the end of the enum (no BEFORE/AFTER): the editor's display
-- order is set in code (ITEM_GROUP_ORDER), not by the enum's sort order.
-- IF NOT EXISTS keeps a re-run harmless.
--
-- EVENT_EQUIPMENT is NOT removed: OrderItem rows still reference it. Its
-- catalogue entries are deactivated by 20261207120100.

ALTER TYPE "ItemGroup" ADD VALUE IF NOT EXISTS 'COMMERCIAL_AUTOMOTIVE';
ALTER TYPE "ItemGroup" ADD VALUE IF NOT EXISTS 'COMMERCIAL_PHARMA';
ALTER TYPE "ItemGroup" ADD VALUE IF NOT EXISTS 'COMMERCIAL_FOOD_BEVERAGE';
ALTER TYPE "ItemGroup" ADD VALUE IF NOT EXISTS 'COMMERCIAL_OTHER';
