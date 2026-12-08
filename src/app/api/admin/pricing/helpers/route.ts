import { NextResponse } from "next/server";

import type { AdminRole } from "@prisma/client";

import { getRequestTranslations } from "@/i18n/request-locale";
import { authorizeAdminApi } from "@/lib/admin/api-auth";
import { writeAuditLog } from "@/lib/admin/audit";
import {
  bumpTariffVersion,
  loadAdminPricingSnapshot,
  readPricingConfig,
  type AdminPricingSnapshot,
} from "@/lib/admin/pricing";
import {
  parseHelperTariffBody,
  translatePricingError,
} from "@/lib/admin/pricing-validation";
import { prisma } from "@/lib/prisma";

/** Same roles as `GET /api/admin/pricing`; restated so the gate reads here. */
const ALLOWED_ROLES: readonly AdminRole[] = ["SUPER_ADMIN", "FINANCE_MANAGER"];

/**
 * PUT /api/admin/pricing/helpers — replace the helper tariff: the helper rules
 * on the `PricingConfig` singleton (rate per floor per helper, max helpers per
 * location, included minutes, overtime increment and fee, elevator discount).
 *
 * The rules, the `tariffVersion` bump and the audit row commit together.
 *
 * (The legacy `HelperFloorBand` table is no longer read or written: helper
 * pricing is `helpers × floor × helperRatePerFloor` since the per-floor rate
 * replaced the floor bands.)
 */
export async function PUT(request: Request): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(ALLOWED_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  const t = await getRequestTranslations();

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: t("common.shared.requestBodyMustBeValidJson") },
      { status: 400 },
    );
  }

  const parsed = parseHelperTariffBody(rawBody);
  if ("error" in parsed) {
    return NextResponse.json(
      { error: translatePricingError(t, parsed.error) },
      { status: 400 },
    );
  }

  const { rules } = parsed.data;

  await prisma.$transaction(async (tx) => {
    const { config: beforeConfig } = await readPricingConfig(tx);

    const tariffVersion = await bumpTariffVersion(tx, rules);

    await writeAuditLog(
      {
        actorId: authorized.context.actorId,
        action: "helper_tariff.update",
        entityType: "PricingConfig",
        entityId: "1",
        metadata: {
          tariffVersion,
          before: {
            rules: {
              maxHelpers: beforeConfig.maxHelpers,
              helperIncludedMinutes: beforeConfig.helperIncludedMinutes,
              helperOvertimeIncrementMinutes:
                beforeConfig.helperOvertimeIncrementMinutes,
              helperOvertimeFeePerIncrement:
                beforeConfig.helperOvertimeFeePerIncrement,
              elevatorDiscount: beforeConfig.elevatorDiscount,
              helperRatePerFloor: beforeConfig.helperRatePerFloor,
            },
          },
          after: { rules },
        },
      },
      tx,
    );
  });

  const body: AdminPricingSnapshot = await loadAdminPricingSnapshot();
  return NextResponse.json(body, { status: 200 });
}
