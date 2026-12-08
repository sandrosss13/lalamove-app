import { NextResponse } from "next/server";

import type {
  AdminRole,
  ChassisType,
  LoadingAccessType,
  VehicleCategory,
} from "@prisma/client";

import { authorizeAdminApi } from "@/lib/admin/api-auth";
import {
  SPEC_EDIT_ROLES,
  listAdminVehiclePhotoRows,
} from "@/lib/admin/vehicle-photos";

/**
 * Staff who may read this list and change a vehicle type's presentation. Stated
 * per route rather than imported from one shared constant so the gate on each
 * endpoint can be read — and audited — without following an import.
 */
const ALLOWED_ROLES: readonly AdminRole[] = ["SUPER_ADMIN", "CONTENT_MANAGER"];

/**
 * One vehicle type as Admin → Content → Vehicles renders it: the homepage
 * presentation (photo, visibility, order), the `/vehicles` page fields
 * (visibility, blurbs, cooling range) and the physical specification.
 *
 * Pricing (`PricingRule`) is deliberately absent; it is edited under Pricing.
 */
export type AdminVehiclePhotoRow = {
  id: string;
  code: string;
  label: string;
  category: VehicleCategory;
  /** Public `site-media` URL, or null while the type has no photography. */
  imageUrl: string | null;
  /** Whether the homepage marketing surfaces show this type. */
  showOnHomepage: boolean;
  /** Position within its category on the homepage, ascending. */
  homepageSortOrder: number;
  /** Whether the public `/vehicles` page lists this type. */
  showOnVehiclesPage: boolean;
  descriptionEn: string | null;
  descriptionKa: string | null;
  /** Cooling range in °C; either bound may be null. */
  minTempC: number | null;
  maxTempC: number | null;
  maxPayloadKg: number;
  cargoLengthM: number;
  cargoWidthM: number;
  /** `0` means an open body with no height limit. */
  cargoHeightM: number;
  loadingAccessType: LoadingAccessType;
  bodyTypes: ChassisType[];
};

/** Body of `GET /api/admin/content/vehicle-photos`. */
export type AdminVehiclePhotoListResponse = {
  items: AdminVehiclePhotoRow[];
  /** Whether the caller may edit the physical specification. */
  canEditSpecs: boolean;
};

/**
 * GET /api/admin/content/vehicle-photos — every vehicle type with its current
 * photo and homepage display settings, in homepage order (category, then
 * `homepageSortOrder`, then label). Hidden types are included — the admin page
 * lists them, marked, so they can be shown again.
 *
 * Unpaginated and unfiltered: `prisma/seed.ts` creates exactly eleven rows, and
 * the whole point of the page is seeing every type's photo at once to spot the
 * ones still missing one.
 */
export async function GET(): Promise<NextResponse> {
  const authorized = await authorizeAdminApi(ALLOWED_ROLES);
  if (!authorized.ok) {
    return authorized.response;
  }

  const vehicleTypes = await listAdminVehiclePhotoRows();

  const body: AdminVehiclePhotoListResponse = {
    items: vehicleTypes,
    canEditSpecs: SPEC_EDIT_ROLES.includes(
      authorized.context.systemUserProfile.adminRole,
    ),
  };

  return NextResponse.json(body, { status: 200 });
}
