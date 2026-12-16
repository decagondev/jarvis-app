import { Link } from "../../lib/router";
import { ChatPanel } from "../chat/ChatPanel";
import type { LoadFn, StreamFn } from "../chat/useChat";
import { HealthStatus } from "../health/HealthStatus";
import { useSettings } from "../settings/useSettings";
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
  const settings = useSettings();
  const ready = Boolean(settings.data?.defaultConnectionId && settings.data?.defaultModelId);
  return (
    <ChatPanel
      conversationId={conversationId}
      stream={stream}
      load={load}
      voice={voicePrefs(settings.data)}
      empty={
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
          <div
            aria-hidden="true"
            className="size-32 rounded-full bg-accent-soft shadow-jv ring-4 ring-accent/40 motion-safe:animate-pulse"
          />
          <div className="flex flex-col gap-2">
            <h1 className="m-0 text-2xl font-semibold">Hello, {userName}.</h1>
            <p className="m-0 text-muted">
              {ready ? (
                <>Ask me anything. Using {settings.data?.defaultModelId}.</>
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
