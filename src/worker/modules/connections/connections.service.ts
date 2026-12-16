import type { ConnectionTestResult } from "../../../shared/ports/connection-tester";
import type { SecretVault } from "../../../shared/ports/vault";
import { PROVIDER_KINDS, type ProviderKind } from "../../../shared/providers/presets";
import { maskKey } from "../../../shared/utils/mask";
import type {
  ConnectionView,
  CreateConnectionInput,
  UpdateConnectionInput,
} from "../../../shared/validators/connections";
import { newId } from "../../lib/id";
import type { AdapterDeps, ProviderRegistry, ResolvedConnection } from "../../providers/registry";
import type { ConnectionRow, connectionsRepo } from "./connections.repo";

export type ConnectionsDeps = {
  repo: ReturnType<typeof connectionsRepo>;
  /** Lazily built, so listing works even if the vault is misconfigured. */
  vault: () => SecretVault;
  providers: ProviderRegistry;
  adapterDeps: AdapterDeps;
};

/** Additional authenticated data for a sealed key: binds it to its owner and row. */
export const keyContext = (userId: string, id: string) => `provider_connections:${userId}:${id}`;

const isKind = (k: string): k is ProviderKind => (PROVIDER_KINDS as readonly string[]).includes(k);

/** The public shape of a row: a masked hint only, never ciphertext, IV or plaintext. */
export function toView(row: ConnectionRow): ConnectionView {
  return {
    id: row.id,
    kind: row.kind as ProviderKind,
    label: row.label,
    keyHint: row.keyHint,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  };
}

async function sealKey(deps: ConnectionsDeps, userId: string, id: string, apiKey: string) {
  const sealed = await deps.vault().seal(apiKey, keyContext(userId, id));
  return {
    keyCiphertext: sealed.ciphertext,
    keyIv: sealed.iv,
    keyVersion: sealed.keyVersion,
    keyHint: maskKey(apiKey),
  };
}

/** Opens the key in memory for the length of the request. The result must never be logged or returned. */
export async function resolveConnection(deps: ConnectionsDeps, row: ConnectionRow): Promise<ResolvedConnection> {
  if (!isKind(row.kind)) throw new Error(`Unknown provider kind: ${row.kind}`);
  const preset = deps.providers.get(row.kind);
  const apiKey =
    row.keyCiphertext && row.keyIv && row.keyVersion
      ? await deps
          .vault()
          .open(
            { ciphertext: row.keyCiphertext, iv: row.keyIv, keyVersion: row.keyVersion },
            keyContext(row.userId, row.id),
          )
      : null;
  return {
    kind: row.kind,
    baseUrl: row.baseUrl ?? preset.defaultBaseUrl,
    apiKey,
    extraHeaders: row.extraHeaders ? (JSON.parse(row.extraHeaders) as Record<string, string>) : {},
  };
}

export function connectionsService(deps: ConnectionsDeps) {
  return {
    async list(userId: string) {
      return (await deps.repo.list(userId)).map(toView);
    },

    async create(userId: string, input: CreateConnectionInput) {
      const id = newId();
      const now = new Date();
      const key = await sealKey(deps, userId, id, input.apiKey);
      await deps.repo.insert({
        id,
        userId,
        kind: input.kind,
        label: input.label,
        ...key,
        createdAt: now,
        updatedAt: now,
      });
      const row = await deps.repo.get(userId, id);
      if (!row) throw new Error("Connection vanished after insert");
      return toView(row);
    },

    async update(userId: string, id: string, input: UpdateConnectionInput) {
      const existing = await deps.repo.get(userId, id);
      if (!existing) return null;
      const patch = {
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.apiKey !== undefined ? await sealKey(deps, userId, id, input.apiKey) : {}),
        updatedAt: new Date(),
      };
      const row = await deps.repo.update(userId, id, patch);
      return row ? toView(row) : null;
    },

    remove: (userId: string, id: string) => deps.repo.remove(userId, id),

    async test(userId: string, id: string, signal: AbortSignal): Promise<ConnectionTestResult | null> {
      const row = await deps.repo.get(userId, id);
      if (!row) return null;
      const conn = await resolveConnection(deps, row);
      return deps.providers.get(conn.kind).createTester(conn, deps.adapterDeps).test(signal);
    },
  };
}
