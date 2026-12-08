import "server-only";

import type { Translator } from "@/i18n/translator";
import { priceAssemblyLines } from "@/lib/orders/assembly";
import { itemsError, parseAssemblyRequests } from "@/lib/orders/parse-items";
import { loadPricingConfig } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";

/**
 * The furniture assembly charge for a quote (`POST /api/pricing/estimate`'s
 * optional `assembly` list), priced from the ACTIVE catalogue rows and the
 * `PricingConfig` custom-room prices — never from the request. An item that
 * does not offer the service is refused (`assemblyNotOffered`).
 *
 * Order creation prices the same lines through `resolveOrderItems`, from the
 * same rows and the same `priceAssemblyLines`, so the quote and the booking
 * agree.
 */
export async function quoteAssemblyFee(
  raw: unknown,
  t: Translator,
): Promise<{ assemblyFee: number } | { error: string }> {
  const parsed = parseAssemblyRequests(raw, t);
  if ("error" in parsed) {
    return parsed;
  }
  if (parsed.value.length === 0) {
    return { assemblyFee: 0 };
  }

  const codes = [
    ...new Set(
      parsed.value.flatMap((line) =>
        line.kind === "CATALOGUE" ? [line.code] : [],
      ),
    ),
  ];
  const [catalogue, config] = await Promise.all([
    codes.length > 0
      ? prisma.itemCatalogEntry.findMany({
          where: { code: { in: codes }, active: true },
          select: {
            code: true,
            group: true,
            assemblyService: true,
            disassemblyPrice: true,
            assemblyPrice: true,
          },
        })
      : Promise.resolve([]),
    loadPricingConfig(),
  ]);

  const priced = priceAssemblyLines(parsed.value, catalogue, config);
  if ("ineligible" in priced) {
    return {
      error: itemsError(t, "assemblyNotOffered", {
        field: `assembly[${priced.ineligible}]`,
      }),
    };
  }
  return { assemblyFee: priced.assemblyFee };
}
