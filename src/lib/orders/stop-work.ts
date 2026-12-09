/**
 * The hands-on work at each stop of a job (pricing model v1), shaped once for
 * every driver-facing surface: the web hub's job sheet, load board and offer,
 * and the mobile API (`HubStopWork` in `src/lib/mobile-api/contracts.ts`,
 * which this type mirrors).
 *
 * No money here and no imports: the helpers' pay is `Order.helperPayout`,
 * read beside it, and a client component can use this module freely.
 */

/** Helpers, floor and elevators at one stop. */
export type StopWork = {
  /** Helpers booked at this stop (0–4). */
  helpers: number;
  /** The floor the load is on; 0 is the ground floor. */
  floor: number;
  /** Whether a cargo elevator can be used there. */
  cargoElevator: boolean;
  /** Whether a passenger elevator can be used there. */
  passengerElevator: boolean;
  /**
   * Always `false`. Completion once required the helpers' actual minutes at
   * this stop (helper overtime); that charge was removed. Kept in the shape
   * because the driver app (`HubStopWork` in the mobile API) still reads it
   * and gates its "Mark delivered" form on it.
   */
  helperMinutesRequired: boolean;
};

/** The `Order` columns `stopWorkOf` reads. */
export type StopWorkColumns = {
  pickupHelpers: number;
  pickupFloor: number;
  pickupCargoElevator: boolean;
  pickupPassengerElevator: boolean;
  dropoffHelpers: number;
  dropoffFloor: number;
  dropoffCargoElevator: boolean;
  dropoffPassengerElevator: boolean;
};

/** Both stops' work, from an order row. */
export function stopWorkOf(order: StopWorkColumns): {
  pickupWork: StopWork;
  dropoffWork: StopWork;
} {
  return {
    pickupWork: {
      helpers: order.pickupHelpers,
      floor: order.pickupFloor,
      cargoElevator: order.pickupCargoElevator,
      passengerElevator: order.pickupPassengerElevator,
      helperMinutesRequired: false,
    },
    dropoffWork: {
      helpers: order.dropoffHelpers,
      floor: order.dropoffFloor,
      cargoElevator: order.dropoffCargoElevator,
      passengerElevator: order.dropoffPassengerElevator,
      helperMinutesRequired: false,
    },
  };
}

/**
 * Whether a stop's work is worth showing: a helper, a floor above ground or an
 * elevator. Orders booked before v1 carry the column defaults (0, 0, false) at
 * both ends and describe their crew with `helperCount` alone, so a surface
 * falls back to that when neither stop says anything.
 */
export function hasStopWork(work: StopWork): boolean {
  return (
    work.helpers > 0 ||
    work.floor > 0 ||
    work.cargoElevator ||
    work.passengerElevator
  );
}
