import { z } from "zod";

// Requests from browser-direct turns' web tools to `/api/web/*` (S25). The same bounds as the tools' own schemas.
export const webFetchBody = z.object({ url: z.string().trim().min(1).max(2000) });
export const webWeatherBody = z.union([
  z.object({ place: z.string().trim().min(1).max(100) }).strict(),
  z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).strict(),
]);
export const webSearchBody = z.object({ query: z.string().trim().min(1).max(200) });

/** How `/api/web/*` reports a web tool failure: a message for the model, not a crash. */
export type WebErrorBody = { error: "web_failed" | "not_configured"; message: string };
