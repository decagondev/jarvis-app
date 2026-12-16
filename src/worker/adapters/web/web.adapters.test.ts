import { describe, expect, it, vi } from "vitest";
import { WebToolError } from "../../../shared/ports/web";
import { braveSearch } from "./brave-search";
import { OPEN_METEO, openMeteo } from "./open-meteo";
import { fetchPublicPage } from "./page-fetch";

const signal = () => new AbortController().signal;
const html = (body: string, init: ResponseInit = {}) =>
  new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, ...init });

describe("fetchPublicPage (S25, RISK-04)", () => {
  it("reads a page as text without following redirects automatically", async () => {
    const fetchMock = vi.fn(async () => html("<title>Hi</title><p>Hello there</p>"));
    const page = await fetchPublicPage(fetchMock, "https://example.com/a#x", { signal: signal() });
    expect(page).toEqual({ url: "https://example.com/a", title: "Hi", text: "Hello there", truncated: false });
    expect(fetchMock).toHaveBeenCalledWith("https://example.com/a", expect.objectContaining({ redirect: "manual" }));
  });

  it("refuses a private address before any request", async () => {
    const fetchMock = vi.fn();
    await expect(fetchPublicPage(fetchMock, "http://169.254.169.254/", { signal: signal() })).rejects.toThrow(
      WebToolError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("checks every redirect against the guard, so a public page can't bounce to a private one", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url === "https://example.com/go"
        ? new Response(null, { status: 302, headers: { location: "http://127.0.0.1/admin" } })
        : html("secret"),
    );
    await expect(fetchPublicPage(fetchMock, "https://example.com/go", { signal: signal() })).rejects.toThrow(
      /Private, local and internal/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("follows a few public redirects, then gives up", async () => {
    let n = 0;
    const loop = vi.fn(async () => new Response(null, { status: 301, headers: { location: `/r${++n}` } }));
    await expect(fetchPublicPage(loop, "https://example.com/", { signal: signal() })).rejects.toThrow(
      "The page redirected too many times.",
    );
    expect(loop).toHaveBeenCalledTimes(5);
    const once = vi.fn(async (url: string) =>
      url.endsWith("/old") ? new Response(null, { status: 301, headers: { location: "/new" } }) : html("<p>New</p>"),
    );
    expect((await fetchPublicPage(once, "https://example.com/old", { signal: signal() })).url).toBe(
      "https://example.com/new",
    );
  });

  it("refuses pages that aren't text, and reports error statuses", async () => {
    const image = vi.fn(async () => new Response("x", { headers: { "content-type": "image/png" } }));
    await expect(fetchPublicPage(image, "https://example.com/a.png", { signal: signal() })).rejects.toThrow(
      "That address isn't a readable page (it's image/png).",
    );
    const missing = vi.fn(async () => new Response("no", { status: 404, statusText: "Not Found" }));
    await expect(fetchPublicPage(missing, "https://example.com/x", { signal: signal() })).rejects.toThrow(
      "The page answered 404 Not Found.",
    );
  });

  it("stops downloading at the byte limit and caps the text", async () => {
    const big = vi.fn(async () => html(`<p>${"a".repeat(5000)}</p>`));
    const page = await fetchPublicPage(big, "https://example.com/", { signal: signal(), limits: { maxBytes: 100 } });
    expect(page.truncated).toBe(true);
    expect(page.text.length).toBeLessThanOrEqual(100);
    const long = await fetchPublicPage(big, "https://example.com/", { signal: signal(), limits: { maxChars: 50 } });
    expect(long).toMatchObject({ truncated: true });
    expect(long.text).toHaveLength(50);
  });

  it("gives up on a slow page with a message, and passes a user's stop through", async () => {
    const slow = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
        ),
    );
    await expect(
      fetchPublicPage(slow, "https://example.com/", { signal: signal(), limits: { timeoutMs: 20 } }),
    ).rejects.toThrow("The page took too long to answer.");
    const stop = new AbortController();
    const pending = fetchPublicPage(slow, "https://example.com/", { signal: stop.signal });
    stop.abort();
    await expect(pending).rejects.not.toBeInstanceOf(WebToolError);
  });
});

describe("Open-Meteo weather (S25)", () => {
  const forecast = {
    current: { temperature_2m: 14.4, apparent_temperature: 12.6, weather_code: 61, wind_speed_10m: 11.2 },
    daily: { temperature_2m_max: [16.1], temperature_2m_min: [9.8], precipitation_probability_max: [70] },
  };

  it("geocodes a place, then reads the forecast", async () => {
    const urls: string[] = [];
    const fetchMock = vi.fn(async (url: string) => {
      urls.push(url);
      return Response.json(
        url.startsWith(OPEN_METEO.geocoding)
          ? {
              results: [
                { name: "Paris", admin1: "Île-de-France", country: "France", latitude: 48.85, longitude: 2.35 },
              ],
            }
          : forecast,
      );
    });
    const report = await openMeteo(fetchMock)({ place: "Paris" }, signal());
    expect(report).toEqual({
      place: "Paris, Île-de-France, France",
      temperatureC: 14.4,
      feelsLikeC: 12.6,
      condition: "light rain",
      windKph: 11.2,
      highC: 16.1,
      lowC: 9.8,
      rainChance: 70,
    });
    expect(new URL(urls[0]).searchParams.get("name")).toBe("Paris");
    expect(new URL(urls[1]).searchParams.get("latitude")).toBe("48.85");
  });

  it("uses coordinates directly, and says so when a place isn't found or the service fails", async () => {
    const direct = vi.fn(async () => Response.json(forecast));
    expect((await openMeteo(direct)({ latitude: 51.5, longitude: -0.12 }, signal())).place).toBe("your location");
    expect(direct).toHaveBeenCalledTimes(1);
    const none = vi.fn(async () => Response.json({}));
    await expect(openMeteo(none)({ place: "Nowhereville" }, signal())).rejects.toThrow(
      "No place called “Nowhereville” was found.",
    );
    const down = vi.fn(async () => new Response("", { status: 503 }));
    await expect(openMeteo(down)({ place: "Paris" }, signal())).rejects.toThrow("The weather service answered 503.");
  });
});

describe("Brave search (S25)", () => {
  it("sends the key in a header, never the URL, and maps results", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({
        web: {
          results: [{ title: "<b>Jazz</b>", url: "https://j.example", description: "Music" }, { title: "No url" }],
        },
      }),
    );
    const results = await braveSearch(fetchMock, "brave-key")("jazz", signal());
    expect(results).toEqual([{ title: "Jazz", url: "https://j.example", snippet: "Music" }]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).not.toContain("brave-key");
    expect(new Headers(init?.headers).get("x-subscription-token")).toBe("brave-key");
  });

  it("explains a refused key and the rate limit", async () => {
    await expect(
      braveSearch(
        vi.fn(async () => new Response("", { status: 401 })),
        "k",
      )("q", signal()),
    ).rejects.toThrow("The search service refused the server's key.");
    await expect(
      braveSearch(
        vi.fn(async () => new Response("", { status: 429 })),
        "k",
      )("q", signal()),
    ).rejects.toThrow(/rate limit/);
  });
});
