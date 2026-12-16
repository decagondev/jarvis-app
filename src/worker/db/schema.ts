// Drizzle schema for D1. Conventions (docs/ARCHITECTURE.md §7): TEXT nanoid ids, integer-millisecond
// timestamps, snake_case columns, user-owned tables cascade on user delete. Tables arrive with their slices.
import { type AnySQLiteColumn, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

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
