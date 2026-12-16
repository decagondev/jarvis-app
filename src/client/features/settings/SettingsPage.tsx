import { type KeyboardEvent, useRef } from "react";
import { EmptyState } from "../../components/EmptyState";
import { navigate } from "../../lib/router";
import type { SessionUser } from "../auth/auth-service";
import { AccountSettings } from "./AccountSettings";

export const SETTINGS_TABS = [
  { id: "providers", label: "Providers" },
  { id: "voice", label: "Voice" },
  { id: "assistants", label: "Assistants" },
  { id: "account", label: "Account" },
] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number]["id"];

export const isSettingsTab = (v: string | undefined): v is SettingsTab => SETTINGS_TABS.some((t) => t.id === v);

const COMING: Record<Exclude<SettingsTab, "account">, { title: string; body: string }> = {
  providers: {
    title: "No providers connected",
    body: "Connect OpenAI, Anthropic, OpenRouter, Groq, xAI Grok, Ollama or your own API. Arrives in Wave 1 (S06–S08).",
  },
  voice: {
    title: "Voice settings",
    body: "Choose speech-to-text and text-to-speech engines and voices. Arrives in Wave 2 (S13–S16).",
  },
  assistants: {
    title: "No assistants yet",
    body: "Create named assistants with their own persona, model and voice. Arrives in S22.",
  },
};

/** Settings with a WAI-ARIA tablist: arrow keys, Home and End move between tabs; the URL follows the tab. */
export function SettingsPage({ tab, user, onSignOut }: { tab: SettingsTab; user: SessionUser; onSignOut: () => void }) {
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const select = (id: SettingsTab) => {
    navigate(`/settings/${id}`, { replace: true });
    tabRefs.current[id]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const i = SETTINGS_TABS.findIndex((t) => t.id === tab);
    const n = SETTINGS_TABS.length;
    const next = { ArrowRight: (i + 1) % n, ArrowLeft: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    select(SETTINGS_TABS[next].id);
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4 sm:p-6">
      <h1 className="m-0 text-2xl font-semibold">Settings</h1>
      <div
        role="tablist"
        aria-label="Settings sections"
        className="flex gap-1 overflow-x-auto border-b border-line"
        onKeyDown={onKeyDown}
      >
        {SETTINGS_TABS.map((t) => (
          <button
            key={t.id}
            ref={(el) => {
              tabRefs.current[t.id] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={t.id === tab}
            aria-controls={`panel-${t.id}`}
            tabIndex={t.id === tab ? 0 : -1}
            onClick={() => select(t.id)}
            className={`-mb-px border-b-2 px-3 py-2 whitespace-nowrap ${
              t.id === tab ? "border-accent font-semibold text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "account" ? (
          <AccountSettings user={user} onSignOut={onSignOut} />
        ) : (
          <EmptyState title={COMING[tab].title}>{COMING[tab].body}</EmptyState>
        )}
      </div>
    </div>
  );
}
