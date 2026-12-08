/**
 * The client's short price breakdown (`src/lib/client-price-breakdown.ts`):
 * Transportation (tier folded in), one Helpers line, Assembly when booked, and
 * the total — every line VAT-inclusive when VAT applies, summing exactly.
 *
 * Pure: no browser, no network, no database. Run with
 * `E2E_BASE_URL=http://localhost:1 npx playwright test tests/client-price-breakdown.spec.ts`.
 */

import { expect, test } from "@playwright/test";

import { clientPriceBreakdown } from "@/lib/client-price-breakdown";
import { withVat } from "@/lib/pricing-engine";

function sumOf(lines: ReturnType<typeof clientPriceBreakdown>): number {
  return Math.round(
    (lines.transportation + lines.helpers + lines.assembly) * 100,
  );
}

test.describe("clientPriceBreakdown", () => {
  test("no VAT: the pre-VAT parts as they are, labelled plain Total", () => {
    const lines = clientPriceBreakdown({
      subtotal: 150,
      helperFee: 40,
      assemblyFee: 0,
      total: 150,
    });
    expect(lines).toEqual({
      transportation: 110,
      helpers: 40,
      assembly: 0,
      total: 150,
      vatIncluded: false,
    });
  });

  test("VAT 18%: each line VAT-inclusive, summing to the total", () => {
    const charge = withVat(150, 0.18); // 150 + 27 = 177
    const lines = clientPriceBreakdown({
      subtotal: charge.subtotal,
      helperFee: 40,
      total: charge.total,
    });
    expect(lines.vatIncluded).toBe(true);
    expect(lines.helpers).toBe(47.2);
    expect(lines.transportation).toBe(129.8);
    expect(lines.total).toBe(177);
    expect(sumOf(lines)).toBe(17700);
  });

  test("the rounding remainder lands on Transportation", () => {
    // 33.33 / 100 helpers of a 100.01 subtotal at 18% — shares that do not
    // round evenly.
    const charge = withVat(100.01, 0.18);
    const lines = clientPriceBreakdown({
      subtotal: charge.subtotal,
      helperFee: 33.33,
      assemblyFee: 11.11,
      total: charge.total,
    });
    expect(lines.helpers).toBe(39.33);
    expect(lines.assembly).toBe(13.11);
    expect(sumOf(lines)).toBe(Math.round(charge.total * 100));
    expect(lines.transportation).toBe(
      Math.round((charge.total - 39.33 - 13.11) * 100) / 100,
    );
  });

  test("a Pooling discount is folded into Transportation", () => {
    // Transport 100, Pooling −10, helpers 30: subtotal 120, total 141.6.
    const charge = withVat(120, 0.18);
    const lines = clientPriceBreakdown({
      subtotal: charge.subtotal,
      helperFee: 30,
      total: charge.total,
    });
    expect(lines.helpers).toBe(35.4);
    expect(lines.transportation).toBe(106.2); // (100 − 10) × 1.18
  });

  test("no helpers and no assembly: Transportation is the total", () => {
    const lines = clientPriceBreakdown({
      subtotal: 80,
      helperFee: 0,
      assemblyFee: null,
      total: 94.4,
    });
    expect(lines.helpers).toBe(0);
    expect(lines.assembly).toBe(0);
    expect(lines.transportation).toBe(94.4);
  });

  test("sums exactly across many awkward figures", () => {
    for (let i = 1; i < 400; i += 1) {
      const subtotal = 37.37 + i * 1.13;
      const helperFee = Math.round(i * 0.77 * 100) / 100;
      const assemblyFee = i % 3 === 0 ? Math.round(i * 0.31 * 100) / 100 : 0;
      const charge = withVat(subtotal + helperFee + assemblyFee, 0.18);
      const lines = clientPriceBreakdown({
        subtotal: charge.subtotal,
        helperFee,
        assemblyFee,
        total: charge.total,
      });
      expect(sumOf(lines)).toBe(Math.round(charge.total * 100));
      expect(lines.transportation).toBeGreaterThan(0);
    }
  });
});
