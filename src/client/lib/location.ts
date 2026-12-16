import { roundCoordinate } from "../../shared/ports/web";

// The device's location for the weather tool (S25). Off unless the user turns it on for this device; then the
// browser asks its own permission. Coordinates are rounded to about a kilometre, kept in memory for ten
// minutes, sent with a turn and never stored by the server.

const KEY = "jarvis.location";
const FRESH_MS = 10 * 60_000;

export type Coordinates = { latitude: number; longitude: number };

export const locationConsent = {
  get: (): boolean => {
    try {
      return localStorage.getItem(KEY) === "on";
    } catch {
      return false;
    }
  },
  set: (on: boolean) => {
    try {
      if (on) localStorage.setItem(KEY, "on");
      else localStorage.removeItem(KEY);
    } catch {
      // storage unavailable: location simply stays off
    }
    cache = null;
  },
};

let cache: { at: number; coords: Coordinates } | null = null;

/** Asks the browser for the position; rejects with its error (such as permission denied). */
export function askPosition(geo: Geolocation | undefined = globalThis.navigator?.geolocation): Promise<Coordinates> {
  return new Promise((resolve, reject) => {
    if (!geo) {
      reject(new Error("This browser can't share its location."));
      return;
    }
    geo.getCurrentPosition(
      (p) => resolve({ latitude: roundCoordinate(p.coords.latitude), longitude: roundCoordinate(p.coords.longitude) }),
      (err) => reject(new Error(err.code === 1 ? "Location permission was denied." : "The location isn't available.")),
      { enableHighAccuracy: false, timeout: 4_000, maximumAge: FRESH_MS },
    );
  });
}

/** The location to send with a turn: only with consent, and never holds a turn up for long or fails it. */
export async function turnLocation(
  geo: Geolocation | undefined = globalThis.navigator?.geolocation,
  now: () => number = Date.now,
): Promise<Coordinates | undefined> {
  if (!locationConsent.get()) return undefined;
  if (cache && now() - cache.at < FRESH_MS) return cache.coords;
  try {
    const coords = await askPosition(geo);
    cache = { at: now(), coords };
    return coords;
  } catch {
    return undefined;
  }
}
