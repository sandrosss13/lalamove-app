import "server-only";

// Type-only import, erased at compile time: the row shape is owned by the list
// endpoint that ships it, and this module only produces it.
import type { AdminVehiclePhotoRow } from "@/app/api/admin/content/vehicle-photos/route";
import type { AdminRole } from "@prisma/client";

import { prisma } from "@/lib/prisma";

/**
 * Staff who may also change a type's physical specification (payload, cargo
 * dimensions, loading access, bodies). Narrower than `ALLOWED_ROLES` because
 * those values drive cargo-fit, dispatch matching and the load board, not just
 * marketing. Shared by the list (which reports it) and the `PATCH` (which enforces it).
 */
export const SPEC_EDIT_ROLES: readonly AdminRole[] = ["SUPER_ADMIN"];

/**
 * The columns every vehicle-photos endpoint returns, matching
 * `AdminVehiclePhotoRow`. Shared by the list, the `PATCH` and the reorder
 * endpoint so the three responses cannot drift.
 */
export const ADMIN_VEHICLE_PHOTO_SELECT = {
  id: true,
  code: true,
  label: true,
  category: true,
  imageUrl: true,
  showOnHomepage: true,
  homepageSortOrder: true,
  // `/vehicles` page fields (marketing only).
  showOnVehiclesPage: true,
  descriptionEn: true,
  descriptionKa: true,
  minTempC: true,
  maxTempC: true,
  // The physical specification. Shown and (for a super admin) edited here;
  // these drive cargo-fit, dispatch matching and the load board.
  maxPayloadKg: true,
  cargoLengthM: true,
  cargoWidthM: true,
  cargoHeightM: true,
  loadingAccessType: true,
  bodyTypes: true,
} as const;

/**
 * Every vehicle type in homepage order: category (enum declaration order, so
 * medium-duty first), then the admin's homepage position, then label.
 *
 * Postgres sorts an enum column by its *declaration* order, not
 * alphabetically, so `category: "asc"` yields MEDIUM_DUTY before HEAVY_DUTY —
 * the same order the seed writes and the homepage presents. Spelled out
 * because it reads like alphabetical order by accident, and someone would
 * otherwise "fix" it into the wrong order.
 */
export function listAdminVehiclePhotoRows(): Promise<AdminVehiclePhotoRow[]> {
  return prisma.vehicleTypeSpec.findMany({
    orderBy: [
      { category: "asc" },
      { homepageSortOrder: "asc" },
      { label: "asc" },
    ],
    select: ADMIN_VEHICLE_PHOTO_SELECT,
  });
}
