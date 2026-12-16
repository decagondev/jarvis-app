import { z } from "zod";

export const THEMES = ["system", "light", "dark"] as const;

export const settingsSchema = z.object({
  theme: z.enum(THEMES),
});

export type Settings = z.infer<typeof settingsSchema>;
export const DEFAULT_SETTINGS: Settings = { theme: "system" };
