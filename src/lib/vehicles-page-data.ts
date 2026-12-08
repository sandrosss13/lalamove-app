// Reads through Prisma, so it must never reach a browser bundle.
import "server-only";

import type { ContentLocale } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { visibleVehicleTypeWhere } from "@/lib/vehicle-type-visibility";
import {
  EMPTY_VEHICLES_PAGE_COPY,
  VEHICLES_PAGE_SECTION_TYPE,
  orderForVehiclesPage,
  readVehiclesPageCopy,
  type VehiclesPageCopy,
} from "@/lib/vehicles-page";

/** The columns the public `/vehicles` page renders. */
const VEHICLES_PAGE_SELECT = {
  code: true,
  label: true,
  category: true,
  maxPayloadKg: true,
  cargoLengthM: true,
  cargoWidthM: true,
  cargoHeightM: true,
  loadingAccessType: true,
  bodyTypes: true,
  imageUrl: true,
  homepageSortOrder: true,
  showOnVehiclesPage: true,
  descriptionEn: true,
  descriptionKa: true,
  minTempC: true,
  maxTempC: true,
} as const;

export type VehiclesPageType = Awaited<
  ReturnType<typeof loadVehiclesPageTypes>
>[number];

/**
 * Every publicly visible vehicle type for the `/vehicles` page, in page order.
 *
 * Honours `visibleVehicleTypeWhere()` (a type gated until stocked stays off
 * this page as it does off every public surface) and the admin's
 * `showOnVehiclesPage`; `showOnHomepage` is not consulted — this page is the
 * full catalogue.
 */
export async function loadVehiclesPageTypes() {
  const rows = await prisma.vehicleTypeSpec.findMany({
    where: visibleVehicleTypeWhere(),
    select: VEHICLES_PAGE_SELECT,
  });

  return orderForVehiclesPage(rows);
}

/** The authored page copy for one locale, empty fields meaning "default". */
export async function loadVehiclesPageCopy(
  locale: ContentLocale,
): Promise<VehiclesPageCopy> {
  const row = await prisma.homePageSection.findFirst({
    where: { type: VEHICLES_PAGE_SECTION_TYPE, locale, isActive: true },
    orderBy: { updatedAt: "desc" },
    select: { content: true },
  });

  return row
    ? readVehiclesPageCopy(row.content)
    : { ...EMPTY_VEHICLES_PAGE_COPY };
}
