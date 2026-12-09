/**
 * The `/faq` search and category filter (`faq-filter.ts`): pure functions,
 * no server.
 */

import { expect, test } from "@playwright/test";

import {
  ALL_CATEGORIES,
  filterFaq,
  isEntryOpen,
  searchTerms,
  type FaqEntry,
} from "@/components/site-pages/faq/faq-filter";

const entries: FaqEntry[] = [
  {
    id: "general-0",
    category: "general",
    question: "What is zomo?",
    answer: "Vans on demand.",
  },
  {
    id: "prices-a",
    category: "prices",
    question: "How is the price worked out?",
    answer: "Distance and driving time.",
  },
  {
    id: "prices-b",
    category: "prices",
    question: "Is VAT included?",
    answer: "Yes, every price includes VAT.",
  },
  {
    id: "vehicles-a",
    category: "vehicles",
    question: "Which vehicle?",
    answer: "Pick by payload.",
  },
  {
    id: "ka-0",
    category: "tracking",
    question: "შემიძლია ვნახო, სად არის მძღოლი?",
    answer: "დიახ, რუკაზე.",
  },
];

test("a blank query matches everything and counts every category", () => {
  const result = filterFaq(entries, "   ", ALL_CATEGORIES);
  expect(result.searching).toBe(false);
  expect(result.visible).toHaveLength(5);
  expect(result.counts).toEqual({
    all: 5,
    general: 1,
    prices: 2,
    vehicles: 1,
    tracking: 1,
  });
});

test("search is case-insensitive, needs every word, and reads answers", () => {
  expect(
    filterFaq(entries, "PRICE", ALL_CATEGORIES).visible.map((e) => e.id),
  ).toEqual(["prices-a", "prices-b"]);
  expect(
    filterFaq(entries, "price vat", ALL_CATEGORIES).visible.map((e) => e.id),
  ).toEqual(["prices-b"]);
  expect(
    filterFaq(entries, "payload", ALL_CATEGORIES).visible.map((e) => e.id),
  ).toEqual(["vehicles-a"]);
  expect(
    filterFaq(entries, "რუკაზე", ALL_CATEGORIES).visible.map((e) => e.id),
  ).toEqual(["ka-0"]);
  expect(searchTerms("  Price  VAT ")).toEqual(["price", "vat"]);
});

test("the category narrows the list but counts follow the search only", () => {
  const result = filterFaq(entries, "price", "vehicles");
  expect(result.visible).toEqual([]);
  expect(result.matches).toHaveLength(2);
  expect(result.counts).toEqual({ all: 2, prices: 2 });
});

test("no match leaves an empty list and a zero total", () => {
  const result = filterFaq(entries, "waybill", ALL_CATEGORIES);
  expect(result.visible).toEqual([]);
  expect(result.counts[ALL_CATEGORIES]).toBe(0);
});

test("only the chosen item is open, unless a search has three results or fewer", () => {
  const all = filterFaq(entries, "", ALL_CATEGORIES);
  expect(
    all.visible
      .filter((e) => isEntryOpen(e, "general-0", all))
      .map((e) => e.id),
  ).toEqual(["general-0"]);

  const few = filterFaq(entries, "price", ALL_CATEGORIES);
  expect(few.visible.every((e) => isEntryOpen(e, null, few))).toBe(true);

  const many = filterFaq(entries, "a", ALL_CATEGORIES);
  expect(many.visible.length).toBeGreaterThan(3);
  expect(many.visible.some((e) => isEntryOpen(e, null, many))).toBe(false);
});
