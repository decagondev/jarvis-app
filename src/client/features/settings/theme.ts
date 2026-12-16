import { useEffect } from "react";
import type { Settings } from "../../../shared/validators/settings";
import { useSettings } from "./useSettings";

const STORAGE_KEY = "jarvis-theme";

/** Applies a theme to <html>: "system" follows the OS; light/dark pin it. Remembered for the next first paint. */
export function applyTheme(theme: Settings["theme"]) {
  const root = document.documentElement;
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Storage can be unavailable (private mode); the server copy still applies on load.
  }
}

/** Keeps <html data-theme> in step with the signed-in user's saved setting. */
export function useApplySavedTheme() {
  const settings = useSettings();
  const theme = settings.data?.theme;
  useEffect(() => {
    if (theme) applyTheme(theme);
  }, [theme]);
}
