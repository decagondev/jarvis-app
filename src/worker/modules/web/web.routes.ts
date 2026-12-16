import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { roundCoordinate, WebToolError } from "../../../shared/ports/web";
import { type WebErrorBody, webFetchBody, webSearchBody, webWeatherBody } from "../../../shared/validators/web";
import { rateLimit } from "../../middleware/rate-limit";
import type { AuthedEnv } from "../../types";

/**
 * Web access for browser-direct turns (S25): the page runs the web tools, but every fetch happens here, behind
 * the SSRF guard and limits, so a browser-direct turn can't reach anything a Worker turn couldn't. Signed-in
 * callers only (default-deny guard).
 */
export const webRoutes = new Hono<AuthedEnv>()
  .use("*", rateLimit("web"))
  .onError((err, c) => {
    if (err instanceof WebToolError)
      return c.json({ error: "web_failed", message: err.message } satisfies WebErrorBody, 422);
    throw err;
  })
  .post("/fetch", zValidator("json", webFetchBody), async (c) =>
    c.json(await c.get("container").web.fetchPage(c.req.valid("json").url, c.req.raw.signal), 200),
  )
  .post("/weather", zValidator("json", webWeatherBody), async (c) => {
    const q = c.req.valid("json");
    const query = "place" in q ? q : { latitude: roundCoordinate(q.latitude), longitude: roundCoordinate(q.longitude) };
    return c.json(await c.get("container").web.weather(query, c.req.raw.signal), 200);
  })
  .post("/search", zValidator("json", webSearchBody), async (c) => {
    const { search } = c.get("container").web;
    if (!search) {
      return c.json(
        { error: "not_configured", message: "Web search isn't set up on this server." } satisfies WebErrorBody,
        404,
      );
    }
    return c.json({ results: await search(c.req.valid("json").query, c.req.raw.signal) }, 200);
  });
