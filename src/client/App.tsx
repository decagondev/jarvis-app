import { useQuery } from "@tanstack/react-query";
import { api } from "./lib/api";

type Health = "connected" | "db-down" | "api-down";

async function fetchHealth(): Promise<Health> {
  try {
    const res = await api.api.health.$get();
    return res.ok ? "connected" : "db-down";
  } catch {
    return "api-down";
  }
}

const LABELS: Record<Health, string> = {
  connected: "API online · database connected",
  "db-down": "API online · database unreachable",
  "api-down": "API unreachable",
};

export function App() {
  const health = useQuery({ queryKey: ["health"], queryFn: fetchHealth });

  return (
    <main className="skeleton">
      <h1>Jarvis</h1>
      <p>Your voice-first AI assistant. Walking skeleton (S01).</p>
      <p role="status" aria-live="polite" data-state={health.data ?? "checking"}>
        {health.data ? LABELS[health.data] : "Checking the API…"}
      </p>
    </main>
  );
}
