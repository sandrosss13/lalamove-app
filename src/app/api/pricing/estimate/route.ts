import { NextResponse } from "next/server";

import { getRequestTranslations } from "@/i18n/request-locale";
import { quoteAssemblyFee } from "@/lib/orders/assembly-server";
import {
  clientChargeForServiceLevel,
  estimateDelivery,
  parseQuoteFields,
  quoteFailureMessage,
  quoteFailureStatus,
} from "@/lib/pricing";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientSupportPhone } from "@/lib/support-contact";

/**
 * Per-IP budget for the endpoint. Pitched at how one visitor actually prices a
 * job rather than at the single quote it looks like from here: a client quotes
 * a route, then swaps the vehicle type, adds a helper or corrects an address
 * and quotes again, so one booking is a run of recalculations, not one call.
 *
 * A script still cannot burn through the LocationIQ key, because each allowed
 * call costs at most three LocationIQ requests — a geocode lookup for each
 * endpoint the client sent no coordinates for (the booking form sends both,
 * so usually none) plus the directions call that routes between them — which
 * caps one caller at 60 LocationIQ requests a minute.
 */
const RATE_LIMIT = { limit: 20, windowMs: 60_000 };

/** Bucket used when no proxy header identifies the caller (e.g. local dev). */
const UNKNOWN_CALLER_KEY = "unknown-caller";

/**
 * Best-effort caller identity from proxy headers. `x-forwarded-for` may list
 * several hops, and the first entry is the original client. Behind a trusted
 * proxy this is the caller's IP; without one every caller shares a single
 * bucket, which is acceptable for a coarse abuse guard.
 */
function getCallerKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const firstHop = forwarded?.split(",")[0]?.trim();
  if (firstHop) {
    return firstHop;
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  return realIp && realIp.length > 0 ? realIp : UNKNOWN_CALLER_KEY;
}

/**
 * POST /api/pricing/estimate — quote a freight job without creating one.
 *
 * Public by design: the marketing page's calculator lets visitors price a route
 * before signing up. It is rate-limited per caller because it spends the same
 * server-side LocationIQ key as the auth-gated endpoints.
 *
 * It returns the distance, the expected driving time and the fare breakdown,
 * plus the road geometry the booking form draws on its preview map, and the
 * pickup/dropoff points the route and the price are actually based on. The
 * booking form sends the exact points the user picked from Google's Places
 * autocomplete (`pickupLocation`/`dropoffLocation`), and those are used as-is;
 * only an endpoint sent without one is geocoded from its address with
 * LocationIQ (which often misplaces Georgian addresses — the reason the
 * client's point is preferred). Returning the points lets the form place its
 * markers on exactly what was priced either way.
 *
 * It also returns the price at each of the three service levels, so the booking
 * form can show the tiers side by side without re-quoting per tier, plus the
 * pricing model v1 fields: `tripType`, `returnAllowance`, `returnFare`,
 * `transportFare`, `pickupHelperFee`/`dropoffHelperFee`, `assemblyFee` (the
 * optional `assembly` list of serviced item lines, priced server-side), the resolved cities,
 * `tariffVersion` and `quoteExpiresAt`. A route over the manual-quote
 * threshold fails 422 with `reason: "manual_quote_required"`.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const t = await getRequestTranslations();

  // Checked before parsing or geocoding so a flood costs almost nothing.
  if (!checkRateLimit(getCallerKey(request), RATE_LIMIT)) {
    return NextResponse.json(
      { error: t("common.shared.tooManyRequestsPleaseWaitA") },
      {
        status: 429,
        // Derived from the window rather than written out, so what a rejected
        // caller is told to wait cannot drift away from the budget above.
        headers: { "Retry-After": String(RATE_LIMIT.windowMs / 1000) },
      },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: t("common.shared.requestBodyMustBeValidJson") },
      { status: 400 },
    );
  }

  if (typeof rawBody !== "object" || rawBody === null) {
    return NextResponse.json(
      { error: t("common.shared.requestBodyMustBeAJson") },
      { status: 400 },
    );
  }

  const parsed = parseQuoteFields(rawBody as Record<string, unknown>, t);
  if ("error" in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  // Optional furniture assembly (`assembly`: the item lines carrying a
  // service). Priced from the catalogue and config here, never from the body,
  // and added to `price` exactly like the helper fee.
  const assembly = await quoteAssemblyFee(
    (rawBody as Record<string, unknown>).assembly,
    t,
  );
  if ("error" in assembly) {
    return NextResponse.json({ error: assembly.error }, { status: 400 });
  }

  const result = await estimateDelivery({
    ...parsed.data,
    assemblyFee: assembly.assemblyFee,
  });
  if (!result.ok) {
    // 422 for an unplaceable address or a route over the manual-quote
    // threshold (`manual_quote_required`); 400 for bad input.
    return NextResponse.json(
      {
        error: quoteFailureMessage(result, t),
        // Machine-readable, so the booking form can switch to a
        // "contact support for a quote" state rather than parse the message.
        reason: result.reason,
        // Who to call for that hand-made quote; `null` when no support line
        // is configured (the form then names support without a number).
        ...(result.reason === "manual_quote_required"
          ? { supportPhone: getClientSupportPhone() }
          : {}),
      },
      { status: quoteFailureStatus(result) },
    );
  }

  const {
    pickup,
    dropoff,
    distanceKm,
    durationMinutes,
    routePath,
    breakdown,
    pickupCity,
    dropoffCity,
    tariffVersion,
    quoteExpiresAt,
  } = result.estimate;

  // The booking form shows all three service-level totals side by side, so
  // they are derived here rather than over three more round trips. Pricing
  // model v1: the tier applies to the transport charge only, helpers and
  // assembly are added on top, and VAT on top of that. `serviceLevels` is the
  // VAT-INCLUSIVE total — exactly what checkout will bill — and
  // `serviceLevelCharges` itemises each one (pre-VAT subtotal, VAT, total).
  const { vatRate } = result.estimate;
  const serviceLevelCharges = {
    PRIORITY: clientChargeForServiceLevel("PRIORITY", breakdown, vatRate),
    REGULAR: clientChargeForServiceLevel("REGULAR", breakdown, vatRate),
    POOLING: clientChargeForServiceLevel("POOLING", breakdown, vatRate),
  };
  const serviceLevels = {
    PRIORITY: serviceLevelCharges.PRIORITY.total,
    REGULAR: serviceLevelCharges.REGULAR.total,
    POOLING: serviceLevelCharges.POOLING.total,
  };

  // `commissionRate` is deliberately NOT returned: it is internal. Everything
  // in `breakdown` is the client's own quote.
  return NextResponse.json(
    {
      pickup,
      dropoff,
      distanceKm,
      durationMinutes,
      routePath,
      ...breakdown,
      serviceLevels,
      serviceLevelCharges,
      vatRate,
      pickupCity,
      dropoffCity,
      // Send `tariffVersion` back with the booking; a stale one is refused so
      // the client re-quotes. `quoteExpiresAt` is when the form should re-quote.
      tariffVersion,
      quoteExpiresAt: quoteExpiresAt.toISOString(),
    },
    { status: 200 },
  );
}
