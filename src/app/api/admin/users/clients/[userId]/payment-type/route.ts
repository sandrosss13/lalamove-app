import { NextResponse } from "next/server";

import type { AdminRole, ClientPaymentType } from "@prisma/client";

import { getRequestTranslations } from "@/i18n/request-locale";
import { authorizeAdminApi } from "@/lib/admin/api-auth";
import { writeAuditLog } from "@/lib/admin/audit";
import {
  clientPaymentTypeRefusal,
  parseClientPaymentTypeBody,
} from "@/lib/orders/invoice-rules";
import { prisma } from "@/lib/prisma";

/**
 * Staff who may switch a client between Regular and Invoice. The same roles
 * that may moderate a client account (`/api/admin/users/[userId]/suspend`):
 * SUPPORT may read the Clients list but changes nothing on it.
 */
const ALLOWED_ROLES: readonly AdminRole[] = ["SUPER_ADMIN", "USER_MANAGER"];

/** Body of a successful switch, so the Clients table can update its row. */
export type AdminClientPaymentTypeResponse = {
  userId: string;
  paymentType: ClientPaymentType;
};

/**
 * PATCH /api/admin/users/clients/[userId]/payment-type — `{ paymentType:
 * "REGULAR" | "INVOICE" }`: how this client pays for the orders they book from
 * now on (`ClientProfile.paymentType`; see `ClientPaymentType`).
 *
 * Only a BUSINESS client may be switched to INVOICE — refused with 409
 * otherwise (`clientPaymentTypeRefusal`); switching back to REGULAR is always
 * allowed. Orders already placed keep the type they were booked with
 * (`Order.paymentType` is a snapshot), so nothing else is touched.
 *
 * Read and written in one transaction with the audit row (`client.payment_type`
 * with the old and new value), so a change never lands untraced. Setting the
 * value it already has is a success and writes no audit row.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ userId: string }> },
): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(ALLOWED_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  const t = await getRequestTranslations();
  const { userId } = await params;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: t("common.shared.requestBodyMustBeValidJson") },
      { status: 400 },
    );
  }

  const parsed = parseClientPaymentTypeBody(rawBody);
  if ("error" in parsed) {
    return NextResponse.json(
      { error: t("errors.adminClientPaymentType.invalidPaymentType") },
      { status: 400 },
    );
  }

  const { paymentType } = parsed;

  const outcome = await prisma.$transaction(async (tx) => {
    const profile = await tx.clientProfile.findUnique({
      where: { userId },
      select: { accountType: true, paymentType: true },
    });

    if (!profile) {
      return { kind: "NOT_FOUND" } as const;
    }

    const refusal = clientPaymentTypeRefusal(profile.accountType, paymentType);
    if (refusal) {
      return { kind: "REFUSED", refusal } as const;
    }

    if (profile.paymentType === paymentType) {
      return { kind: "UNCHANGED" } as const;
    }

    await tx.clientProfile.update({
      where: { userId },
      data: { paymentType },
      select: { id: true },
    });

    await writeAuditLog(
      {
        actorId: authorized.context.actorId,
        action: "client.payment_type",
        entityType: "ClientProfile",
        entityId: userId,
        metadata: { from: profile.paymentType, to: paymentType },
      },
      tx,
    );

    return { kind: "UPDATED" } as const;
  });

  if (outcome.kind === "NOT_FOUND") {
    return NextResponse.json(
      { error: t("common.shared.userNotFound") },
      { status: 404 },
    );
  }

  if (outcome.kind === "REFUSED") {
    return NextResponse.json(
      {
        error: t("errors.adminClientPaymentType.onlyBusinessClients"),
        code: outcome.refusal,
      },
      { status: 409 },
    );
  }

  const body: AdminClientPaymentTypeResponse = { userId, paymentType };

  return NextResponse.json(body, { status: 200 });
}
