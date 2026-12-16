import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ConnectionTestResult } from "../../../shared/ports/connection-tester";
import type {
  ConnectionView,
  CreateConnectionInput,
  UpdateConnectionInput,
} from "../../../shared/validators/connections";
import { api } from "../../lib/api";

export const CONNECTIONS_KEY = ["connections"] as const;

/** An API failure with a message fit to show, and the form field it belongs to (if any). */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function failure(res: Response, action: string): Promise<never> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; field?: string; message?: string };
  if (body.error === "invalid_input" && body.message) throw new ApiError(body.message, body.field);
  if (body.error === "vault_not_configured") throw new ApiError("Key storage is not set up on the server yet.");
  if (body.error === "key_unreadable") throw new ApiError("The stored key can no longer be read. Enter it again.");
  throw new ApiError(`${action} failed (${res.status}).`);
}

export const connectionsQuery = queryOptions({
  queryKey: CONNECTIONS_KEY,
  queryFn: async (): Promise<ConnectionView[]> => {
    const res = await api.api.connections.$get();
    if (!res.ok) return failure(res, "Loading connections");
    return res.json();
  },
});

export function useConnections() {
  return useQuery(connectionsQuery);
}

export function useConnectionMutations() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: CONNECTIONS_KEY });
  return {
    create: useMutation({
      mutationFn: async (input: CreateConnectionInput) => {
        const res = await api.api.connections.$post({ json: input });
        if (!res.ok) return failure(res, "Saving the connection");
        return res.json();
      },
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: async ({ id, ...input }: UpdateConnectionInput & { id: string }) => {
        const res = await api.api.connections[":id"].$patch({ param: { id }, json: input });
        if (!res.ok) return failure(res, "Saving the connection");
        return res.json();
      },
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: async (id: string) => {
        const res = await api.api.connections[":id"].$delete({ param: { id } });
        if (!res.ok) return failure(res, "Deleting the connection");
      },
      onSuccess: refresh,
    }),
    test: useMutation({
      mutationFn: async (id: string): Promise<ConnectionTestResult> => {
        const res = await api.api.connections[":id"].test.$post({ param: { id } });
        if (!res.ok) return failure(res, "Testing the connection");
        return res.json();
      },
    }),
  };
}
