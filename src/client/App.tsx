import { AuthScreen } from "./features/auth/AuthScreen";
import { useAuthService } from "./features/auth/AuthServiceContext";
import { useRefreshSession, useSession } from "./features/auth/useSession";
import { HealthStatus } from "./features/health/HealthStatus";

export function App() {
  const session = useSession();
  const auth = useAuthService();
  const refreshSession = useRefreshSession();

  if (session.isPending) {
    return (
      <main className="skeleton">
        <p role="status">Loading Jarvis…</p>
      </main>
    );
  }
  if (!session.data) return <AuthScreen />;

  return (
    <main className="skeleton">
      <header className="topbar">
        <h1>Jarvis</h1>
        <span>
          Signed in as <strong>{session.data.name}</strong>
        </span>
        <button
          type="button"
          onClick={async () => {
            await auth.signOut();
            await refreshSession();
          }}
        >
          Sign out
        </button>
      </header>
      <p>Your voice-first AI assistant.</p>
      <HealthStatus />
    </main>
  );
}
