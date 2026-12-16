import { HealthStatus } from "./features/health/HealthStatus";

export function App() {
  return (
    <main className="skeleton">
      <h1>Jarvis</h1>
      <p>Your voice-first AI assistant. Walking skeleton (S01).</p>
      <HealthStatus />
    </main>
  );
}
