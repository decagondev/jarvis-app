import { Link } from "../../lib/router";
import { HealthStatus } from "../health/HealthStatus";

/** The main assistant area: the voice orb and the conversation. Chat (S09) and voice (S13+) plug in here. */
export function AssistantStage({ userName }: { userName: string }) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
      <div
        aria-hidden="true"
        className="size-32 rounded-full bg-accent-soft shadow-jv ring-4 ring-accent/40 motion-safe:animate-pulse"
      />
      <div className="flex flex-col gap-2">
        <h1 className="m-0 text-2xl font-semibold">Hello, {userName}.</h1>
        <p className="m-0 text-muted">
          Connect a model provider in <Link to="/settings/providers">Settings</Link> to start talking to Jarvis.
        </p>
      </div>
      <HealthStatus />
    </div>
  );
}
