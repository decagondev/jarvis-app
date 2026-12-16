import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthService } from "./AuthServiceContext";

export const SESSION_KEY = ["session"] as const;

export function useSession() {
  const auth = useAuthService();
  return useQuery({ queryKey: SESSION_KEY, queryFn: () => auth.getSession(), staleTime: 60_000 });
}

/** Call after sign-in, sign-up or sign-out so every screen sees the new session. */
export function useRefreshSession() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: SESSION_KEY });
}
