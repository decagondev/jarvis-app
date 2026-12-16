import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { registerServiceWorker } from "./register";

const SOURCE = readFileSync(resolve(import.meta.dirname, "../../../public/sw.js"), "utf8");
const ORIGIN = "https://jarvis.test";

type Req = { url: string; method: string; mode: string; destination: string };
const req = (path: string, over: Partial<Req> = {}): Req => ({
  url: new URL(path, ORIGIN).href,
  method: "GET",
  mode: "cors",
  destination: "",
  ...over,
});

/** Loads public/sw.js with a fake service worker scope, Cache Storage and network. */
function loadWorker(network: (url: string) => Promise<Response>) {
  const store = new Map<string, Response>();
  const listeners: Record<string, (e: unknown) => void> = {};
  const keyOf = (r: string | Req | Request) => new URL(typeof r === "string" ? r : r.url, ORIGIN).href;
  const cache = {
    match: async (r: string | Req) => store.get(keyOf(r))?.clone(),
    put: async (r: string | Req, res: Response) => void store.set(keyOf(r), res),
    keys: async () => [...store.keys()].map((url) => ({ url })),
    delete: async (r: { url: string }) => store.delete(r.url),
  };
  const fetch = vi.fn(async (r: string | Req) => {
    const res = await network(keyOf(r));
    Object.defineProperty(res, "type", { value: "basic" });
    return res;
  });
  const ctx: Record<string, unknown> = {
    self: {
      location: { origin: ORIGIN },
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        listeners[type] = fn;
      },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    caches: {
      open: async () => cache,
      keys: async () => ["jarvis-shell-v0", "jarvis-shell-v1", "other"],
      delete: vi.fn(),
    },
    fetch,
    URL,
    Response,
    Promise,
  };
  runInNewContext(SOURCE, ctx);
  const routeFor = ctx.routeFor as (url: URL, r: Req) => string | null;
  /** Dispatches a fetch event; returns the response the worker chose, or null when it left the request alone. */
  const dispatch = async (r: Req) => {
    const answers: Promise<Response>[] = [];
    listeners.fetch({ request: r, respondWith: (p: Promise<Response>) => answers.push(p) });
    return answers.length ? await answers[0] : null;
  };
  return { routeFor, dispatch, store, fetch, listeners, caches: ctx.caches as { delete: ReturnType<typeof vi.fn> } };
}

const html = (body: string) => new Response(body, { headers: { "content-type": "text/html" } });

describe("service worker (S28)", () => {
  it("never handles the API, audio, speech models, other origins or non-GET requests", () => {
    const { routeFor } = loadWorker(async () => html(""));
    const route = (r: Req) => routeFor(new URL(r.url), r);
    expect(route(req("/api/chat", { method: "POST" }))).toBeNull();
    expect(route(req("/api/settings"))).toBeNull();
    expect(route(req("/api/tts"))).toBeNull();
    expect(route(req("/api/conversations", { mode: "navigate" }))).toBeNull();
    // Audio is never cached, even a hashed build asset.
    expect(route(req("/assets/chime-abc123.mp3"))).toBeNull();
    expect(route(req("/assets/clip-abc123", { destination: "audio" }))).toBeNull();
    expect(route(req("/assets/index-abc123.js", { method: "POST" }))).toBeNull();
    expect(route(req("/c/abc", { mode: "navigate", method: "POST" }))).toBeNull();
    expect(route(req("/vad/v1/model.onnx"))).toBeNull();
    expect(route(req("/wake/v0.5.1/hey_jarvis.onnx"))).toBeNull();
    expect(route(req("https://cdn.example.com/a.js"))).toBeNull();
    expect(route(req("/sw.js"))).toBeNull();
    expect(route(req("/c/abc", { mode: "navigate" }))).toBe("shell");
    expect(route(req("/assets/index-abc123.js"))).toBe("asset");
    expect(route(req("/icons/icon-192.png"))).toBe("static");
  });

  it("serves pages from the network, and the cached shell when offline", async () => {
    let online = true;
    const w = loadWorker(async () => {
      if (!online) throw new TypeError("offline");
      return html("<html>shell</html>");
    });
    const first = await w.dispatch(req("/c/abc", { mode: "navigate" }));
    expect(await first?.text()).toBe("<html>shell</html>");
    online = false;
    const offline = await w.dispatch(req("/settings/voice", { mode: "navigate" }));
    expect(await offline?.text()).toBe("<html>shell</html>");
    expect([...w.store.keys()]).toEqual([`${ORIGIN}/`]);
  });

  it("does not cache a failed page", async () => {
    const w = loadWorker(async () => new Response("oops", { status: 500, headers: { "content-type": "text/html" } }));
    await w.dispatch(req("/", { mode: "navigate" }));
    expect(w.store.size).toBe(0);
  });

  it("serves hashed assets from the cache once fetched, and leaves API calls to the network", async () => {
    const w = loadWorker(async (url) => new Response(`body of ${url}`));
    await w.dispatch(req("/assets/a.js"));
    await w.dispatch(req("/assets/a.js"));
    expect(w.fetch).toHaveBeenCalledTimes(1);
    expect(await w.dispatch(req("/api/settings"))).toBeNull();
    expect([...w.store.keys()]).toEqual([`${ORIGIN}/assets/a.js`]);
  });

  it("keeps at most 60 assets, dropping the oldest", async () => {
    const w = loadWorker(async (url) => new Response(url));
    for (let i = 0; i < 63; i++) await w.dispatch(req(`/assets/chunk-${i}.js`));
    expect(w.store.size).toBe(60);
    expect(w.store.has(`${ORIGIN}/assets/chunk-0.js`)).toBe(false);
    expect(w.store.has(`${ORIGIN}/assets/chunk-62.js`)).toBe(true);
  });

  it("removes older Jarvis caches when it takes over", async () => {
    const w = loadWorker(async () => html(""));
    let done: Promise<unknown> = Promise.resolve();
    w.listeners.activate({ waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
    expect(w.caches.delete.mock.calls.map((c) => c[0])).toEqual(["jarvis-shell-v0"]);
  });
});

describe("registerServiceWorker", () => {
  it("registers only in production builds where service workers exist", () => {
    const register = vi.fn(async () => ({}));
    const nav = { serviceWorker: { register } } as unknown as Navigator;
    expect(registerServiceWorker(nav, false)).toBe(false);
    expect(registerServiceWorker(undefined, true)).toBe(false);
  });
});
