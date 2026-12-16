import { useState } from "react";
import { THEMES, type Theme } from "../../../shared/validators/settings";
import { useToast } from "../../components/Toast";
import type { SessionUser } from "../auth/auth-service";
import { LocationSetting } from "./LocationSetting";
import { applyTheme } from "./theme";
import { useSaveSettings, useSettings } from "./useSettings";

const LABELS = { system: "Match my device", light: "Light", dark: "Dark" } as const;

export function AccountSettings({ user, onSignOut }: { user: SessionUser; onSignOut: () => void }) {
  const settings = useSettings();
  const save = useSaveSettings();
  const toast = useToast();
  // The choice being saved shows at once; the query cache catches up a tick later (optimistic update).
  const [pending, setPending] = useState<Theme | null>(null);
  const saved = settings.data?.theme ?? "system";
  const current = pending ?? saved;

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="profile-heading" className="flex flex-col gap-1">
        <h2 id="profile-heading" className="m-0 text-base font-semibold">
          Profile
        </h2>
        <p className="m-0">{user.name}</p>
        <p className="m-0 text-muted">{user.email}</p>
      </section>
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-2 text-base font-semibold">Theme</legend>
        {THEMES.map((theme) => (
          <label key={theme} className="flex items-center gap-2">
            <input
              type="radio"
              name="theme"
              value={theme}
              checked={current === theme}
              onChange={() => {
                const previous = saved;
                setPending(theme);
                applyTheme(theme);
                save.mutate(
                  { theme },
                  {
                    onError: () => {
                      applyTheme(previous);
                      toast.show("Your theme could not be saved. Try again.", "error");
                    },
                    onSettled: () => setPending(null),
                  },
                );
              }}
            />
            {LABELS[theme]}
          </label>
        ))}
      </fieldset>
      <LocationSetting />
      <div>
        <button type="button" className="btn-ghost" onClick={onSignOut}>
          Sign out
        </button>
      </div>
    </div>
  );
}
