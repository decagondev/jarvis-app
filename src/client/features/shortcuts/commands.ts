import type { Theme } from "../../../shared/validators/settings";

// The command palette's commands (S28): every action reachable without a mouse or a voice.

export type CommandAction =
  | { type: "navigate"; to: string }
  | { type: "assistant"; id: string }
  | { type: "theme"; theme: Theme }
  | { type: "focus-message" }
  | { type: "search-conversations" }
  | { type: "message"; action: "edit" | "regenerate" | "regenerate-with" | "previous-version" | "next-version" }
  | { type: "help" };

export type Command = { id: string; label: string; group: string; keywords?: string; action: CommandAction };

const SETTINGS = [
  ["providers", "Providers", "models keys connections"],
  ["voice", "Voice", "speech microphone wake word hands-free"],
  ["assistants", "Assistants", "personas profiles"],
  ["memory", "Memory", "remember facts"],
  ["usage", "Usage", "cost tokens latency"],
  ["account", "Account", "theme location sign out"],
] as const;

export function buildCommands(opts: { assistants: { id: string; name: string }[]; activeId?: string }): Command[] {
  return [
    {
      id: "new",
      label: "New conversation",
      group: "Conversation",
      keywords: "start chat",
      action: { type: "navigate", to: "/" },
    },
    {
      id: "message",
      label: "Go to the message box",
      group: "Conversation",
      keywords: "type write",
      action: { type: "focus-message" },
    },
    {
      id: "search",
      label: "Search conversations",
      group: "Conversation",
      keywords: "find history library",
      action: { type: "search-conversations" },
    },
    ...(
      [
        ["edit", "Edit my last message", "change fix resend"],
        ["regenerate", "Regenerate the last reply", "retry again redo"],
        ["regenerate-with", "Regenerate with another model or assistant", "compare try different"],
        ["previous-version", "Previous version of the last reply", "compare switch back"],
        ["next-version", "Next version of the last reply", "compare switch"],
      ] as const
    ).map(([action, label, keywords]) => ({
      id: `message:${action}`,
      label,
      group: "Conversation",
      keywords,
      action: { type: "message", action } as const,
    })),
    ...opts.assistants
      .filter((a) => a.id !== opts.activeId)
      .map((a) => ({
        id: `assistant:${a.id}`,
        label: `Switch to ${a.name}`,
        group: "Assistants",
        keywords: "assistant persona",
        action: { type: "assistant", id: a.id } as const,
      })),
    ...SETTINGS.map(([tab, label, keywords]) => ({
      id: `settings:${tab}`,
      label: `Settings: ${label}`,
      group: "Settings",
      keywords,
      action: { type: "navigate", to: `/settings/${tab}` } as const,
    })),
    ...(
      [
        ["light", "Light"],
        ["dark", "Dark"],
        ["system", "Match my device"],
      ] as const
    ).map(([theme, label]) => ({
      id: `theme:${theme}`,
      label: `Theme: ${label}`,
      group: "Appearance",
      keywords: "colour color mode",
      action: { type: "theme", theme } as const,
    })),
    { id: "help", label: "Keyboard shortcuts", group: "Help", keywords: "keys hotkeys", action: { type: "help" } },
  ];
}

/** Commands whose label or keywords contain every word typed, in their original order. */
export function filterCommands(commands: Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return commands;
  return commands.filter((c) => {
    const text = `${c.label} ${c.group} ${c.keywords ?? ""}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
