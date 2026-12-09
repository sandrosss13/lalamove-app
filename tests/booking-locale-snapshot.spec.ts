/**
 * The booking form's language-switch snapshot
 * (`src/components/home/booking-locale-snapshot.ts`): what round-trips through
 * JSON, and what an untrusted value is refused or clamped to.
 *
 * Pure. Run with
 * `E2E_BASE_URL=http://localhost:1 npx playwright test tests/booking-locale-snapshot.spec.ts`.
 */

import { expect, test } from "@playwright/test";

import {
  dateFromDayKey,
  localDayKey,
  readBookingFormSnapshot,
  readPickerLine,
} from "@/components/home/booking-locale-snapshot";

const FULL = {
  pickupAddress: "Rustaveli Ave 1, Tbilisi",
  pickupLocation: { lat: 41.7, lng: 44.8 },
  dropoffAddress: "Chavchavadze Ave 10, Tbilisi",
  dropoffLocation: { lat: 41.71, lng: 44.75 },
  pickupContact: {
    name: "Nino",
    phone: "+995555000000",
    buildingName: "",
    entrance: "2",
    comment: "",
    details: "",
  },
  dropoffContact: null,
  pickupHelp: {
    helpers: 2,
    floor: 3,
    cargoElevator: false,
    passengerElevator: true,
  },
  dropoffHelp: null,
  goodsShortcut: null,
  loadMode: "items",
  itemLines: [
    {
      id: "line-1",
      kind: "CATALOGUE",
      code: "SOFA_3_SEAT",
      quantity: 1,
      assemblyService: "DISASSEMBLY",
    },
    {
      id: "line-2",
      kind: "CUSTOM",
      label: "Piano",
      quantity: 1,
      customGroup: null,
      assemblyService: null,
      preset: null,
      lengthM: 1.5,
      widthM: 0.6,
      heightM: 1.2,
      weightKg: 200,
    },
  ],
  pickerGroup: "LIVING_ROOM",
  chosenBodyType: null,
  vehicleTypeCode: "VAN_M",
  vehicleChosenByClient: true,
  serviceLevel: "PRIORITY",
  scheduledDate: "2030-05-01",
  scheduledTime: "10:00",
  description: "Fragile",
};

test("a full snapshot round-trips through JSON", () => {
  const snapshot = readBookingFormSnapshot(JSON.parse(JSON.stringify(FULL)));
  expect(snapshot).not.toBeNull();
  expect(snapshot?.pickupAddress).toBe(FULL.pickupAddress);
  expect(snapshot?.pickupLocation).toEqual(FULL.pickupLocation);
  expect(snapshot?.pickupContact?.name).toBe("Nino");
  expect(snapshot?.pickupHelp?.helpers).toBe(2);
  expect(snapshot?.itemLines).toHaveLength(2);
  expect(snapshot?.itemLines[0]).toMatchObject({
    kind: "CATALOGUE",
    assemblyService: "DISASSEMBLY",
  });
  expect(snapshot?.pickerGroup).toBe("LIVING_ROOM");
  expect(snapshot?.vehicleTypeCode).toBe("VAN_M");
  expect(snapshot?.vehicleChosenByClient).toBe(true);
  expect(snapshot?.serviceLevel).toBe("PRIORITY");
  expect(snapshot?.scheduledDate).toBe("2030-05-01");
  expect(snapshot?.scheduledTime).toBe("10:00");
  expect(snapshot?.description).toBe("Fragile");
});

test("garbage is refused or falls back field by field", () => {
  expect(readBookingFormSnapshot(null)).toBeNull();
  expect(readBookingFormSnapshot("x")).toBeNull();
  const snapshot = readBookingFormSnapshot({
    pickupAddress: "",
    pickupLocation: { lat: 1, lng: 2 },
    serviceLevel: "VIP",
    pickerGroup: "NOPE",
    chosenBodyType: "SPACESHIP",
    scheduledDate: "tomorrow",
    scheduledTime: "10:00",
    itemLines: [
      { id: "a", kind: "CATALOGUE", code: "X", quantity: 0 },
      { id: "b", kind: "CATALOGUE", code: "X", quantity: 1 },
      { id: "b", kind: "CATALOGUE", code: "Y", quantity: 1 },
      { id: "c", kind: "MYSTERY" },
    ],
  });
  // A coordinate never travels without its address.
  expect(snapshot?.pickupLocation).toBeNull();
  expect(snapshot?.serviceLevel).toBeNull();
  expect(snapshot?.pickerGroup).toBeNull();
  expect(snapshot?.chosenBodyType).toBeNull();
  expect(snapshot?.scheduledDate).toBeNull();
  expect(snapshot?.scheduledTime).toBe("");
  expect(snapshot?.itemLines.map((line) => line.id)).toEqual(["b"]);
});

test("pallet lines are validated against the pallet tables", () => {
  expect(
    readPickerLine({
      id: "p1",
      kind: "PALLET",
      palletType: "EUR",
      contents: "GENERAL",
      quantity: 4,
      heightM: 1.2,
      weightPreset: "MEDIUM",
      weightKg: 400,
    }),
  ).toMatchObject({ kind: "PALLET", quantity: 4 });
  expect(
    readPickerLine({
      id: "p2",
      kind: "PALLET",
      palletType: "GIANT",
      contents: "GENERAL",
      quantity: 4,
      heightM: 1.2,
      weightPreset: null,
      weightKg: 400,
    }),
  ).toBeNull();
});

test("the scheduled day survives as a local calendar day", () => {
  const day = new Date(2030, 4, 1);
  expect(localDayKey(day)).toBe("2030-05-01");
  expect(dateFromDayKey("2030-05-01")?.getTime()).toBe(day.getTime());
  expect(dateFromDayKey("nope")).toBeNull();
});
