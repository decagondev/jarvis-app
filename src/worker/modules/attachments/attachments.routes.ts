import { Hono } from "hono";
import type { AuthedEnv } from "../../types";
import { attachmentsRepo } from "./attachments.repo";

/**
 * `GET /api/attachments/:id` (S44): an attachment's bytes, for its owner only (IDOR: anyone else gets the same
 * 404 as a missing id). Images are shown inline; text files download, so a page can't be served as HTML.
 */
export const attachmentsRoutes = new Hono<AuthedEnv>().get("/:id", async (c) => {
  const row = await attachmentsRepo(c.get("db")).get(c.get("user").id, c.req.param("id"));
  if (!row) return c.json({ error: "not_found" as const }, 404);
  const headers = new Headers({
    // Not kept in the browser's cache, so a deleted attachment or a signed-out user's leaves nothing behind.
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
  });
  if (row.kind === "image") {
    headers.set("content-type", row.mime);
    headers.set("content-disposition", "inline");
    return new Response(
      Uint8Array.from(atob(row.data), (ch) => ch.charCodeAt(0)),
      { headers },
    );
  }
  headers.set("content-type", "text/plain; charset=utf-8");
  headers.set("content-disposition", `attachment; filename="${row.name.replace(/[^\w.-]/g, "_")}"`);
  return new Response(row.data, { headers });
});
