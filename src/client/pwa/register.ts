/**
 * Registers the shell-caching service worker (S28) in production builds only: in development it would serve
 * stale modules, and tests have no service worker. A failure is logged and otherwise ignored; the app works
 * without it.
 */
export function registerServiceWorker(
  nav: Pick<Navigator, "serviceWorker"> | undefined = typeof navigator === "undefined" ? undefined : navigator,
  enabled = (import.meta as ImportMeta & { env?: { PROD?: boolean } }).env?.PROD === true,
) {
  if (!enabled || !nav?.serviceWorker) return false;
  const register = () =>
    nav.serviceWorker.register("/sw.js", { scope: "/" }).catch((error: unknown) => {
      console.warn("Service worker registration failed", error);
    });
  if (document.readyState === "complete") void register();
  else window.addEventListener("load", () => void register(), { once: true });
  return true;
}
