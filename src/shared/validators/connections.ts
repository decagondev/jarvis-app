import { z } from "zod";
import { PROVIDER_KINDS, type ProviderKind } from "../providers/presets";

const label = z.string().trim().min(1, "Give the connection a name").max(60, "Keep the name under 60 characters");
const apiKey = z.string().trim().min(1, "Enter an API key").max(500, "That key is too long");

export const createConnectionSchema = z.object({
  kind: z.enum(PROVIDER_KINDS),
  label,
  apiKey,
});

/** Leave `apiKey` out to keep the stored key; send it to replace the key. */
export const updateConnectionSchema = z
  .object({ label: label.optional(), apiKey: apiKey.optional() })
  .refine((v) => v.label !== undefined || v.apiKey !== undefined, { message: "Nothing to update" });

export type CreateConnectionInput = z.infer<typeof createConnectionSchema>;
export type UpdateConnectionInput = z.infer<typeof updateConnectionSchema>;

/** What the API returns for a connection. Only a masked key hint, never ciphertext or plaintext. */
export type ConnectionView = {
  id: string;
  kind: ProviderKind;
  label: string;
  keyHint: string | null;
  createdAt: number;
  updatedAt: number;
};
