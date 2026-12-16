import { useQuery } from "@tanstack/react-query";
import type { ConnectionView } from "../../../shared/validators/connections";
import { checkReachable } from "../../lib/browser-llm";

export const reachKey = (c: Pick<ConnectionView, "id" | "baseUrl">) => ["reach", c.id, c.baseUrl] as const;

/** Whether this browser can reach a browser-direct connection (S12), checked on view and on Test. */
export function BrowserReach({ connection }: { connection: ConnectionView }) {
  const reach = useQuery({
    queryKey: reachKey(connection),
    queryFn: ({ signal }) => checkReachable(connection, signal),
    staleTime: 30_000,
    retry: false,
  });
  if (reach.isFetching) return <>Checking from this browser…</>;
  if (!reach.data) return null;
  return reach.data.ok ? (
    <span className="text-success">
      Reachable from this browser ({reach.data.models} {reach.data.models === 1 ? "model" : "models"},{" "}
      {reach.data.latencyMs} ms)
    </span>
  ) : (
    <span className="text-danger">{reach.data.message}</span>
  );
}
