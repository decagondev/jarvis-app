import { createMiddleware } from "hono/factory";
import { createContainer } from "../container";
import type { AppEnv } from "../types";

export const containerMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  c.set("container", createContainer(c.env));
  await next();
});
