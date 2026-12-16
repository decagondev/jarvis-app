import { AuthScreen } from "./features/auth/AuthScreen";
import { useAuthService } from "./features/auth/AuthServiceContext";
import { useRefreshSession, useSession } from "./features/auth/useSession";
import { AppShell } from "./features/shell/AppShell";
import { navigate } from "./lib/router";

export function App() {
  const session = useSession();
  const auth = useAuthService();
  const refreshSession = useRefreshSession();

  if (session.isPending) {
    return (
      <main className="grid min-h-dvh place-items-center bg-canvas text-muted">
        <p role="status">Loading Jarvis…</p>
      </main>
    );
  }
  if (!session.data) return <AuthScreen />;

  const signOut = async () => {
    await auth.signOut();
    navigate("/", { replace: true });
    await refreshSession();
  };
  return <AppShell user={session.data} onSignOut={signOut} />;
}
