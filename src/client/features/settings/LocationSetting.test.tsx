// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { locationConsent, turnLocation } from "../../lib/location";
import { LocationSetting } from "./LocationSetting";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

function geo(result: { latitude: number; longitude: number } | { code: number }) {
  return {
    getCurrentPosition: vi.fn((ok: PositionCallback, fail?: PositionErrorCallback | null) => {
      if ("code" in result) fail?.({ code: result.code } as GeolocationPositionError);
      else ok({ coords: result } as GeolocationPosition);
    }),
  } as unknown as Geolocation & { getCurrentPosition: ReturnType<typeof vi.fn> };
}

const box = () =>
  screen.getByRole("checkbox", { name: "Use this device's location for the weather" }) as HTMLInputElement;

describe("Settings → Account → Location (S25)", () => {
  it("is off by default, with no accessibility violations", async () => {
    render(
      <main>
        <LocationSetting geolocation={geo({ latitude: 1, longitude: 2 })} />
      </main>,
    );
    expect(box().checked).toBe(false);
    expect(screen.getByText(/rounded to about a kilometre/)).toBeTruthy();
    const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  it("asks the browser when turned on, and stays off if permission is denied", async () => {
    const denied = geo({ code: 1 });
    render(<LocationSetting geolocation={denied} />);
    fireEvent.click(box());
    await screen.findByText("Location permission was denied. Location stays off.");
    expect(box().checked).toBe(false);
    expect(locationConsent.get()).toBe(false);
    cleanup();

    const allowed = geo({ latitude: 51.50735, longitude: -0.12776 });
    render(<LocationSetting geolocation={allowed} />);
    fireEvent.click(box());
    await waitFor(() => expect(box().checked).toBe(true));
    expect(screen.getByRole("status").textContent).toMatch(/Location is on/);
    expect(locationConsent.get()).toBe(true);
    fireEvent.click(box());
    expect(locationConsent.get()).toBe(false);
  });
});

describe("the location sent with a turn (S25)", () => {
  it("is sent only with consent, rounded and reused for ten minutes, and never fails a turn", async () => {
    const g = geo({ latitude: 51.50735, longitude: -0.12776 });
    expect(await turnLocation(g)).toBeUndefined();
    expect(g.getCurrentPosition).not.toHaveBeenCalled();
    locationConsent.set(true);
    let t = 1_000;
    expect(await turnLocation(g, () => t)).toEqual({ latitude: 51.51, longitude: -0.13 });
    t += 9 * 60_000;
    await turnLocation(g, () => t);
    expect(g.getCurrentPosition).toHaveBeenCalledTimes(1);
    t += 2 * 60_000;
    await turnLocation(g, () => t);
    expect(g.getCurrentPosition).toHaveBeenCalledTimes(2);
    locationConsent.set(true);
    expect(await turnLocation(geo({ code: 2 }))).toBeUndefined();
    expect(await turnLocation(undefined)).toBeUndefined();
  });
});
