/**
 * The booking form's state as it is carried across a language switch
 * (`src/lib/locale-switch-carryover.ts` explains the mechanism).
 *
 * What travels is everything the client typed or picked: the route and its
 * coordinates, each stop's Contact Info, helpers / floors / elevators, the goods
 * list (incl. the furniture assembly picked per line), the load space, the
 * vehicle, the service level, the date and time slot, and the notes.
 *
 * What does not: the price estimate (it is re-quoted from the restored inputs,
 * never shown stale), cargo photos (`File`s cannot be serialised; the client
 * re-attaches them), anything about a submission in flight, and no payment data
 * at all — the booking form collects none.
 *
 * Read back field by field rather than cast, like the booking draft: storage is
 * writable by anything running on the origin. An unreadable field falls back to
 * `null` (keep the form's own value) rather than poisoning the rest.
 *
 * Only pure imports, so `tests/booking-locale-snapshot.spec.ts` can check it.
 */

import {
  readLocationHelp,
  type LocationHelp,
} from "@/components/home/booking-pricing";
import {
  readStopContact,
  type StopContact,
} from "@/components/home/stop-contact";
import type { PickerLine, PickerMode } from "@/components/home/item-list-lines";
import {
  isGoodsShortcutCode,
  type GoodsShortcutCode,
  type ItemGroupCode,
} from "@/lib/goods-shortcuts";
import {
  isAssemblyServiceKind,
  isCustomAssemblyGroup,
} from "@/lib/orders/assembly";
import {
  CUSTOM_SIZE_PRESETS,
  MAX_LINE_QUANTITY,
  MAX_PALLET_COUNT,
  PALLET_CONTENTS,
  PALLET_TYPES,
  PALLET_WEIGHT_PRESETS,
  type ChassisTypeKey,
} from "@/lib/orders/load-plan";
import {
  CUSTOM_LABEL_MAX_LENGTH,
  MAX_ITEM_LINES,
} from "@/lib/orders/parse-items";

export const BOOKING_FORM_CARRYOVER_KEY = "bookingForm";

type LatLng = { lat: number; lng: number };

type ServiceLevelKey = "PRIORITY" | "REGULAR" | "POOLING";

export type BookingFormSnapshot = {
  pickupAddress: string;
  pickupLocation: LatLng | null;
  dropoffAddress: string;
  dropoffLocation: LatLng | null;
  pickupContact: StopContact | null;
  dropoffContact: StopContact | null;
  pickupHelp: LocationHelp | null;
  dropoffHelp: LocationHelp | null;
  goodsShortcut: GoodsShortcutCode | null;
  loadMode: PickerMode;
  itemLines: PickerLine[];
  pickerGroup: ItemGroupCode | null;
  chosenBodyType: ChassisTypeKey | null;
  vehicleTypeCode: string;
  vehicleChosenByClient: boolean;
  serviceLevel: ServiceLevelKey | null;
  /** The chosen day as a local `YYYY-MM-DD`, or `null` for none. */
  scheduledDate: string | null;
  /** The chosen `HH:MM` slot, or `""` for none. */
  scheduledTime: string;
  description: string;
};

const SERVICE_LEVELS: readonly ServiceLevelKey[] = [
  "PRIORITY",
  "REGULAR",
  "POOLING",
];
const CHASSIS_TYPES: readonly ChassisTypeKey[] = [
  "DRY_BOX",
  "REFRIGERATED",
  "OPEN_CHASSIS",
];
const ITEM_GROUP_CODES: readonly ItemGroupCode[] = [
  "LIVING_ROOM",
  "BEDROOM",
  "KITCHEN_APPLIANCES",
  "COMMERCIAL_AUTOMOTIVE",
  "COMMERCIAL_PHARMA",
  "COMMERCIAL_FOOD_BEVERAGE",
  "COMMERCIAL_OTHER",
  "OFFICE",
  "BOXES_PARCELS",
  "OUTDOOR_SPORTS",
  "CHILLED_FOOD",
  "BUILDING_MATERIALS",
  "EVENT_EQUIPMENT",
];

/** A local calendar day as `YYYY-MM-DD` (not UTC: the picker is local). */
export function localDayKey(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `YYYY-MM-DD` back to local midnight, or `null` when it is not one. */
export function dateFromDayKey(key: string | null): Date | null {
  if (key === null) {
    return null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) {
    return null;
  }
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

function readString(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.slice(0, maxLength) : "";
}

function readLatLng(value: unknown): LatLng | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { lat, lng } = value as { lat?: unknown; lng?: unknown };
  return typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng)
    ? { lat, lng }
    : null;
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | null {
  return typeof value === "string" &&
    (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

function positiveNumber(value: unknown, max: number): number | null {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= max
    ? value
    : null;
}

function quantity(value: unknown, max: number): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= max
    ? value
    : null;
}

/** One picker line, or `null` when it is not a shape the picker writes. */
export function readPickerLine(value: unknown): PickerLine | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const id = readString(record.id, 40);
  if (!id) {
    return null;
  }
  const assemblyService = isAssemblyServiceKind(record.assemblyService)
    ? record.assemblyService
    : null;

  switch (record.kind) {
    case "CATALOGUE": {
      const code = readString(record.code, 100);
      const qty = quantity(record.quantity, MAX_LINE_QUANTITY);
      return code && qty !== null
        ? { id, kind: "CATALOGUE", code, quantity: qty, assemblyService }
        : null;
    }
    case "CUSTOM": {
      const label = readString(record.label, CUSTOM_LABEL_MAX_LENGTH);
      const qty = quantity(record.quantity, MAX_LINE_QUANTITY);
      const lengthM = positiveNumber(record.lengthM, 100);
      const widthM = positiveNumber(record.widthM, 100);
      const heightM = positiveNumber(record.heightM, 100);
      const weightKg = positiveNumber(record.weightKg, 100_000);
      if (
        qty === null ||
        lengthM === null ||
        widthM === null ||
        heightM === null ||
        weightKg === null
      ) {
        return null;
      }
      return {
        id,
        kind: "CUSTOM",
        label,
        quantity: qty,
        customGroup: isCustomAssemblyGroup(record.customGroup)
          ? record.customGroup
          : null,
        assemblyService,
        preset: oneOf(
          record.preset,
          Object.keys(
            CUSTOM_SIZE_PRESETS,
          ) as (keyof typeof CUSTOM_SIZE_PRESETS)[],
        ),
        lengthM,
        widthM,
        heightM,
        weightKg,
      };
    }
    case "PALLET": {
      const palletType = oneOf(
        record.palletType,
        Object.keys(PALLET_TYPES) as (keyof typeof PALLET_TYPES)[],
      );
      const contents = oneOf(
        record.contents,
        Object.keys(PALLET_CONTENTS) as (keyof typeof PALLET_CONTENTS)[],
      );
      const qty = quantity(record.quantity, MAX_PALLET_COUNT);
      const heightM = positiveNumber(record.heightM, 100);
      const weightKg = positiveNumber(record.weightKg, 100_000);
      if (
        palletType === null ||
        contents === null ||
        qty === null ||
        heightM === null ||
        weightKg === null
      ) {
        return null;
      }
      return {
        id,
        kind: "PALLET",
        palletType,
        contents,
        quantity: qty,
        heightM,
        weightPreset: oneOf(
          record.weightPreset,
          Object.keys(
            PALLET_WEIGHT_PRESETS,
          ) as (keyof typeof PALLET_WEIGHT_PRESETS)[],
        ),
        weightKg,
      };
    }
    default:
      return null;
  }
}

/**
 * The snapshot read back from storage, or `null` when it is not one. Lines
 * that do not parse are dropped individually; ids are de-duplicated so React
 * keys stay unique.
 */
export function readBookingFormSnapshot(
  value: unknown,
): BookingFormSnapshot | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;

  const pickupAddress = readString(record.pickupAddress, 500);
  const dropoffAddress = readString(record.dropoffAddress, 500);

  const seenIds = new Set<string>();
  const itemLines: PickerLine[] = [];
  if (Array.isArray(record.itemLines)) {
    for (const raw of record.itemLines.slice(0, MAX_ITEM_LINES * 2)) {
      const line = readPickerLine(raw);
      if (line && !seenIds.has(line.id)) {
        seenIds.add(line.id);
        itemLines.push(line);
      }
    }
  }

  const scheduledDate =
    typeof record.scheduledDate === "string" &&
    dateFromDayKey(record.scheduledDate) !== null
      ? record.scheduledDate
      : null;
  const scheduledTime =
    typeof record.scheduledTime === "string" &&
    /^\d{2}:\d{2}$/.test(record.scheduledTime)
      ? record.scheduledTime
      : "";

  return {
    pickupAddress,
    // A coordinate travels only with its address text, as in the draft.
    pickupLocation: pickupAddress ? readLatLng(record.pickupLocation) : null,
    dropoffAddress,
    dropoffLocation: dropoffAddress ? readLatLng(record.dropoffLocation) : null,
    pickupContact: readStopContact(record.pickupContact),
    dropoffContact: readStopContact(record.dropoffContact),
    pickupHelp: readLocationHelp(record.pickupHelp),
    dropoffHelp: readLocationHelp(record.dropoffHelp),
    goodsShortcut:
      typeof record.goodsShortcut === "string" &&
      isGoodsShortcutCode(record.goodsShortcut)
        ? record.goodsShortcut
        : null,
    loadMode: record.loadMode === "pallets" ? "pallets" : "items",
    itemLines,
    pickerGroup: oneOf(record.pickerGroup, ITEM_GROUP_CODES),
    chosenBodyType: oneOf(record.chosenBodyType, CHASSIS_TYPES),
    vehicleTypeCode: readString(record.vehicleTypeCode, 100),
    vehicleChosenByClient: record.vehicleChosenByClient === true,
    serviceLevel: oneOf(record.serviceLevel, SERVICE_LEVELS),
    scheduledDate,
    scheduledTime: scheduledDate === null ? "" : scheduledTime,
    description: readString(record.description, 10_000),
  };
}
