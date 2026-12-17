import { useEffect, useRef, useState } from "react";
import { ErrorBoundary } from "../../components/ErrorBoundary";
import { Link, matchPath, navigate, usePathname } from "../../lib/router";
import type { SessionUser } from "../auth/auth-service";
import { isSettingsTab, SettingsPage } from "../settings/SettingsPage";
import { useApplySavedTheme } from "../settings/theme";
import { SEARCH_CONVERSATIONS_EVENT, Shortcuts } from "../shortcuts/Shortcuts";
import { AssistantStage } from "../stage/AssistantStage";
import { TimersProvider } from "../tools/timers";
import { Sidebar } from "./Sidebar";

/** The signed-in layout: skip link, top bar, conversations sidebar (a drawer on small screens), main area. */
export function AppShell({ user, onSignOut }: { user: SessionUser; onSignOut: () => void }) {
  useApplySavedTheme();
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const closeDrawer = () => {
    setDrawerOpen(false);
    toggleRef.current?.focus();
  };

  // While the drawer is open, focus sits on its close button and Escape closes it.
  useEffect(() => {
    if (!drawerOpen) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawerOpen(false);
        toggleRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen]);
  const settings = matchPath("/settings/:tab", pathname);
  const onSettings = pathname === "/settings" || settings !== null;
  const conversationId = matchPath("/c/:id", pathname)?.id ?? null;

  useEffect(() => {
    if (pathname === "/settings" || (settings && !isSettingsTab(settings.tab)))
      navigate("/settings/providers", { replace: true });
  }, [pathname, settings]);

  // "Search conversations" from the palette (S45): on phones the list is in the drawer, so open it.
  useEffect(() => {
    const onSearch = () => {
      if (!window.matchMedia?.("(min-width: 768px)").matches) setDrawerOpen(true);
    };
    window.addEventListener(SEARCH_CONVERSATIONS_EVENT, onSearch);
    return () => window.removeEventListener(SEARCH_CONVERSATIONS_EVENT, onSearch);
  }, []);

  // Close the mobile drawer whenever the route changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname is the trigger, not a value used inside
  useEffect(() => setDrawerOpen(false), [pathname]);

  // A fixed-height shell: the conversation scrolls inside main and the composer stays in view.
  return (
    <div className="flex h-dvh flex-col bg-canvas text-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-surface focus:p-2"
      >
        Skip to main content
      </a>
      <header className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2 sm:gap-3 sm:px-4">
        <button
          ref={toggleRef}
          type="button"
          className="btn-ghost whitespace-nowrap md:hidden"
          aria-expanded={drawerOpen}
          aria-controls="conversations"
          onClick={() => setDrawerOpen((o) => !o)}
        >
          Conversations
        </button>
        <Link to="/" className="flex items-center gap-2 font-semibold text-ink no-underline">
          <img src="/favicon.svg" alt="" className="size-7" />
          {/* On phones only the mark shows; the name stays for screen readers. */}
          <span className="sr-only sm:not-sr-only">Jarvis</span>
        </Link>
        <nav aria-label="Main" className="ml-auto flex items-center gap-1 sm:gap-2">
          <Shortcuts />
          <Link
            to="/settings/providers"
            aria-current={onSettings ? "page" : undefined}
            className="btn-ghost whitespace-nowrap no-underline aria-[current=page]:bg-surface-2"
          >
            Settings
          </Link>
          <span className="hidden text-sm text-muted sm:inline">{user.name}</span>
          <button type="button" className="btn-ghost whitespace-nowrap" onClick={onSignOut}>
            Sign out
          </button>
        </nav>
      </header>
      <div className="relative flex min-h-0 flex-1">
        <nav
          id="conversations"
          aria-label="Conversations"
          className={`${drawerOpen ? "fixed inset-y-0 left-0 z-40 w-72 shadow-jv" : "hidden"} overflow-y-auto border-r border-line bg-surface md:static md:block md:w-72`}
        >
          {drawerOpen && (
            <div className="flex justify-end px-4 pt-3 md:hidden">
              <button ref={closeRef} type="button" className="btn-ghost" onClick={closeDrawer}>
                Close conversations
              </button>
            </div>
          )}
          <Sidebar currentId={conversationId} />
        </nav>
        {drawerOpen && (
          // Mouse and touch convenience only: keyboard and screen reader users have the close button and Escape.
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            className="fixed inset-0 z-30 bg-overlay md:hidden"
            onClick={closeDrawer}
          />
        )}
        <main id="main" tabIndex={-1} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto outline-none">
          {/* Keyed by area, not path: "/" → "/c/:id" after the first reply must not remount the stream. */}
          {/* Above the error boundary, so a running timer survives moving between settings and chat (S23). */}
          <TimersProvider>
            <ErrorBoundary key={onSettings ? "settings" : "chat"}>
              {settings && isSettingsTab(settings.tab) ? (
                <SettingsPage tab={settings.tab} user={user} onSignOut={onSignOut} />
              ) : (
                <AssistantStage userName={user.name} conversationId={conversationId} />
              )}
            </ErrorBoundary>
          </TimersProvider>
        </main>
      </div>
    </div>
  );
}
