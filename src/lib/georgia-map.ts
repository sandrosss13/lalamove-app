/**
 * A small schematic map of Georgia for the `/coverage` page: the country's
 * internationally recognised border (Abkhazia and Tskhinvali region included)
 * as one SVG path, and the coordinates of the cities that can carry a pin.
 *
 * Projection: plain equirectangular over a fixed box — longitude 39.9°E–46.8°E
 * maps linearly onto x 0–640, latitude 43.7°N–41.0°N onto y 0–320. Coarse on
 * purpose (a pin is a few pixels wide), but the outline and the pins go
 * through the same formula, so they line up.
 *
 * Pure module: no React, no i18n, no server imports, so a spec can load it.
 */

export const GEORGIA_MAP_WIDTH = 640;
export const GEORGIA_MAP_HEIGHT = 320;

/** The geographic box the map covers. */
export const GEORGIA_MAP_BOUNDS = {
  west: 39.9,
  east: 46.8,
  north: 43.7,
  south: 41.0,
} as const;

/** Georgia's border in map units (see the projection above). */
export const GEORGIA_OUTLINE_PATH =
  "M9 38 L33 14 L70 20 L111 38 L158 56 L199 60 L241 68 L274 62 L306 89 L348 107 L376 134 L403 128 L431 116 L459 111 L487 119 L506 139 L543 145 L533 178 L561 198 L598 207 L631 219 L617 237 L594 261 L580 296 L538 284 L496 267 L473 284 L436 293 L399 292 L362 302 L329 302 L306 284 L269 261 L241 267 L195 261 L167 263 L153 257 L162 237 L172 207 L160 184 L148 148 L139 119 L102 83 L60 65 Z";

export type MapPoint = { x: number; y: number };

/** Projects a latitude/longitude onto the map box (x right, y down). */
export function projectToGeorgiaMap(lat: number, lon: number): MapPoint {
  const { west, east, north, south } = GEORGIA_MAP_BOUNDS;
  return {
    x: ((lon - west) / (east - west)) * GEORGIA_MAP_WIDTH,
    y: ((north - lat) / (north - south)) * GEORGIA_MAP_HEIGHT,
  };
}

/**
 * Approximate town-centre coordinates (`[lat, lon]`), keyed by the city's
 * `cities.georgianCities` catalog key (`cityNameKey` of its English name).
 * A city missing here simply gets no pin.
 */
export const GEORGIAN_CITY_COORDINATES: Readonly<
  Record<string, readonly [lat: number, lon: number]>
> = {
  tbilisi: [41.715, 44.827],
  batumi: [41.617, 41.637],
  kutaisi: [42.268, 42.695],
  rustavi: [41.55, 44.993],
  gori: [41.984, 44.116],
  zugdidi: [42.509, 41.871],
  poti: [42.146, 41.672],
  samtredia: [42.154, 42.352],
  khashuri: [41.995, 43.599],
  senaki: [42.27, 42.068],
  zestaponi: [42.11, 43.053],
  marneuli: [41.476, 44.808],
  telavi: [41.92, 45.473],
  akhaltsikhe: [41.639, 42.983],
  ozurgeti: [41.924, 42.007],
  kobuleti: [41.821, 41.779],
  chiatura: [42.29, 43.281],
  tskaltubo: [42.326, 42.599],
  sagarejo: [41.734, 45.331],
  gardabani: [41.461, 45.093],
  bolnisi: [41.448, 44.539],
  akhalkalaki: [41.405, 43.486],
  borjomi: [41.839, 43.379],
  kaspi: [41.925, 44.423],
  mtskheta: [41.845, 44.719],
  tkibuli: [42.35, 42.998],
  kareli: [42.02, 43.897],
  gurjaani: [41.743, 45.8],
  kvareli: [41.947, 45.815],
  lanchkhuti: [42.09, 42.03],
  sachkhere: [42.345, 43.419],
  khobi: [42.316, 41.898],
  martvili: [42.414, 42.379],
  tsalenjikha: [42.604, 42.068],
  ambrolauri: [42.521, 43.162],
  oni: [42.579, 43.442],
  mestia: [43.045, 42.729],
  sighnaghi: [41.62, 45.922],
  dedoplistsqaro: [41.465, 46.105],
  lagodekhi: [41.827, 46.277],
  akhmeta: [42.031, 45.208],
  dusheti: [42.085, 44.699],
  tsalka: [41.595, 44.088],
  dmanisi: [41.33, 44.203],
  ninotsminda: [41.264, 43.591],
  khelvachauri: [41.586, 41.669],
};

/** A city's position on the map, or `null` when its coordinates are unknown. */
export function georgiaMapPoint(cityKey: string): MapPoint | null {
  const coordinates = Object.hasOwn(GEORGIAN_CITY_COORDINATES, cityKey)
    ? GEORGIAN_CITY_COORDINATES[cityKey]
    : undefined;
  return coordinates
    ? projectToGeorgiaMap(coordinates[0], coordinates[1])
    : null;
}
