import { useId, useState } from "react";
import { askPosition, locationConsent } from "../../lib/location";

/**
 * Settings → Account → Location (S25): lets the weather tool use where this device is. Off by default and per
 * device; turning it on asks the browser's permission at once, so the prompt comes from a click, not mid-reply.
 */
export function LocationSetting({ geolocation }: { geolocation?: Geolocation }) {
  const [on, setOn] = useState(locationConsent.get);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const hintId = useId();
  const statusId = useId();

  const change = async (next: boolean) => {
    setMessage(null);
    if (!next) {
      locationConsent.set(false);
      setOn(false);
      return;
    }
    setBusy(true);
    try {
      await askPosition(geolocation ?? globalThis.navigator?.geolocation);
      locationConsent.set(true);
      setOn(true);
      setMessage("Location is on. Ask “what's the weather?” to try it.");
    } catch (err) {
      locationConsent.set(false);
      setOn(false);
      setMessage(`${err instanceof Error ? err.message : "The location isn't available."} Location stays off.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-2 text-base font-semibold">Location</legend>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={on}
          disabled={busy}
          aria-describedby={`${hintId} ${statusId}`}
          onChange={(e) => void change(e.target.checked)}
        />
        Use this device's location for the weather
      </label>
      <p id={hintId} className="m-0 text-sm text-muted">
        Only on this device. Your position is rounded to about a kilometre, sent with a message when Jarvis may need it
        and never saved. Without it, ask about a place by name.
      </p>
      <p id={statusId} role="status" className="m-0 text-sm">
        {message}
      </p>
    </fieldset>
  );
}
