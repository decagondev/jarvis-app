import { DEFAULT_SPEAK_LIMIT } from "../../../shared/speech/speak-limit";
import { Link } from "../../lib/router";
import { AssistantSwitcher } from "../assistants/AssistantSwitcher";
import { useActiveAssistant, useEffectiveSettings } from "../assistants/useAssistants";
import { ChatPanel } from "../chat/ChatPanel";
import type { LoadFn, StreamFn } from "../chat/useChat";
import { HealthStatus } from "../health/HealthStatus";
import { voicePrefs } from "../voice/prefs";

/** The main assistant area: the orb and greeting until the first message, then the conversation. */
export function AssistantStage({
  userName,
  conversationId = null,
  stream,
  load,
}: {
  userName: string;
  conversationId?: string | null;
  stream?: StreamFn;
  load?: LoadFn;
}) {
  // The active assistant's model and voice on top of the user's settings (S22).
  const settings = useEffectiveSettings();
  const active = useActiveAssistant();
  const ready = Boolean(settings?.defaultConnectionId && settings?.defaultModelId);
  return (
    <ChatPanel
      conversationId={conversationId}
      stream={stream}
      load={load}
      voice={voicePrefs(settings, active?.speakLimit ?? DEFAULT_SPEAK_LIMIT)}
      header={<AssistantSwitcher conversationId={conversationId} />}
      empty={
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
          <div
            aria-hidden="true"
            className="size-32 rounded-full bg-accent-soft shadow-jv ring-4 ring-accent/40 motion-safe:animate-pulse"
          />
          <div className="flex flex-col gap-2">
            <h1 className="m-0 text-2xl font-semibold">Hello, {userName}.</h1>
            {active && active.name !== "Jarvis" && <p className="m-0 text-muted">You're talking to {active.name}.</p>}
            <p className="m-0 text-muted">
              {ready ? (
                <>Ask me anything. Using {settings?.defaultModelId}.</>
              ) : (
                <>
                  Connect a model provider and choose a default model in <Link to="/settings/providers">Settings</Link>{" "}
                  to start talking to Jarvis.
                </>
              )}
            </p>
          </div>
          <HealthStatus />
        </div>
      }
    />
  );
}
