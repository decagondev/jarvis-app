// Web access for the web tools (S25). The Worker implements it with the SSRF-guarded fetch, Open-Meteo and an
// optional search provider; browser-direct turns use the same tools over `/api/web/*`, so nothing is fetched
// from the page itself.

/** Readable text from one web page. `url` is the final address after redirects. */
export type PageText = { url: string; title: string; text: string; truncated: boolean };

/** Where to look up the weather: a place name, or the device's rounded coordinates (with consent). */
export type WeatherQuery = { place: string } | { latitude: number; longitude: number };

export type WeatherReport = {
  /** "Paris, Île-de-France, France", or "your location" for coordinates. */
  place: string;
  temperatureC: number;
  feelsLikeC: number;
  condition: string;
  windKph: number;
  highC: number;
  lowC: number;
  /** Highest chance of rain today, 0–100, when known. */
  rainChance: number | null;
};

export type SearchResult = { title: string; url: string; snippet: string };

export interface WebAccess {
  fetchPage(url: string, signal: AbortSignal): Promise<PageText>;
  weather(query: WeatherQuery, signal: AbortSignal): Promise<WeatherReport>;
  /** Absent when no search provider key is configured. */
  search?(query: string, signal: AbortSignal): Promise<SearchResult[]>;
}

/** A web tool failure with a message fit for the model and the transcript (not a crash). */
export class WebToolError extends Error {
  override name = "WebToolError";
}

/** Device coordinates are rounded to about a kilometre before they leave the page. */
export const roundCoordinate = (n: number) => Math.round(n * 100) / 100;
