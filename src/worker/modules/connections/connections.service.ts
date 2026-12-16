import { checkBrowserBaseUrl, checkServerBaseUrl } from "../../../shared/net/base-url";
import type { ConnectionTestResult } from "../../../shared/ports/connection-tester";
import type { SealedSecret, SecretVault } from "../../../shared/ports/vault";
import { PROVIDER_KINDS, type ProviderKind } from "../../../shared/providers/presets";
import { maskKey } from "../../../shared/utils/mask";
import type {
  ConnectionView,
  CreateConnectionInput,
  ExtraHeaders,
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
  /** Local development only: lets http:// and private hosts through the SSRF guard. */
  allowPrivateBaseUrls: boolean;
};

/** A request the service refuses for a reason the user can fix (mapped to 400). */
export class ConnectionInputError extends Error {
  constructor(
    readonly field: "apiKey" | "baseUrl" | "headers" | "transport",
    message: string,
  ) {
    super(message);
    this.name = "ConnectionInputError";
  }
}

/** Additional authenticated data for a sealed key: binds it to its owner and row. */
export const keyContext = (userId: string, id: string) => `provider_connections:${userId}:${id}`;
export const headersContext = (userId: string, id: string) => `${keyContext(userId, id)}:headers`;

/** `extra_headers` column: header names in the clear (for display), values sealed. */
export type StoredHeaders = { names: string[]; sealed: SealedSecret };

const isKind = (k: string): k is ProviderKind => (PROVIDER_KINDS as readonly string[]).includes(k);
const parseStoredHeaders = (raw: string | null): StoredHeaders | null =>
  raw ? (JSON.parse(raw) as StoredHeaders) : null;

/** The public shape of a row: a masked hint and header names only, never ciphertext, IV or plaintext. */
export function toView(row: ConnectionRow): ConnectionView {
  return {
    id: row.id,
    kind: row.kind as ProviderKind,
    label: row.label,
    baseUrl: row.baseUrl,
    transport: row.transport,
    keyHint: row.keyHint,
    headerNames: parseStoredHeaders(row.extraHeaders)?.names ?? [],
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  };
}

export function connectionsService(deps: ConnectionsDeps) {
  const guardBaseUrl = (raw: string) => {
    const check = checkServerBaseUrl(raw, { allowPrivate: deps.allowPrivateBaseUrls });
    if (!check.ok) throw new ConnectionInputError("baseUrl", check.reason);
    return check.url;
  };
  const guardBrowserBaseUrl = (raw: string) => {
    const check = checkBrowserBaseUrl(raw);
    if (!check.ok) throw new ConnectionInputError("baseUrl", check.reason);
    return check.url;
  };

  const sealKey = async (userId: string, id: string, apiKey: string) => {
    const sealed = await deps.vault().seal(apiKey, keyContext(userId, id));
    return {
      keyCiphertext: sealed.ciphertext,
      keyIv: sealed.iv,
      keyVersion: sealed.keyVersion,
      keyHint: maskKey(apiKey),
    };
  };

  const sealHeaders = async (userId: string, id: string, headers: ExtraHeaders) => {
    const names = Object.keys(headers);
    if (names.length === 0) return { extraHeaders: null };
    const sealed = await deps.vault().seal(JSON.stringify(headers), headersContext(userId, id));
    return { extraHeaders: JSON.stringify({ names, sealed } satisfies StoredHeaders) };
  };

  /** Opens the secrets in memory for this request. The result must never be logged or returned. */
  const resolve = async (row: ConnectionRow): Promise<ResolvedConnection> => {
    if (!isKind(row.kind)) throw new Error(`Unknown provider kind: ${row.kind}`);
    // A browser-direct URL is often localhost: the Worker must never call it (S12).
    if (row.transport === "browser") {
      throw new ConnectionInputError("transport", "This connection runs in your browser; the server never calls it.");
    }
    const preset = deps.providers.get(row.kind);
    // Checked again before every outbound call, not only when saved (defence in depth).
    const baseUrl = guardBaseUrl(row.baseUrl ?? preset.defaultBaseUrl);
    const vault = row.keyCiphertext || row.extraHeaders ? deps.vault() : null;
    const apiKey =
      vault && row.keyCiphertext && row.keyIv && row.keyVersion
        ? await vault.open(
            { ciphertext: row.keyCiphertext, iv: row.keyIv, keyVersion: row.keyVersion },
            keyContext(row.userId, row.id),
          )
        : null;
    const stored = parseStoredHeaders(row.extraHeaders);
    const extraHeaders =
      vault && stored
        ? (JSON.parse(await vault.open(stored.sealed, headersContext(row.userId, row.id))) as Record<string, string>)
        : {};
    return { kind: row.kind, baseUrl, apiKey, extraHeaders };
  };

  return {
    resolve,

    async list(userId: string) {
      return (await deps.repo.list(userId)).map(toView);
    },

    async create(userId: string, input: CreateConnectionInput) {
      const id = newId();
      const now = new Date();
      const transport = input.transport ?? "server";
      const baseUrl = input.baseUrl
        ? transport === "browser"
          ? guardBrowserBaseUrl(input.baseUrl)
          : guardBaseUrl(input.baseUrl)
        : null;
      await deps.repo.insert({
        id,
        userId,
        kind: input.kind,
        label: input.label,
        baseUrl,
        transport,
        ...(input.apiKey ? await sealKey(userId, id, input.apiKey) : {}),
        ...(input.headers ? await sealHeaders(userId, id, input.headers) : {}),
        createdAt: now,
        updatedAt: now,
      });
      const row = await deps.repo.get(userId, id);
      if (!row) throw new Error("Connection vanished after insert");
      return toView(row);
    },

    async update(userId: string, id: string, input: UpdateConnectionInput) {
      const existing = await deps.repo.get(userId, id);
      if (!existing || !isKind(existing.kind)) return null;
      const preset = deps.providers.get(existing.kind);
      if (input.baseUrl !== undefined && preset.baseUrl === "fixed") {
        throw new ConnectionInputError("baseUrl", `${preset.label}'s address cannot be changed`);
      }
      if (input.headers !== undefined && !preset.allowHeaders) {
        throw new ConnectionInputError("headers", `${preset.label} does not take extra headers`);
      }
      const browser = existing.transport === "browser";
      if (browser && (input.apiKey !== undefined || (input.headers && Object.keys(input.headers).length > 0))) {
        throw new ConnectionInputError(
          input.apiKey !== undefined ? "apiKey" : "headers",
          "Browser connections keep no secrets on the server",
        );
      }
      if (input.clearKey && preset.keyRequired) {
        throw new ConnectionInputError("apiKey", `${preset.label} needs an API key`);
      }
      const patch = {
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.baseUrl !== undefined
          ? { baseUrl: browser ? guardBrowserBaseUrl(input.baseUrl) : guardBaseUrl(input.baseUrl) }
          : {}),
        ...(input.apiKey !== undefined ? await sealKey(userId, id, input.apiKey) : {}),
        ...(input.clearKey ? { keyCiphertext: null, keyIv: null, keyVersion: null, keyHint: null } : {}),
        ...(input.headers !== undefined ? await sealHeaders(userId, id, input.headers) : {}),
        updatedAt: new Date(),
      };
      const row = await deps.repo.update(userId, id, patch);
      return row ? toView(row) : null;
    },

    remove: (userId: string, id: string) => deps.repo.remove(userId, id),

    async test(userId: string, id: string, signal: AbortSignal): Promise<ConnectionTestResult | null> {
      const row = await deps.repo.get(userId, id);
      if (!row) return null;
      const conn = await resolve(row);
      return deps.providers.get(conn.kind).createTester(conn, deps.adapterDeps).test(signal);
    },
  };
}
