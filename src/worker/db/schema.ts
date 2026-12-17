// Drizzle schema for D1. Conventions (docs/ARCHITECTURE.md §7): TEXT nanoid ids, integer-millisecond
// timestamps, snake_case columns, user-owned tables cascade on user delete. Tables arrive with their slices.
import { type AnySQLiteColumn, index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { VOICE_STYLES } from "../../shared/assistant/voice-style";
import { SPEAK_LIMITS } from "../../shared/speech/speak-limit";
import type { SttEngineId } from "../../shared/speech/stt-engines";
import { TTS_ENGINE_IDS, type TtsEngineId } from "../../shared/speech/tts-engines";
import type { ToolId } from "../../shared/tools/ids";

/** Instance-wide settings owned by the operator (e.g. whether sign-up is open), as key/value pairs. */
export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// ---- Better Auth (S04). Column names follow Better Auth's model; tables are singular, as it expects. ----

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

export const verification = sqliteTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }),
});

// ---- Per-user preferences (S04). One row per user, created on first save. ----

export const userSettings = sqliteTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  theme: text("theme", { enum: ["system", "light", "dark"] })
    .notNull()
    .default("system"),
  /** Default chat connection and model (S08). Cleared if the connection is deleted. */
  defaultConnectionId: text("default_connection_id").references((): AnySQLiteColumn => providerConnections.id, {
    onDelete: "set null",
  }),
  defaultModelId: text("default_model_id"),
  /** Send a spoken message as soon as the transcript is final (S13), or leave it in the composer. */
  voiceAutoSend: integer("voice_auto_send", { mode: "boolean" }).notNull().default(true),
  /** Speech-to-text (S14): the engine, its connection (engines that use a provider key), model and language. */
  sttEngine: text("stt_engine", { enum: ["browser", "workers-ai", "openai", "groq"] })
    .notNull()
    .default("browser"),
  sttConnectionId: text("stt_connection_id").references((): AnySQLiteColumn => providerConnections.id, {
    onDelete: "set null",
  }),
  sttModel: text("stt_model"),
  sttLanguage: text("stt_language"),
  /** Spoken replies (S15): when to speak, and the voice, rate and pitch. */
  ttsAutoSpeak: text("tts_auto_speak", { enum: ["never", "after-voice", "always"] })
    .notNull()
    .default("after-voice"),
  ttsVoice: text("tts_voice"),
  /** Server voices (S16): the engine, and its connection and model when it uses a provider key. */
  ttsEngine: text("tts_engine", { enum: TTS_ENGINE_IDS }).notNull().default("browser"),
  ttsConnectionId: text("tts_connection_id").references((): AnySQLiteColumn => providerConnections.id, {
    onDelete: "set null",
  }),
  ttsModel: text("tts_model"),
  ttsRate: real("tts_rate").notNull().default(1),
  ttsPitch: real("tts_pitch").notNull().default(1),
  /** Hands-free (S19): the pause that ends a turn, and the speech detector. */
  voiceSilenceMs: integer("voice_silence_ms").notNull().default(900),
  vadEngine: text("vad_engine", { enum: ["auto", "energy"] })
    .notNull()
    .default("auto"),
  /** Barge-in (S20): speaking over Jarvis interrupts it. */
  bargeIn: integer("barge_in", { mode: "boolean" }).notNull().default(false),
  /** Wake word (S21). */
  wakeWord: integer("wake_word", { mode: "boolean" }).notNull().default(false),
  wakeSensitivity: real("wake_sensitivity").notNull().default(0.5),
  /** The assistant new conversations and voice use (S22); null means the first one. */
  assistantId: text("assistant_id").references((): AnySQLiteColumn => assistants.id, { onDelete: "set null" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// ---- Provider connections (S06). Keys are sealed by the vault; only `key_hint` is ever shown. ----

export const providerConnections = sqliteTable(
  "provider_connections",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    label: text("label").notNull(),
    /** Null means the preset's default base URL. */
    baseUrl: text("base_url"),
    transport: text("transport", { enum: ["server", "browser"] })
      .notNull()
      .default("server"),
    keyCiphertext: text("key_ciphertext"),
    keyIv: text("key_iv"),
    keyVersion: integer("key_version"),
    keyHint: text("key_hint"),
    /** JSON object of extra request headers (sealed later if any are secret). */
    extraHeaders: text("extra_headers"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("provider_connections_user_id_idx").on(t.userId)],
);

// ---- Model catalogue cache (S08). Refreshed on demand or after 24 h; dropped with its connection. ----

export const models = sqliteTable(
  "models",
  {
    connectionId: text("connection_id")
      .notNull()
      .references(() => providerConnections.id, { onDelete: "cascade" }),
    modelId: text("model_id").notNull(),
    label: text("label").notNull(),
    contextWindow: integer("context_window"),
    supportsTools: integer("supports_tools", { mode: "boolean" }),
    supportsVision: integer("supports_vision", { mode: "boolean" }),
    /** `{ inputPerMTok, outputPerMTok }` in USD, when the provider publishes prices. */
    pricingJson: text("pricing_json"),
    fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.connectionId, t.modelId] })],
);

// ---- Assistant profiles (S22): a persona plus optional overrides of the user's settings (null = inherit). ----

export const assistants = sqliteTable(
  "assistants",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    systemPrompt: text("system_prompt").notNull(),
    temperature: real("temperature"),
    connectionId: text("connection_id").references(() => providerConnections.id, { onDelete: "set null" }),
    modelId: text("model_id"),
    sttEngine: text("stt_engine").$type<SttEngineId>(),
    sttConnectionId: text("stt_connection_id").references(() => providerConnections.id, { onDelete: "set null" }),
    ttsEngine: text("tts_engine").$type<TtsEngineId>(),
    ttsConnectionId: text("tts_connection_id").references(() => providerConnections.id, { onDelete: "set null" }),
    ttsVoice: text("tts_voice"),
    wakeWord: integer("wake_word", { mode: "boolean" }),
    /** The tools it may use (S23); null means every built-in tool. */
    tools: text("tools", { mode: "json" }).$type<ToolId[]>(),
    /** Models to try in order when the assistant's own fails before its first word (S27); null or [] = none. */
    fallbacks: text("fallbacks", { mode: "json" }).$type<{ connectionId: string; model: string }[]>(),
    /** "shared": it reads and writes the user's shared memories; "own": only its own (S24). */
    memoryScope: text("memory_scope", { enum: ["shared", "own"] })
      .notNull()
      .default("shared"),
    /** How spoken replies are written (S40): "conversational", "brief", or "off" for no voice guidance. */
    voiceStyle: text("voice_style", { enum: VOICE_STYLES }).notNull().default("conversational"),
    /** How much of a reply is spoken on its own (S42); the rest stays on screen. */
    speakLimit: text("speak_limit", { enum: SPEAK_LIMITS }).notNull().default("30s"),
    /** Speaking speed, 0.75–1.5 (S42); null follows the user's voice settings. */
    speechRate: real("speech_rate"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("assistants_user_idx").on(t.userId)],
);

/**
 * Facts the user asked Jarvis to remember (S24). `assistantId` is null for shared memories, or the assistant
 * with its own memory; deleting that assistant deletes its private memories.
 */
export const memories = sqliteTable(
  "memories",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    assistantId: text("assistant_id").references(() => assistants.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("memories_user_idx").on(t.userId, t.assistantId)],
);

// ---- Conversations (S11). Messages order by created_at then rowid; both cascade with their owner. ----

export const conversations = sqliteTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The assistant the conversation was started with (S22); kept as a plain id so deleting it keeps history. */
    assistantId: text("assistant_id"),
    title: text("title").notNull(),
    /** Set once the user renames it, so automatic titles leave it alone (S45). */
    titleCustom: integer("title_custom", { mode: "boolean" }).notNull().default(false),
    /** When it was pinned to the top of the list; null when it isn't (S45). */
    pinnedAt: integer("pinned_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("conversations_user_updated_idx").on(t.userId, t.updatedAt)],
);

export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["user", "assistant", "system", "tool"] }).notNull(),
    content: text("content").notNull(),
    toolCallsJson: text("tool_calls_json"),
    /** True when the reply was stopped or cut off before it finished. */
    partial: integer("partial", { mode: "boolean" }).notNull().default(false),
    providerKind: text("provider_kind"),
    modelId: text("model_id"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    ttftMs: integer("ttft_ms"),
    latencyMs: integer("latency_ms"),
    /** False for an earlier version of a regenerated reply, kept so the user can switch back (S46). */
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    /** The first version's id, on every later version of a regenerated reply (S46). */
    versionOf: text("version_of"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("messages_conversation_idx").on(t.conversationId, t.createdAt)],
);

// ---- Attachments (S44): images and text files on a user message, owned by one user (ADR 0009). ----

export const attachments = sqliteTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Deleting the conversation (or the message) deletes its attachments. */
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    messageId: text("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["image", "text"] }).notNull(),
    name: text("name").notNull(),
    mime: text("mime").notNull(),
    /** Bytes for images, characters for text files. */
    size: integer("size").notNull(),
    /** Base64 image bytes, or the text file's text. */
    data: text("data").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("attachments_message_idx").on(t.messageId), index("attachments_user_idx").on(t.userId)],
);

// ---- Usage (S26): one row per chat turn, transcription or spoken reply, kept when conversations are deleted. ----

export const usageEvents = sqliteTable(
  "usage_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["chat", "stt", "tts"] }).notNull(),
    /** Where the call ran: through the Worker, or from the page (browser-direct chat). */
    transport: text("transport", { enum: ["server", "browser"] }).notNull(),
    /** The provider kind (chat) or speech engine id (stt, tts). */
    provider: text("provider").notNull(),
    model: text("model"),
    /** Plain ids, so deleting a connection or conversation keeps the usage history. */
    connectionId: text("connection_id"),
    conversationId: text("conversation_id"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    audioSeconds: real("audio_seconds"),
    characters: integer("characters"),
    ttftMs: integer("ttft_ms"),
    totalMs: integer("total_ms"),
    firstAudioMs: integer("first_audio_ms"),
    /** Images and files sent with a chat turn (S44). */
    attachments: integer("attachments"),
    /** What made the turn (S46): a new message, an edited one, or a regenerated reply. */
    action: text("action", { enum: ["send", "edit", "regenerate"] }),
    /** Estimated cost in USD at the time of use; null when no price is known. */
    costUsd: real("cost_usd"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("usage_events_user_created_idx").on(t.userId, t.createdAt)],
);

// ---- Rate limits (S27): one fixed-window counter per user, bucket and window; old windows are pruned. ----

export const rateLimits = sqliteTable(
  "rate_limits",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    bucket: text("bucket").notNull(),
    windowStart: integer("window_start").notNull(),
    count: integer("count").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.bucket, t.windowStart] })],
);
