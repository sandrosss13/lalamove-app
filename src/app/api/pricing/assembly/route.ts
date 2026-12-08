import { NextResponse } from "next/server";

import { loadPricingConfig } from "@/lib/pricing";

/**
 * GET /api/pricing/assembly — the published furniture assembly knobs the
 * booking form previews option prices with: the reassembly discount and the
 * per-room prices of a custom "Other item". (Catalogue items carry their own
 * prices in `/api/item-catalogue`.)
 *
 * Public reference data, like the catalogue. A preview only: the estimate and
 * order routes re-price every booked service from the database.
 */
export async function GET(): Promise<NextResponse> {
  const config = await loadPricingConfig();
  return NextResponse.json(
    {
      reassemblyDiscount: config.reassemblyDiscount,
      custom: {
        LIVING_ROOM: {
          disassemblyPrice: config.customLivingRoomDisassemblyPrice,
          assemblyPrice: config.customLivingRoomAssemblyPrice,
        },
        BEDROOM: {
          disassemblyPrice: config.customBedroomDisassemblyPrice,
          assemblyPrice: config.customBedroomAssemblyPrice,
        },
      },
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
      },
    },
  );
}
