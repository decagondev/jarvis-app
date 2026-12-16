import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ToastProvider } from "./components/Toast";
import { AuthServiceProvider } from "./features/auth/AuthServiceContext";
import { createBetterAuthService } from "./features/auth/auth-service";
import "./index.css";
import { registerServiceWorker } from "./pwa/register";
import { createVoiceEngines } from "./voice/engines";
import { VoiceEnginesProvider } from "./voice/VoiceEnginesContext";

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthServiceProvider service={createBetterAuthService()}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <VoiceEnginesProvider engines={createVoiceEngines()}>
            <ErrorBoundary>
              <App />
            </ErrorBoundary>
          </VoiceEnginesProvider>
        </ToastProvider>
      </QueryClientProvider>
    </AuthServiceProvider>
  </StrictMode>,
);

registerServiceWorker();
