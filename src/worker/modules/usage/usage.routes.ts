import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { isTimeZone } from "../../../shared/tools/datetime";
import { PRICES_AS_OF } from "../../../shared/usage/prices";
import { summarizeUsage, usageCsv } from "../../../shared/usage/summary";
import { firstAudioBody, usageQuery } from "../../../shared/validators/usage";
import type { AuthedEnv } from "../../types";
import { USAGE_READ_LIMIT, usageRepo } from "./usage.repo";

const DAY = 86_400_000;

/**
 * The usage dashboard (S26). `GET /` summarises the caller's last N days; `/export` is the same events as CSV;
 * `POST /first-audio` adds the page's time to first audio to its newest turn. All scoped to the caller.
 */
export const usageRoutes = new Hono<AuthedEnv>()
  .get("/", zValidator("query", usageQuery), async (c) => {
    const { days, timeZone } = c.req.valid("query");
    const zone = timeZone && isTimeZone(timeZone) ? timeZone : "UTC";
    const events = await usageRepo(c.get("db"), c.get("user").id).since(new Date(Date.now() - days * DAY));
    return c.json(
      {
        days,
        timeZone: zone,
        pricesAsOf: PRICES_AS_OF,
        truncated: events.length >= USAGE_READ_LIMIT,
        ...summarizeUsage(events, zone),
      },
      200,
    );
  })
  .get("/export", zValidator("query", usageQuery), async (c) => {
    const { days } = c.req.valid("query");
    const events = await usageRepo(c.get("db"), c.get("user").id).since(new Date(Date.now() - days * DAY));
    const stamp = new Date().toISOString().slice(0, 10);
    return c.body(usageCsv(events), 200, {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="jarvis-usage-${days}d-${stamp}.csv"`,
      "cache-control": "no-store",
    });
  })
  .post("/first-audio", zValidator("json", firstAudioBody), async (c) => {
    const { conversationId, ms } = c.req.valid("json");
    const saved = await usageRepo(c.get("db"), c.get("user").id).setFirstAudio(conversationId, ms);
    return saved
      ? c.body(null, 204)
      : c.json({ error: "not_found" as const, message: "No recent turn to update." }, 404);
  });
