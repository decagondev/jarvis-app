import { lazy, Suspense, useEffect, useState } from "react";
import { navigate } from "../../lib/router";
import { useAssistants, useSwitchAssistant } from "../assistants/useAssistants";
import { useSaveSettings } from "../settings/useSettings";
import type { Command, CommandAction } from "./commands";
import { isMacPlatform, shortcutFor } from "./keys";

// The palette and the shortcuts help load the first time they open, and stay mounted after.
const screens = () => import("./PaletteScreens");
const Palette = lazy(() => screens().then((m) => ({ default: m.Palette })));
const ShortcutsDialog = lazy(() => screens().then((m) => ({ default: m.ShortcutsDialog })));

/** Focuses the message box, opening the chat first if it isn't on screen. */
export function focusMessageBox() {
  const find = () => document.querySelector<HTMLTextAreaElement>("textarea[data-message-box]");
  if (find()) return find()?.focus();
  navigate("/");
  let tries = 0;
  const retry = () => {
    const box = find();
    if (box) box.focus();
    else if (++tries < 20) requestAnimationFrame(retry);
  };
  requestAnimationFrame(retry);
}

/** Asks the open conversation to edit, regenerate or switch versions (S46); ChatPanel listens. */
export function messageAction(action: Extract<CommandAction, { type: "message" }>["action"]) {
  window.dispatchEvent(new CustomEvent("jarvis:message-action", { detail: action }));
}

/** Asks the shell to show the conversations (the drawer on phones) so the search box can take focus. */
export const SEARCH_CONVERSATIONS_EVENT = "jarvis:search-conversations";

/** Focuses the conversation search box (S45), opening the conversations drawer first on small screens. */
export function focusConversationSearch() {
  window.dispatchEvent(new Event(SEARCH_CONVERSATIONS_EVENT));
  let tries = 0;
  const retry = () => {
    const box = document.querySelector<HTMLInputElement>("input[data-conversation-search]");
    box?.focus();
    if (!box || document.activeElement !== box) {
      if (++tries < 20) requestAnimationFrame(retry);
    } else box.select();
  };
  requestAnimationFrame(retry);
}

const NO_ASSISTANTS: { id: string; name: string }[] = [];

/**
 * The app's keyboard layer (S28): global shortcuts, the command palette and the shortcuts help, plus the
 * header button that opens the palette for pointer and touch users.
 */
export function Shortcuts() {
  const [palette, setPalette] = useState<{ query?: string } | null>(null);
  const [help, setHelp] = useState(false);
  const assistants = useAssistants();
  const switchAssistant = useSwitchAssistant();
  const save = useSaveSettings();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Inside an open dialog, only its own keys apply.
      if (e.target instanceof Element && e.target.closest("dialog[open]")) return;
      const id = shortcutFor(e);
      if (!id) return;
      e.preventDefault();
      if (id === "palette") setPalette({});
      else if (id === "switch-assistant") setPalette({ query: "switch to " });
      else if (id === "new-conversation") navigate("/");
      else if (id === "focus-message") focusMessageBox();
      else if (id === "help") setHelp(true);
      else messageAction(id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const [opened, setOpened] = useState({ palette: false, help: false });
  if (palette && !opened.palette) setOpened((o) => ({ ...o, palette: true }));
  if (help && !opened.help) setOpened((o) => ({ ...o, help: true }));
  const run = ({ action }: Command) => {
    if (action.type === "navigate") navigate(action.to);
    else if (action.type === "assistant") switchAssistant(action.id);
    else if (action.type === "theme") save.mutate({ theme: action.theme });
    else if (action.type === "focus-message") focusMessageBox();
    else if (action.type === "search-conversations") focusConversationSearch();
    else if (action.type === "message") messageAction(action.action);
    else setHelp(true);
  };
  const mac = isMacPlatform();

  return (
    <>
      <button
        type="button"
        // Phones have no keyboard shortcuts and little header room; every command is also on screen.
        className="btn-ghost whitespace-nowrap max-sm:hidden"
        aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}
        onClick={() => setPalette({})}
      >
        Commands <kbd className="kbd ml-1">{mac ? "⌘K" : "Ctrl K"}</kbd>
      </button>
      <Suspense fallback={null}>
        {opened.palette && (
          <Palette
            open={palette !== null}
            initialQuery={palette?.query}
            assistants={assistants.data?.assistants ?? NO_ASSISTANTS}
            activeId={assistants.data?.activeId}
            onRun={run}
            onClose={() => setPalette(null)}
          />
        )}
        {opened.help && <ShortcutsDialog open={help} onClose={() => setHelp(false)} />}
      </Suspense>
    </>
  );
}
