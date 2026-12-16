import { z } from "zod";
import { PROVIDER_KINDS, PROVIDER_PRESETS, type ProviderKind, TRANSPORTS, type Transport } from "../providers/presets";

const label = z.string().trim().min(1, "Give the connection a name").max(60, "Keep the name under 60 characters");
const apiKey = z.string().trim().min(1, "Enter an API key").max(500, "That key is too long");
/** Syntax only here; the server also runs the SSRF guard (private hosts, https) before saving or calling. */
const baseUrl = z
  .string()
  .trim()
  .max(500, "That URL is too long")
  .refine((v) => URL.canParse(v), "Enter a full URL, like https://api.example.com/v1");

const FORBIDDEN_HEADERS = new Set(["host", "content-length", "connection", "transfer-encoding", "cookie", "upgrade"]);
const headerValue = z
  .string()
  .max(1000, "Header values must be under 1000 characters")
  .regex(/^[^\r\n]*$/, "Header values cannot contain line breaks");
export const headersSchema = z.record(z.string(), headerValue).superRefine((h, ctx) => {
  const names = Object.keys(h);
  if (names.length > 10) ctx.addIssue({ code: "custom", message: "At most 10 extra headers" });
  for (const name of names) {
    if (!/^[A-Za-z0-9-]{1,64}$/.test(name)) {
      ctx.addIssue({ code: "custom", path: [name], message: "Header names use letters, digits and dashes" });
    } else if (FORBIDDEN_HEADERS.has(name.toLowerCase())) {
      ctx.addIssue({ code: "custom", path: [name], message: "That header cannot be set" });
    }
  }
});

export type ExtraHeaders = z.infer<typeof headersSchema>;

export const createConnectionSchema = z
  .object({
    kind: z.enum(PROVIDER_KINDS),
    label,
    apiKey: apiKey.optional(),
    baseUrl: baseUrl.optional(),
    headers: headersSchema.optional(),
    transport: z.enum(TRANSPORTS).optional(),
  })
  .superRefine((v, ctx) => {
    const preset = PROVIDER_PRESETS[v.kind];
    if (v.transport === "browser") {
      if (!preset.transports.includes("browser")) {
        ctx.addIssue({
          code: "custom",
          path: ["transport"],
          message: `${preset.label} cannot be called from the browser`,
        });
      }
      if (v.apiKey) {
        ctx.addIssue({ code: "custom", path: ["apiKey"], message: "Browser connections keep no key on the server" });
      }
      if (v.headers && Object.keys(v.headers).length > 0) {
        ctx.addIssue({ code: "custom", path: ["headers"], message: "Browser connections take no extra headers" });
      }
    }
    if (preset.keyRequired && !v.apiKey)
      ctx.addIssue({ code: "custom", path: ["apiKey"], message: "Enter an API key" });
    if (preset.baseUrl === "required" && !v.baseUrl) {
      ctx.addIssue({ code: "custom", path: ["baseUrl"], message: "Enter the server's base URL" });
    }
    if (preset.baseUrl === "fixed" && v.baseUrl) {
      ctx.addIssue({ code: "custom", path: ["baseUrl"], message: `${preset.label}'s address cannot be changed` });
    }
    if (!preset.allowHeaders && v.headers && Object.keys(v.headers).length > 0) {
      ctx.addIssue({ code: "custom", path: ["headers"], message: `${preset.label} does not take extra headers` });
    }
  });

/**
 * Leave a field out to keep it. `apiKey` replaces the key and `clearKey` removes it (only where a key
 * is optional); `headers` replaces all extra headers. Kind-specific rules are checked by the service.
 */
export const updateConnectionSchema = z
  .object({
    label: label.optional(),
    apiKey: apiKey.optional(),
    clearKey: z.literal(true).optional(),
    baseUrl: baseUrl.optional(),
    headers: headersSchema.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "Nothing to update" })
  .refine((v) => !(v.apiKey && v.clearKey), { message: "Either replace the key or remove it", path: ["apiKey"] });

export type CreateConnectionInput = z.infer<typeof createConnectionSchema>;
export type UpdateConnectionInput = z.infer<typeof updateConnectionSchema>;

/** What the API returns for a connection: a masked key hint and header names only, never secrets. */
export type ConnectionView = {
  id: string;
  kind: ProviderKind;
  label: string;
  /** Null means the preset's own address. */
  baseUrl: string | null;
  transport: Transport;
  keyHint: string | null;
  headerNames: string[];
  createdAt: number;
  updatedAt: number;
};

/** Parses "Name: value" lines from a textarea into headers. Blank lines are ignored. */
export function parseHeaderLines(text: string): { headers: ExtraHeaders } | { error: string } {
  const headers: ExtraHeaders = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const i = line.indexOf(":");
    if (i <= 0) return { error: `Use "Name: value" on each line (got "${line.trim().slice(0, 40)}")` };
    headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { headers };
}
