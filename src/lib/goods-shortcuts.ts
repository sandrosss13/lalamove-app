/**
 * Goods shortcuts: the entry points into the item list, shared by the landing
 * page and step 3 of the booking form. A shortcut opens a catalogue group (and,
 * for pallets, a mode); it never fixes the order's cargo category, which is
 * derived from the items.
 *
 * This is the one table of shortcuts; no other file should list them. The Prisma
 * enums are mirrored as string-literal unions rather than imported, to keep
 * `@prisma/client` out of the browser bundle (same reasoning as
 * `account-types.ts`).
 */

import {
  Boxes,
  CarFront,
  HardHat,
  Package,
  PackageOpen,
  Pill,
  Snowflake,
  Sofa,
  Store,
  Tv,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";

import type { AccountType } from "@/lib/account-types";

/**
 * Mirrors the `ItemGroup` Prisma enum. `EVENT_EQUIPMENT` is retired (no
 * shortcut, items deactivated) but stays in the enum, so it stays here too.
 */
export type ItemGroupCode =
  | "LIVING_ROOM"
  | "BEDROOM"
  | "KITCHEN_APPLIANCES"
  | "COMMERCIAL_AUTOMOTIVE"
  | "COMMERCIAL_PHARMA"
  | "COMMERCIAL_FOOD_BEVERAGE"
  | "COMMERCIAL_OTHER"
  | "OFFICE"
  | "BOXES_PARCELS"
  | "OUTDOOR_SPORTS"
  | "CHILLED_FOOD"
  | "BUILDING_MATERIALS"
  | "EVENT_EQUIPMENT";

/** What the picker opens: the item catalogue, or the pallet entry mode. */
export type GoodsShortcutMode = "items" | "pallets";

export type GoodsShortcut = {
  /** URL slug, validated from the `?goods=` param. */
  code: string;
  /**
   * Group to open; null for pallets, which has no catalogue group, and for a
   * parent shortcut (Commercial), which only reveals its sub-cards and leaves
   * the picker on whatever group it was showing.
   */
  group: ItemGroupCode | null;
  mode: GoodsShortcutMode;
  /** "business" hides the shortcut from individual accounts. */
  audience: "all" | "business";
  Icon: LucideIcon;
  /**
   * The code of the shortcut this one is a sub-card of, or null for a
   * top-level card. Sub-cards are hidden from the top row and shown only once
   * their parent is picked; their codes are still valid everywhere a code
   * travels (`?goods=`, drafts, sign-in/up threading).
   */
  parent: string | null;
};

/**
 * Titles and descriptions live in the `goodsShortcut.<code>.title|description`
 * catalogue keys, resolved by the component (this module cannot call
 * `useTranslations`).
 */
export const GOODS_SHORTCUTS = [
  {
    code: "furniture",
    group: "LIVING_ROOM",
    mode: "items",
    audience: "all",
    Icon: Sofa,
    parent: null,
  },
  {
    code: "appliances",
    group: "KITCHEN_APPLIANCES",
    mode: "items",
    audience: "all",
    Icon: Tv,
    parent: null,
  },
  {
    code: "commercial",
    group: null,
    mode: "items",
    audience: "all",
    Icon: Store,
    parent: null,
  },
  {
    code: "boxes",
    group: "BOXES_PARCELS",
    mode: "items",
    audience: "all",
    Icon: Boxes,
    parent: null,
  },
  {
    code: "chilled",
    group: "CHILLED_FOOD",
    mode: "items",
    audience: "all",
    Icon: Snowflake,
    parent: null,
  },
  {
    code: "building",
    group: "BUILDING_MATERIALS",
    mode: "items",
    audience: "all",
    Icon: HardHat,
    parent: null,
  },
  {
    code: "pallets",
    group: null,
    mode: "pallets",
    audience: "business",
    Icon: Package,
    parent: null,
  },
  // Commercial's sub-cards, revealed once Commercial is picked.
  {
    code: "commercial-automotive",
    group: "COMMERCIAL_AUTOMOTIVE",
    mode: "items",
    audience: "all",
    Icon: CarFront,
    parent: "commercial",
  },
  {
    code: "commercial-pharma",
    group: "COMMERCIAL_PHARMA",
    mode: "items",
    audience: "all",
    Icon: Pill,
    parent: "commercial",
  },
  {
    code: "commercial-food",
    group: "COMMERCIAL_FOOD_BEVERAGE",
    mode: "items",
    audience: "all",
    Icon: UtensilsCrossed,
    parent: "commercial",
  },
  {
    code: "commercial-other",
    group: "COMMERCIAL_OTHER",
    mode: "items",
    audience: "all",
    Icon: PackageOpen,
    parent: "commercial",
  },
] as const satisfies readonly GoodsShortcut[];

export type GoodsShortcutCode = (typeof GOODS_SHORTCUTS)[number]["code"];

export function isGoodsShortcutCode(value: string): value is GoodsShortcutCode {
  return GOODS_SHORTCUTS.some((s) => s.code === value);
}

function visibleTo(
  shortcut: GoodsShortcut,
  accountType: AccountType | null | undefined,
): boolean {
  return shortcut.audience === "all" || accountType === "BUSINESS";
}

/**
 * Top-level shortcuts visible to an account type; pallets are business-only.
 * Sub-cards are left out — see `subShortcutsOf`.
 */
export function shortcutsFor(
  accountType: AccountType | null | undefined,
): readonly GoodsShortcut[] {
  return GOODS_SHORTCUTS.filter(
    (s) => s.parent === null && visibleTo(s, accountType),
  );
}

/** The sub-cards of a shortcut visible to an account type, in table order. */
export function subShortcutsOf(
  code: string,
  accountType: AccountType | null | undefined,
): readonly GoodsShortcut[] {
  return GOODS_SHORTCUTS.filter(
    (s) => s.parent === code && visibleTo(s, accountType),
  );
}

/** Whether a shortcut has sub-cards (for any account type). */
export function hasSubShortcuts(code: string): boolean {
  return GOODS_SHORTCUTS.some((s) => s.parent === code);
}

/**
 * The top-row card a code belongs to: its parent for a sub-card, itself
 * otherwise. Unknown codes come back unchanged.
 */
export function topLevelCodeOf(code: string): string {
  const shortcut: GoodsShortcut | undefined = GOODS_SHORTCUTS.find(
    (s) => s.code === code,
  );
  return shortcut?.parent ?? code;
}
