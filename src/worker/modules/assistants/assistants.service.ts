// Assistant profiles (S22): the default persona, checks that an assistant only points at the owner's own
// connections, the assistant a request runs with, and moving assistants in and out of files.
import { eq } from "drizzle-orm";
import { applyAssistant, DEFAULT_ASSISTANT } from "../../../shared/assistant/overlay";
import { PROVIDER_PRESETS, type ProviderKind } from "../../../shared/providers/presets";
import { STT_ENGINES } from "../../../shared/speech/stt-engines";
import { TTS_ENGINES } from "../../../shared/speech/tts-engines";
import type { AssistantFile, AssistantInput, AssistantUpdate } from "../../../shared/validators/assistants";
import { DEFAULT_SETTINGS, type Settings } from "../../../shared/validators/settings";
import { providerConnections, userSettings } from "../../db/schema";
import type { Db } from "../../types";
import { settingsColumns } from "../settings/settings.routes";
import { type AssistantRow, assistantsRepo } from "./assistants.repo";

type Connection = { id: string; kind: string; label: string; transport: string };

const ownConnections = (db: Db, userId: string): Promise<Connection[]> =>
  db
    .select({
      id: providerConnections.id,
      kind: providerConnections.kind,
      label: providerConnections.label,
      transport: providerConnections.transport,
    })
    .from(providerConnections)
    .where(eq(providerConnections.userId, userId))
    .all();

export type ReferenceError = { field: string; message: string };

/**
 * An assistant may only use the caller's own connections (IDOR, RISK-14): a chat connection for its model, and a
 * server connection of the engine's provider for speech. `current` fills in fields an update leaves out.
 */
export async function checkReferences(
  db: Db,
  userId: string,
  input: AssistantInput | AssistantUpdate,
  current?: AssistantRow,
): Promise<ReferenceError | null> {
  const mine = await ownConnections(db, userId);
  const find = (id: string) => mine.find((c) => c.id === id);
  if (input.connectionId) {
    const conn = find(input.connectionId);
    const chat = conn && PROVIDER_PRESETS[conn.kind as ProviderKind]?.capabilities.includes("chat");
    if (!chat) return { field: "connectionId", message: "Choose one of your chat connections" };
  }
  // Fallbacks run through the Worker, so each must be one of the caller's own server chat connections (S27).
  for (const f of input.fallbacks ?? []) {
    const conn = find(f.connectionId);
    const chat = conn && PROVIDER_PRESETS[conn.kind as ProviderKind]?.capabilities.includes("chat");
    if (!chat || conn.transport !== "server") {
      return { field: "fallbacks", message: "Fallbacks must be your own chat connections that run on the server" };
    }
  }
  const speech = [
    ["sttConnectionId", input.sttConnectionId, input.sttEngine ?? current?.sttEngine, STT_ENGINES],
    ["ttsConnectionId", input.ttsConnectionId, input.ttsEngine ?? current?.ttsEngine, TTS_ENGINES],
  ] as const;
  for (const [field, connectionId, engineId, engines] of speech) {
    if (!connectionId) continue;
    const info = engineId ? (engines as Record<string, { provider?: string; label: string }>)[engineId] : undefined;
    const conn = find(connectionId);
    if (!info?.provider || !conn || conn.transport !== "server" || conn.kind !== info.provider) {
      return {
        field,
        message: info?.provider ? `Choose one of your ${info.label} connections` : "That engine needs no connection",
      };
    }
  }
  return null;
}

/** The owner's assistants, creating the default "Jarvis" the first time. */
export async function listAssistants(db: Db, userId: string): Promise<AssistantRow[]> {
  const repo = assistantsRepo(db);
  const rows = await repo.list(userId);
  if (rows.length > 0) return rows;
  return [await repo.create(userId, { ...DEFAULT_ASSISTANT })];
}

export async function readSettings(db: Db, userId: string): Promise<Settings> {
  const row = await db.select(settingsColumns).from(userSettings).where(eq(userSettings.userId, userId)).get();
  return row ?? DEFAULT_SETTINGS;
}

/** The assistant chosen in settings, else the first. */
export async function activeAssistant(db: Db, userId: string, settings: Settings): Promise<AssistantRow> {
  const rows = await listAssistants(db, userId);
  return rows.find((r) => r.id === settings.assistantId) ?? rows[0];
}

/** The user's settings with an assistant's overrides on top: `assistantId` if owned, else the active one. */
export async function settingsFor(db: Db, userId: string, assistantId?: string | null) {
  const raw = await readSettings(db, userId);
  const chosen = assistantId ? await assistantsRepo(db).get(userId, assistantId) : undefined;
  const assistant = chosen ?? (await activeAssistant(db, userId, raw));
  return { raw, assistant, settings: applyAssistant(raw, assistant) };
}

/** An assistant as a portable file: connections by provider and name, never ids or keys. */
export async function toFile(db: Db, userId: string, a: AssistantRow): Promise<AssistantFile> {
  const mine = await ownConnections(db, userId);
  const ref = (id: string | null) => {
    const c = id ? mine.find((m) => m.id === id) : undefined;
    return c ? { provider: c.kind, label: c.label } : null;
  };
  return {
    format: "jarvis-assistant",
    version: 1,
    name: a.name,
    systemPrompt: a.systemPrompt,
    temperature: a.temperature,
    model: a.connectionId && a.modelId ? { connection: ref(a.connectionId), modelId: a.modelId } : null,
    speechToText: a.sttEngine ? { engine: a.sttEngine, connection: ref(a.sttConnectionId) } : null,
    voice:
      a.ttsEngine || a.ttsVoice ? { engine: a.ttsEngine, connection: ref(a.ttsConnectionId), voice: a.ttsVoice } : null,
    wakeWord: a.wakeWord,
    tools: a.tools,
    memoryScope: a.memoryScope,
    voiceStyle: a.voiceStyle,
    speakLimit: a.speakLimit,
    speechRate: a.speechRate,
  };
}

/**
 * A file back into an assistant for this owner. Connections are matched by provider and name among the owner's
 * own; anything that doesn't match is left to the owner's settings, and listed so the page can say so.
 */
export async function fromFile(
  db: Db,
  userId: string,
  file: AssistantFile,
): Promise<{ input: AssistantInput; unmatched: string[] }> {
  const mine = await ownConnections(db, userId);
  const unmatched: string[] = [];
  const match = (ref: { provider: string; label: string } | null, what: string, server: boolean) => {
    if (!ref) return null;
    const c =
      mine.find((m) => m.kind === ref.provider && m.label === ref.label && (!server || m.transport === "server")) ??
      null;
    if (!c) unmatched.push(`${what} (${ref.label})`);
    return c?.id ?? null;
  };
  const connectionId = file.model ? match(file.model.connection, "model", false) : null;
  const sttConnectionId = file.speechToText ? match(file.speechToText.connection, "speech-to-text", true) : null;
  const ttsConnectionId = file.voice ? match(file.voice.connection, "voice", true) : null;
  const needs = (engines: Record<string, { provider?: string }>, id: string | null | undefined) =>
    Boolean(id && engines[id]?.provider);
  const stt = file.speechToText;
  const tts = file.voice;
  return {
    input: {
      name: file.name,
      systemPrompt: file.systemPrompt,
      temperature: file.temperature,
      connectionId,
      modelId: connectionId ? (file.model?.modelId ?? null) : null,
      // An engine that needs a connection we couldn't match falls back to the settings' engine.
      sttEngine: stt && (!needs(STT_ENGINES, stt.engine) || sttConnectionId) ? stt.engine : null,
      sttConnectionId,
      ttsEngine: tts?.engine && (!needs(TTS_ENGINES, tts.engine) || ttsConnectionId) ? tts.engine : null,
      ttsConnectionId,
      ttsVoice: tts?.voice ?? null,
      wakeWord: file.wakeWord,
      tools: file.tools,
      memoryScope: file.memoryScope,
      voiceStyle: file.voiceStyle,
      speakLimit: file.speakLimit,
      speechRate: file.speechRate,
    },
    unmatched,
  };
}
