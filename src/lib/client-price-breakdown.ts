/**
 * The short price breakdown a client is shown: Transportation, Helpers,
 * (Furniture assembly, when booked) and the total — nothing else.
 *
 * The figures the server stores and quotes are pre-VAT parts (transport fare,
 * helper fee, assembly fee), a tier adjustment on the transport, and VAT on top
 * of the lot. Printing all of that made a seven-line receipt for a three-part
 * price, so the client-facing panels fold it down:
 *
 * - **Transportation** absorbs the service-level adjustment (Priority uplift /
 *   Pooling discount apply to transport only) and is the remainder of the
 *   total after the other lines, so any rounding tetri land on it.
 * - **Helpers** is the one helper fee, pickup and drop-off combined.
 * - **Assembly** is the furniture service fee, its own line because it is a
 *   separately booked service the client would otherwise not see.
 *
 * With VAT on the order every line is shown VAT-inclusive: each pre-VAT part is
 * scaled by `total / subtotal` and rounded to the tetri, and Transportation is
 * computed last as `total − helpers − assembly`. The visible lines therefore
 * always add up to the printed total exactly, to the tetri.
 *
 * Pure: no React, no Prisma. Covered by `tests/client-price-breakdown.spec.ts`.
 */

export type ClientPriceBreakdownInput = {
  /**
   * Everything before VAT: transport (incl. the tier adjustment) + helpers +
   * assembly. Equal to `total` when there is no VAT.
   */
  subtotal: number;
  /** The pre-VAT helper fee, both ends combined. */
  helperFee: number;
  /** The pre-VAT furniture assembly fee; 0 when none. */
  assemblyFee?: number | null;
  /** What the client pays: `subtotal` plus VAT (if any). */
  total: number;
};

export type ClientPriceBreakdown = {
  transportation: number;
  /** 0 when no helper was booked: the line is then not shown. */
  helpers: number;
  /** 0 when no assembly was booked: the line is then not shown. */
  assembly: number;
  total: number;
  /** Whether VAT is in the total — "Total (incl. VAT)" vs "Total". */
  vatIncluded: boolean;
};

/** To integer tetri, absorbing floating-point dust. */
function toTetri(gel: number): number {
  return Math.round(gel * 100);
}

function positive(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

export function clientPriceBreakdown(
  input: ClientPriceBreakdownInput,
): ClientPriceBreakdown {
  const totalT = toTetri(input.total);
  const subtotalT = toTetri(input.subtotal);
  const helperT = toTetri(positive(input.helperFee));
  const assemblyT = toTetri(positive(input.assemblyFee));

  const vatIncluded = totalT > subtotalT;
  // Scale pre-VAT parts up to their VAT-inclusive share. No VAT (or a
  // degenerate subtotal) leaves them as they are.
  const factor = vatIncluded && subtotalT > 0 ? totalT / subtotalT : 1;

  const helpersT = Math.round(helperT * factor);
  const assemblyLineT = Math.round(assemblyT * factor);
  const transportationT = totalT - helpersT - assemblyLineT;

  return {
    transportation: transportationT / 100,
    helpers: helpersT / 100,
    assembly: assemblyLineT / 100,
    total: totalT / 100,
    vatIncluded,
  };
}
