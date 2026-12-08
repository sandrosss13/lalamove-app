/**
 * The public `/vehicles` page — every visible vehicle type with its specs —
 * and the admin rules for the fields that page shows.
 *
 * Deliberately free of `server-only`, Prisma runtime imports and Prisma types
 * in its signatures, like `vehicle-homepage-display.ts`: the admin page (a
 * client component) and `tests/vehicles-page.spec.ts` call these as plain
 * object-in, object-out functions with no database.
 */

/** The page's route, unprefixed (`next-intl`'s `Link` adds the locale). */
export const VEHICLES_PAGE_PATH = "/vehicles";

/** The duty classes in the order the page renders them (Medium, then Heavy). */
export const VEHICLE_CATEGORY_ORDER = ["MEDIUM_DUTY", "HEAVY_DUTY"] as const;

/** `LoadingAccessType` values, mirrored so this module needs no Prisma import. */
export const LOADING_ACCESS_TYPES = [
  "REAR_DOOR",
  "SIDE_DOOR",
  "RAMP",
  "TAIL_LIFT",
  "OPEN_FLATBED",
] as const;

export type LoadingAccessTypeValue = (typeof LOADING_ACCESS_TYPES)[number];

/** `ChassisType` values, mirrored for the same reason. */
export const BODY_TYPES = ["DRY_BOX", "REFRIGERATED", "OPEN_CHASSIS"] as const;

export type BodyTypeValue = (typeof BODY_TYPES)[number];

/** The fields `orderForVehiclesPage` reads. */
export type VehiclesPageOrderFields = {
  category: string;
  label: string;
  homepageSortOrder: number;
  showOnVehiclesPage: boolean;
};

function categoryRank(category: string): number {
  const index = (VEHICLE_CATEGORY_ORDER as readonly string[]).indexOf(category);
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

/**
 * The types the `/vehicles` page lists, in page order: types an admin hid from
 * the page removed, then category, then the admin's homepage position, then
 * the English label. `showOnHomepage` is deliberately ignored — this page is
 * the full catalogue, the homepage is a curated subset.
 */
export function orderForVehiclesPage<Row extends VehiclesPageOrderFields>(
  rows: readonly Row[],
): Row[] {
  return rows
    .filter((row) => row.showOnVehiclesPage)
    .sort(
      (a, b) =>
        categoryRank(a.category) - categoryRank(b.category) ||
        a.homepageSortOrder - b.homepageSortOrder ||
        a.label.localeCompare(b.label, "en"),
    );
}

/** What the page says about a type's cooling. */
export type CoolingRegime =
  | { kind: "range"; minTempC: number; maxTempC: number }
  | { kind: "from"; minTempC: number }
  | { kind: "upTo"; maxTempC: number }
  | { kind: "refrigerated" }
  | { kind: "none" };

/**
 * The cooling line for one type: an admin-entered range wins; otherwise a
 * refrigerated body reads "Refrigerated" without figures, and anything else
 * "No cooling".
 */
export function coolingRegime(row: {
  minTempC: number | null;
  maxTempC: number | null;
  bodyTypes: readonly string[];
}): CoolingRegime {
  const { minTempC, maxTempC } = row;

  if (minTempC !== null && maxTempC !== null) {
    return { kind: "range", minTempC, maxTempC };
  }
  if (minTempC !== null) {
    return { kind: "from", minTempC };
  }
  if (maxTempC !== null) {
    return { kind: "upTo", maxTempC };
  }

  return row.bodyTypes.includes("REFRIGERATED")
    ? { kind: "refrigerated" }
    : { kind: "none" };
}

/**
 * A temperature as the page prints it: a true minus sign (U+2212) for
 * negatives, an explicit `+` for positives, and a narrow no-break space before
 * `°C` — "−18 °C", "+4 °C", "0 °C".
 */
export function formatTemperatureC(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const magnitude = String(Math.abs(rounded));
  const sign = rounded < 0 ? "\u2212" : rounded > 0 ? "+" : "";
  return `${sign}${magnitude}\u202f°C`;
}

/**
 * Cargo volume in m³, or `null` for an open body (`cargoHeightM === 0` means
 * "no height limit", so there is no box to measure).
 */
export function cargoVolumeM3(row: {
  cargoLengthM: number;
  cargoWidthM: number;
  cargoHeightM: number;
}): number | null {
  if (row.cargoHeightM <= 0) {
    return null;
  }
  return row.cargoLengthM * row.cargoWidthM * row.cargoHeightM;
}

// ---------------------------------------------------------------------------
// Admin validation
// ---------------------------------------------------------------------------

/** Accepted cooling range, °C. Wider than any reefer the fleet runs. */
export const TEMP_C_MIN = -40;
export const TEMP_C_MAX = 40;

/** Longest marketing blurb, per language. */
export const MAX_DESCRIPTION_LENGTH = 500;

/**
 * Upper bounds for the physical specs. Generous enough for a 24 t articulated
 * semi-trailer (13.6 × 2.48 × 2.7 m) with headroom, tight enough to catch a
 * unit slip (kg typed as grams, cm typed as m).
 */
export const SPEC_LIMITS = {
  maxPayloadKg: 60_000,
  cargoLengthM: 20,
  cargoWidthM: 4,
  cargoHeightM: 5,
} as const;

/** The marketing fields of the `/vehicles` page. */
export type VehiclesPageFieldsUpdate = {
  showOnVehiclesPage?: boolean;
  descriptionEn?: string | null;
  descriptionKa?: string | null;
  minTempC?: number | null;
  maxTempC?: number | null;
};

/** The physical specification — feeds cargo-fit, dispatch and the load board. */
export type VehicleSpecUpdate = {
  maxPayloadKg?: number;
  cargoLengthM?: number;
  cargoWidthM?: number;
  cargoHeightM?: number;
  loadingAccessType?: LoadingAccessTypeValue;
  bodyTypes?: BodyTypeValue[];
};

export const VEHICLES_PAGE_FIELD_KEYS = [
  "showOnVehiclesPage",
  "descriptionEn",
  "descriptionKa",
  "minTempC",
  "maxTempC",
] as const;

export const VEHICLE_SPEC_FIELD_KEYS = [
  "maxPayloadKg",
  "cargoLengthM",
  "cargoWidthM",
  "cargoHeightM",
  "loadingAccessType",
  "bodyTypes",
] as const;

/**
 * Why a field was refused. The route turns each into a localized message; the
 * code is what the specs assert on.
 */
export type VehicleFieldError =
  | { code: "notBoolean"; field: string }
  | { code: "descriptionInvalid"; field: string; max: number }
  | { code: "temperatureInvalid"; field: string; min: number; max: number }
  | { code: "temperatureOrder" }
  | { code: "specNumberInvalid"; field: string; max: number }
  | { code: "heightInvalid"; max: number }
  | { code: "loadingAccessInvalid" }
  | { code: "bodyTypesInvalid" };

type Parsed<T> = { data: T } | { error: VehicleFieldError };

function parseDescription(
  value: unknown,
  field: string,
): { value: string | null } | { error: VehicleFieldError } {
  if (value === null) {
    return { value: null };
  }
  if (typeof value !== "string") {
    return {
      error: { code: "descriptionInvalid", field, max: MAX_DESCRIPTION_LENGTH },
    };
  }
  const trimmed = value.trim();
  if (trimmed.length > MAX_DESCRIPTION_LENGTH) {
    return {
      error: { code: "descriptionInvalid", field, max: MAX_DESCRIPTION_LENGTH },
    };
  }
  // An emptied box clears the blurb rather than storing "".
  return { value: trimmed === "" ? null : trimmed };
}

function parseTemperature(
  value: unknown,
  field: string,
): { value: number | null } | { error: VehicleFieldError } {
  if (value === null) {
    return { value: null };
  }
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < TEMP_C_MIN ||
    value > TEMP_C_MAX
  ) {
    return {
      error: {
        code: "temperatureInvalid",
        field,
        min: TEMP_C_MIN,
        max: TEMP_C_MAX,
      },
    };
  }
  return { value };
}

/**
 * Validates the `/vehicles` page fields of a PATCH body. Keys absent from
 * `record` are left out of the result (column untouched). `current` is the
 * row's stored range, so a request changing one bound is checked against the
 * other bound as it will be after the write.
 */
export function parseVehiclesPageFields(
  record: Record<string, unknown>,
  current: { minTempC: number | null; maxTempC: number | null },
): Parsed<VehiclesPageFieldsUpdate> {
  const data: VehiclesPageFieldsUpdate = {};

  if ("showOnVehiclesPage" in record) {
    if (typeof record.showOnVehiclesPage !== "boolean") {
      return { error: { code: "notBoolean", field: "showOnVehiclesPage" } };
    }
    data.showOnVehiclesPage = record.showOnVehiclesPage;
  }

  for (const field of ["descriptionEn", "descriptionKa"] as const) {
    if (field in record) {
      const parsed = parseDescription(record[field], field);
      if ("error" in parsed) {
        return parsed;
      }
      data[field] = parsed.value;
    }
  }

  for (const field of ["minTempC", "maxTempC"] as const) {
    if (field in record) {
      const parsed = parseTemperature(record[field], field);
      if ("error" in parsed) {
        return parsed;
      }
      data[field] = parsed.value;
    }
  }

  const nextMin =
    data.minTempC !== undefined ? data.minTempC : current.minTempC;
  const nextMax =
    data.maxTempC !== undefined ? data.maxTempC : current.maxTempC;
  if (nextMin !== null && nextMax !== null && nextMin > nextMax) {
    return { error: { code: "temperatureOrder" } };
  }

  return { data };
}

function isPositiveWithin(value: unknown, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= max
  );
}

/**
 * Validates the physical-spec fields of a PATCH body. Strict, because these
 * drive cargo-fit, dispatch matching and the load board the moment they are
 * written: positive finite numbers under `SPEC_LIMITS`, height `0` allowed
 * (open body, no height limit), enums checked, and `bodyTypes` a non-empty
 * list of distinct known bodies.
 */
export function parseVehicleSpecFields(
  record: Record<string, unknown>,
): Parsed<VehicleSpecUpdate> {
  const data: VehicleSpecUpdate = {};

  for (const field of [
    "maxPayloadKg",
    "cargoLengthM",
    "cargoWidthM",
  ] as const) {
    if (field in record) {
      const value = record[field];
      if (!isPositiveWithin(value, SPEC_LIMITS[field])) {
        return {
          error: {
            code: "specNumberInvalid",
            field,
            max: SPEC_LIMITS[field],
          },
        };
      }
      data[field] = value;
    }
  }

  if ("cargoHeightM" in record) {
    const value = record.cargoHeightM;
    if (value !== 0 && !isPositiveWithin(value, SPEC_LIMITS.cargoHeightM)) {
      return {
        error: { code: "heightInvalid", max: SPEC_LIMITS.cargoHeightM },
      };
    }
    data.cargoHeightM = value as number;
  }

  if ("loadingAccessType" in record) {
    const value = record.loadingAccessType;
    if (
      typeof value !== "string" ||
      !(LOADING_ACCESS_TYPES as readonly string[]).includes(value)
    ) {
      return { error: { code: "loadingAccessInvalid" } };
    }
    data.loadingAccessType = value as LoadingAccessTypeValue;
  }

  if ("bodyTypes" in record) {
    const value = record.bodyTypes;
    if (
      !Array.isArray(value) ||
      value.length === 0 ||
      !value.every(
        (entry) =>
          typeof entry === "string" &&
          (BODY_TYPES as readonly string[]).includes(entry),
      ) ||
      new Set(value).size !== value.length
    ) {
      return { error: { code: "bodyTypesInvalid" } };
    }
    // Stored in enum order, so the same set always reads the same way.
    data.bodyTypes = BODY_TYPES.filter((body) => value.includes(body));
  }

  return { data };
}

// ---------------------------------------------------------------------------
// Page copy (admin-editable, per locale)
// ---------------------------------------------------------------------------

/**
 * The `HomePageSection.type` the page's copy is stored under, one row per
 * locale. It reuses the home-page content table rather than a new one, but it
 * is not a home-page section: the home-page loader, the home-page CMS list and
 * its bulk actions all skip it (see `isVehiclesPageSectionType`), and it is
 * edited only from Admin → Content → Vehicles.
 */
export const VEHICLES_PAGE_SECTION_TYPE = "vehicles_page";

export function isVehiclesPageSectionType(type: string): boolean {
  return type === VEHICLES_PAGE_SECTION_TYPE;
}

/** Authored page copy. An empty field falls back to the catalog default. */
export type VehiclesPageCopy = {
  heading: string;
  intro: string;
  seoTitle: string;
  seoDescription: string;
};

export const VEHICLES_PAGE_COPY_KEYS = [
  "heading",
  "intro",
  "seoTitle",
  "seoDescription",
] as const satisfies readonly (keyof VehiclesPageCopy)[];

export const VEHICLES_PAGE_COPY_LIMITS: Record<keyof VehiclesPageCopy, number> =
  {
    heading: 120,
    intro: 600,
    seoTitle: 70,
    seoDescription: 200,
  };

export const EMPTY_VEHICLES_PAGE_COPY: VehiclesPageCopy = {
  heading: "",
  intro: "",
  seoTitle: "",
  seoDescription: "",
};

/**
 * Reads a stored `content` value leniently: a missing or non-string field is
 * empty (default), so a hand-edited row never breaks the page.
 */
export function readVehiclesPageCopy(content: unknown): VehiclesPageCopy {
  if (typeof content !== "object" || content === null) {
    return { ...EMPTY_VEHICLES_PAGE_COPY };
  }
  const record = content as Record<string, unknown>;
  const copy = { ...EMPTY_VEHICLES_PAGE_COPY };
  for (const key of VEHICLES_PAGE_COPY_KEYS) {
    const value = record[key];
    copy[key] = typeof value === "string" ? value.trim() : "";
  }
  return copy;
}

/**
 * Validates a PUT body's copy strictly: every key must be a string (empty
 * allowed — it means "use the default"), within its length limit.
 */
export function parseVehiclesPageCopy(
  record: Record<string, unknown>,
): { data: VehiclesPageCopy } | { error: { field: string; max: number } } {
  const copy = { ...EMPTY_VEHICLES_PAGE_COPY };
  for (const key of VEHICLES_PAGE_COPY_KEYS) {
    const value = record[key] ?? "";
    const max = VEHICLES_PAGE_COPY_LIMITS[key];
    if (typeof value !== "string" || value.trim().length > max) {
      return { error: { field: key, max } };
    }
    copy[key] = value.trim();
  }
  return { data: copy };
}
