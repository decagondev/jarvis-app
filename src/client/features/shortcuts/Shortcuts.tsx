import { useEffect, useState } from "react";
import { navigate } from "../../lib/router";
import { useAssistants, useSwitchAssistant } from "../assistants/useAssistants";
import { useSaveSettings } from "../settings/useSettings";
import { CommandPalette } from "./CommandPalette";
import { buildCommands, type Command } from "./commands";
import { isMacPlatform, shortcutFor } from "./keys";
import { ShortcutsDialog } from "./ShortcutsDialog";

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
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const commands = buildCommands({
    assistants: assistants.data?.assistants ?? [],
    activeId: assistants.data?.activeId,
  });
  const run = ({ action }: Command) => {
    if (action.type === "navigate") navigate(action.to);
    else if (action.type === "assistant") switchAssistant(action.id);
    else if (action.type === "theme") save.mutate({ theme: action.theme });
    else if (action.type === "focus-message") focusMessageBox();
    else if (action.type === "search-conversations") focusConversationSearch();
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
      <CommandPalette
        open={palette !== null}
        initialQuery={palette?.query}
        commands={commands}
        onRun={run}
        onClose={() => setPalette(null)}
      />
      <ShortcutsDialog open={help} onClose={() => setHelp(false)} />
    </>
  );
}
