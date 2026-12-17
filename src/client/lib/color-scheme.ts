import { useEffect, useState } from "react";

export type Scheme = "light" | "dark";

const darkQuery = () => (typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : undefined);

/** The theme on screen: a pinned `data-theme` on <html>, else the system's. */
export function currentScheme(): Scheme {
  const pinned = document.documentElement.getAttribute("data-theme");
  if (pinned === "light" || pinned === "dark") return pinned;
  return darkQuery()?.matches ? "dark" : "light";
}

/** The theme on screen, updated when the user switches theme or the system does. */
export function useColorScheme(): Scheme {
  const [scheme, setScheme] = useState(currentScheme);
  useEffect(() => {
    const update = () => setScheme(currentScheme());
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const query = darkQuery();
    query?.addEventListener?.("change", update);
    return () => {
      observer.disconnect();
      query?.removeEventListener?.("change", update);
    };
  }, []);
  return scheme;
}
