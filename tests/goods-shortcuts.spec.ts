/**
 * The goods shortcut table (`src/lib/goods-shortcuts.ts`) and its helpers.
 * Pure: no page, no server.
 */

import { expect, test } from "@playwright/test";

import {
  GOODS_SHORTCUTS,
  hasSubShortcuts,
  isGoodsShortcutCode,
  shortcutsFor,
  subShortcutsOf,
  topLevelCodeOf,
} from "@/lib/goods-shortcuts";

test.describe("goods shortcuts", () => {
  test("the individual top row has no sub-cards and no event card", () => {
    const codes = shortcutsFor("INDIVIDUAL").map((s) => s.code);

    expect(codes).not.toContain("event");
    for (const shortcut of shortcutsFor("INDIVIDUAL")) {
      expect(shortcut.parent).toBeNull();
    }
    expect(codes).toEqual([
      "furniture",
      "appliances",
      "commercial",
      "boxes",
      "chilled",
      "building",
    ]);
  });

  test("commercial sits right after appliances", () => {
    for (const accountType of ["INDIVIDUAL", "BUSINESS"] as const) {
      const codes = shortcutsFor(accountType).map((s) => s.code);
      expect(codes.indexOf("commercial")).toBe(codes.indexOf("appliances") + 1);
    }
  });

  test("pallets are business-only", () => {
    expect(shortcutsFor("INDIVIDUAL").map((s) => s.code)).not.toContain(
      "pallets",
    );
    expect(shortcutsFor(null).map((s) => s.code)).not.toContain("pallets");
    expect(shortcutsFor("BUSINESS").map((s) => s.code)).toContain("pallets");
  });

  test("every parent is a top-level items card with no group of its own", () => {
    for (const child of GOODS_SHORTCUTS.filter((s) => s.parent !== null)) {
      const parent = GOODS_SHORTCUTS.find((s) => s.code === child.parent);
      expect(parent, `${child.code}'s parent`).toBeDefined();
      expect(parent?.parent).toBeNull();
      expect(parent?.mode).toBe("items");
      expect(parent?.group).toBeNull();
    }
  });

  test("every sub-card opens a catalogue group", () => {
    const children = GOODS_SHORTCUTS.filter((s) => s.parent !== null);

    expect(children.length).toBeGreaterThan(0);
    for (const child of children) {
      expect(child.group, child.code).not.toBeNull();
    }
  });

  test("no shortcut opens the retired event group", () => {
    for (const shortcut of GOODS_SHORTCUTS) {
      expect(shortcut.group).not.toBe("EVENT_EQUIPMENT");
    }
    expect(isGoodsShortcutCode("event")).toBe(false);
  });

  test("commercial's sub-cards and their way back to the top row", () => {
    expect(
      subShortcutsOf("commercial", "INDIVIDUAL").map((s) => s.code),
    ).toEqual([
      "commercial-automotive",
      "commercial-pharma",
      "commercial-food",
      "commercial-other",
    ]);
    expect(hasSubShortcuts("commercial")).toBe(true);
    expect(hasSubShortcuts("furniture")).toBe(false);
    expect(topLevelCodeOf("commercial-food")).toBe("commercial");
    expect(topLevelCodeOf("commercial")).toBe("commercial");
    expect(topLevelCodeOf("furniture")).toBe("furniture");
    // Sub-card codes stay valid wherever a code travels (`?goods=`, drafts).
    expect(isGoodsShortcutCode("commercial-pharma")).toBe(true);
  });
});
