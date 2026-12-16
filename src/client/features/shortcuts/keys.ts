// Keyboard shortcuts (S28). One table drives both the handlers and the help dialog, so the documented keys
// are the keys that work.

export type ShortcutId = "palette" | "new-conversation" | "switch-assistant" | "focus-message" | "help";

type KeyLike = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "repeat"> & {
  target: EventTarget | null;
};

/** Typing in a field: single-key shortcuts stay out of the way there. */
export const isTypingTarget = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])") !== null;

export const isMacPlatform = (platform = typeof navigator === "undefined" ? "" : navigator.platform) =>
  /mac|iphone|ipad/i.test(platform);

/** Which shortcut a key press means, if any. Uses `code` for letters, so Option on a Mac still works. */
export function shortcutFor(e: KeyLike): ShortcutId | null {
  if (e.repeat) return null;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.altKey && !e.shiftKey && e.code === "KeyK") return "palette";
  if (e.altKey && !mod && !e.shiftKey && e.code === "KeyN") return "new-conversation";
  if (e.altKey && !mod && !e.shiftKey && e.code === "KeyA") return "switch-assistant";
  if (mod || e.altKey || isTypingTarget(e.target)) return null;
  if (e.key === "/") return "focus-message";
  if (e.key === "?") return "help";
  return null;
}

/** The help dialog's rows, with the keys shown for this platform. */
export function shortcutList(mac = isMacPlatform()) {
  const ctrl = mac ? "⌘" : "Ctrl";
  const alt = mac ? "Option" : "Alt";
  return [
    { keys: [ctrl, "K"], label: "Open the command palette" },
    { keys: ["Space"], label: "Hold to talk (when not typing)" },
    { keys: ["Escape"], label: "Stop listening, the reply, or the speech" },
    { keys: [alt, "N"], label: "New conversation" },
    { keys: [alt, "A"], label: "Switch assistant" },
    { keys: ["/"], label: "Go to the message box" },
    { keys: ["Enter"], label: "Send the message (Shift + Enter for a new line)" },
    { keys: ["?"], label: "Show these shortcuts" },
  ];
}
