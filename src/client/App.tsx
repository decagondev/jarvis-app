import { lazy, Suspense } from "react";
import { AuthScreen } from "./features/auth/AuthScreen";
import { useAuthService } from "./features/auth/AuthServiceContext";
import { useRefreshSession, useSession } from "./features/auth/useSession";
import { navigate } from "./lib/router";

// The signed-in app loads after sign-in (S28), so the sign-in page downloads only what it needs.
const AppShell = lazy(() => import("./features/shell/AppShell").then((m) => ({ default: m.AppShell })));

function Loading() {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas text-muted">
      <p role="status">Loading Jarvis…</p>
    </main>
  );
}

export function App() {
  const session = useSession();
  const auth = useAuthService();
  const refreshSession = useRefreshSession();

  if (session.isPending) return <Loading />;
  if (!session.data) return <AuthScreen />;

  const signOut = async () => {
    await auth.signOut();
    navigate("/", { replace: true });
    await refreshSession();
  };
  return (
    <Suspense fallback={<Loading />}>
      <AppShell user={session.data} onSignOut={signOut} />
    </Suspense>
  );
}
