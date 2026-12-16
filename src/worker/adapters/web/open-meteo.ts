import { type WeatherQuery, type WeatherReport, WebToolError } from "../../../shared/ports/web";
import { describeWeatherCode } from "../../../shared/web/weather-codes";
import type { FetchLike } from "../openai-compatible/tester";

export const OPEN_METEO = {
  geocoding: "https://geocoding-api.open-meteo.com/v1/search",
  forecast: "https://api.open-meteo.com/v1/forecast",
} as const;

type Geo = { name: string; admin1?: string; country?: string; latitude: number; longitude: number };
type Forecast = {
  current?: { temperature_2m: number; apparent_temperature: number; weather_code: number; wind_speed_10m: number };
  daily?: {
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_probability_max?: (number | null)[];
  };
};

/**
 * Weather from Open-Meteo (S25): keyless, so no secret to hold. A place name is geocoded first; coordinates come
 * from the page, already rounded. Fixed hosts, so no SSRF surface.
 */
export function openMeteo(fetchImpl: FetchLike, urls: { geocoding: string; forecast: string } = OPEN_METEO) {
  const getJson = async <T>(url: string, signal: AbortSignal): Promise<T> => {
    let res: Response;
    try {
      res = await fetchImpl(url, { method: "GET", signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]) });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new WebToolError("The weather service couldn't be reached.");
    }
    if (!res.ok) throw new WebToolError(`The weather service answered ${res.status}.`);
    return (await res.json()) as T;
  };
  return async function weather(query: WeatherQuery, signal: AbortSignal): Promise<WeatherReport> {
    let place = "your location";
    let at: { latitude: number; longitude: number };
    if ("place" in query) {
      const q = new URLSearchParams({ name: query.place, count: "1", language: "en", format: "json" });
      const geo = await getJson<{ results?: Geo[] }>(`${urls.geocoding}?${q}`, signal);
      const hit = geo.results?.[0];
      if (!hit) throw new WebToolError(`No place called “${query.place}” was found.`);
      place = [hit.name, hit.admin1, hit.country].filter((p, i, all) => p && all.indexOf(p) === i).join(", ");
      at = { latitude: hit.latitude, longitude: hit.longitude };
    } else {
      at = query;
    }
    const q = new URLSearchParams({
      latitude: String(at.latitude),
      longitude: String(at.longitude),
      current: "temperature_2m,apparent_temperature,weather_code,wind_speed_10m",
      daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max",
      timezone: "auto",
      forecast_days: "1",
      wind_speed_unit: "kmh",
    });
    const f = await getJson<Forecast>(`${urls.forecast}?${q}`, signal);
    if (!f.current || !f.daily) throw new WebToolError("The weather service sent an incomplete forecast.");
    const rain = f.daily.precipitation_probability_max?.[0];
    return {
      place,
      temperatureC: f.current.temperature_2m,
      feelsLikeC: f.current.apparent_temperature,
      condition: describeWeatherCode(f.current.weather_code),
      windKph: f.current.wind_speed_10m,
      highC: f.daily.temperature_2m_max[0],
      lowC: f.daily.temperature_2m_min[0],
      rainChance: typeof rain === "number" ? rain : null,
    };
  };
}
