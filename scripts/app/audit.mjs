// `pnpm app:audit`: a real-browser check of the app itself, using the installed Chrome (or Edge).
// By default it applies the local D1 migrations, starts the Vite dev server (the Worker runs in local
// workerd with a local D1) and drives it; `--url <origin>` checks a running deployment instead.
// Signs up a throwaway @example.invalid account, then at desktop width (light) and phone width (dark):
// axe on each screen (including colour contrast, which jsdom cannot check), horizontal overflow, the
// phone drawer, keyboard tabs, adding/testing/deleting a provider connection (the key must never appear
// on the page), saving the theme, and signing out with no console errors.
// Voice (S13) uses Chrome's fake microphone for real capture and a scripted SpeechRecognition, since
// headless Chrome has no speech service.
// `--shots <dir>` saves screenshots. Against a deployment, delete the printed account afterwards.

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import zlib from "node:zlib";
import { chromium } from "playwright-core";
import { startFakeProvider } from "./fake-provider.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
const axeSource = require("axe-core").source;
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const shotsDir = arg("--shots") ? resolve(arg("--shots")) : null;
// S35: `--demos <dir>` records the wake word and barge-in flows as WebM clips, with their transcripts, and keeps
// the usage CSV the audit exports (for the site's latency page).
const demosDir = arg("--demos") ? resolve(arg("--demos")) : null;
const demos = [];
const remote = arg("--url");
const base = (remote ?? "http://localhost:5173").replace(/\/$/, "");
const email = `app-audit-${Date.now()}@example.invalid`;
const password = "correct-horse-battery-audit";
const FAKE_KEY = "sk-audit-NOTAREALKEY-0000000000-zzzz";

const failures = [];
// `--no-workers-ai` skips the voice round trips that call Workers AI (S14–S21), for when the account's daily
// free allocation is used up. They are reported as skipped, never as passed; a release audit runs them all.
const workersAi = !process.argv.includes("--no-workers-ai");
const skipped = [];
// `--seeded` signs in to a throwaway account created straight in D1 instead of signing up, for a deployment
// whose public sign-up is closed (SIGNUP_OPEN=false). The account is an @example.invalid one like any other.
const seeded = process.argv.includes("--seeded");
const check = (ok, what) => {
  console.log(`  ${ok ? "✓" : "✗"} ${what}`);
  if (!ok) failures.push(what);
};

/** A real 2×2 red PNG, built here so its checksums are right. */
function tinyPng() {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.from([0, 255, 0, 0, 255, 0, 0]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(Buffer.concat([row, row]))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

async function waitForHealth(url, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      if ((await fetch(`${url}/api/health`)).ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function launch() {
  for (const channel of ["chrome", "msedge"]) {
    try {
      return await chromium.launch({
        channel,
        headless: true,
        args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
      });
    } catch {}
  }
  throw new Error("Neither Chrome nor Edge could be launched.");
}

/**
 * Runs in the page before the app: records microphone streams (to prove they are released) and supplies a
 * scripted SpeechRecognition that hears an interim guess, then a final phrase when stopped.
 */
function voiceInitScript() {
  const streams = [];
  const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  // S19: `__voice.feed(audio)` makes the next microphone play real speech (looped, with pauses) instead of the
  // fake device's tone, so the Silero speech model has something to hear.
  let feed = null;
  navigator.mediaDevices.getUserMedia = async (c) => {
    let s;
    if (feed) {
      const audio = feed;
      feed = null;
      const ctx = new AudioContext();
      const speech = await ctx.decodeAudioData(audio);
      const pause = Math.round(ctx.sampleRate * 2.5);
      const looped = ctx.createBuffer(1, speech.length + pause, ctx.sampleRate);
      looped.copyToChannel(speech.getChannelData(0), 0);
      const source = ctx.createBufferSource();
      source.buffer = looped;
      source.loop = true;
      const out = ctx.createMediaStreamDestination();
      source.connect(out);
      source.start(ctx.currentTime + 0.5);
      s = out.stream;
    } else s = await gum(c);
    streams.push(s);
    return s;
  };
  const phrases = ["What is the time?", "Spoken with the space bar", "Leave this for editing"];
  let n = 0;
  let made = 0;
  class ScriptedRecognition {
    lang = "";
    continuous = false;
    interimResults = false;
    onresult = null;
    onerror = null;
    onend = null;
    phrase = window.__voice?.nextPhrase ?? phrases[n++ % phrases.length];
    constructor() {
      made++;
    }
    result(text, isFinal) {
      this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal })] });
    }
    start() {
      this.timer = setTimeout(
        () => this.result(this.phrase.split(" ").slice(0, 2).join(" ").toLowerCase(), false),
        150,
      );
    }
    stop() {
      clearTimeout(this.timer);
      setTimeout(() => {
        this.result(this.phrase, true);
        this.onend?.();
      }, 50);
    }
    abort() {
      clearTimeout(this.timer);
      setTimeout(() => this.onend?.(), 0);
    }
  }
  window.SpeechRecognition = ScriptedRecognition;

  // A recording speechSynthesis (S15): each utterance "plays" for a few seconds, and cancel interrupts it.
  const said = [];
  let cancels = 0;
  let playing = [];
  // How long each utterance "plays"; a check that reads a whole long reply turns it down.
  let duration = 4000;
  const synth = {
    getVoices: () => [
      { voiceURI: "audit-uk", name: "Audit UK", lang: "en-GB", localService: true, default: true },
      { voiceURI: "audit-us", name: "Audit US", lang: "en-US", localService: false, default: false },
    ],
    speak(u) {
      said.push(u.text);
      playing.push(u);
      u.timer = setTimeout(() => {
        playing = playing.filter((x) => x !== u);
        u.onend?.();
      }, duration);
    },
    cancel() {
      cancels++;
      for (const u of playing) {
        clearTimeout(u.timer);
        u.onerror?.({ error: "interrupted" });
      }
      playing = [];
    },
    addEventListener() {},
    removeEventListener() {},
  };
  Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = class {
    constructor(text) {
      Object.assign(this, { text, voice: null, rate: 1, pitch: 1, lang: "", onend: null, onerror: null });
    }
  };
  window.__speech = {
    said: () => said.slice(),
    cancels: () => cancels,
    setDuration: (ms) => {
      duration = ms;
    },
    clear: () => {
      said.length = 0;
    },
  };
  window.__voice = {
    feed: (audio) => {
      feed = audio;
    },
    nextPhrase: undefined,
    recognitions: () => made,
    liveTracks: () => streams.flatMap((s) => s.getTracks()).filter((t) => t.readyState === "live").length,
  };
}

async function axe(page, label) {
  await page.evaluate(axeSource);
  const r = await page.evaluate(() => window.axe.run(document));
  const bad = r.violations.map(
    (v) =>
      `${v.id}: ${v.nodes
        .map((n) => n.target.join(" "))
        .slice(0, 3)
        .join(" | ")}`,
  );
  check(bad.length === 0, `${label} axe${bad.length ? ` -> ${bad.join("; ")}` : ""}`);
}

/** A conversation's row action (S45): Pin, Rename, Delete and the exports sit behind its "Actions" button. */
async function rowAction(page, title, action) {
  await page.getByRole("button", { name: `Actions for “${title}”` }).click();
  await page.getByRole("button", { name: `${action} “${title}”` }).click();
}

async function shot(page, name) {
  if (shotsDir) await page.screenshot({ path: join(shotsDir, `${name}.png`) });
}

/** Starts recording the page as screencast frames (S35), when `--demos` is given. */
async function startClip(page) {
  if (!demosDir) return null;
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", (f) => {
    frames.push({ data: f.data, t: f.metadata.timestamp });
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 80, maxWidth: 1280, maxHeight: 860 });
  return { cdp, frames };
}

/**
 * Stops a clip and encodes its frames to WebM in the browser itself: each frame is drawn on a canvas at its
 * own time (pauses over 1.5 s shortened) while MediaRecorder records the canvas. No video tools needed.
 */
async function stopClip(clip, name, meta) {
  if (!clip) return;
  await clip.cdp.send("Page.stopScreencast");
  await clip.cdp.detach();
  const frames = clip.frames;
  if (frames.length < 2) return check(false, `the ${name} clip recorded frames (${frames.length})`);
  const ctx = await browser.newContext();
  const enc = await ctx.newPage();
  const { base64, seconds } = await enc.evaluate(async (frames) => {
    const images = await Promise.all(
      frames.map((f) =>
        createImageBitmap(new Blob([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], { type: "image/jpeg" })),
      ),
    );
    const canvas = document.createElement("canvas");
    canvas.width = images[0].width;
    canvas.height = images[0].height;
    const g = canvas.getContext("2d");
    g.drawImage(images[0], 0, 0);
    const rec = new MediaRecorder(canvas.captureStream(30), {
      mimeType: "video/webm;codecs=vp9",
      videoBitsPerSecond: 1_200_000,
    });
    const chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    const done = new Promise((r) => (rec.onstop = r));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    rec.start();
    let total = 0;
    for (let i = 0; i < images.length; i++) {
      g.drawImage(images[i], 0, 0);
      const gap = i + 1 < images.length ? Math.min(1.5, frames[i + 1].t - frames[i].t) : 1.5;
      total += gap;
      await sleep(gap * 1000);
    }
    rec.stop();
    await done;
    const buf = new Uint8Array(await new Blob(chunks, { type: "video/webm" }).arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { base64: btoa(bin), seconds: Math.round(total) };
  }, frames);
  await ctx.close();
  writeFileSync(join(demosDir, `${name}.webm`), Buffer.from(base64, "base64"));
  demos.push({ file: `${name}.webm`, seconds, width: 1280, height: 860, ...meta });
  check(true, `recorded the ${name} demo (${seconds} s, ${frames.length} frames)`);
}

let server;
// Local runs chat through the real Worker to a fake provider on localhost (needs ALLOW_PRIVATE_BASE_URLS=true
// in .dev.vars, which the Worker honours only on a localhost app).
const fake = remote ? null : await startFakeProvider(5199);
if (!remote) {
  const wrangler = join(ROOT, "node_modules/wrangler/bin/wrangler.js");
  const migrate = spawnSync(process.execPath, [wrangler, "d1", "migrations", "apply", "jarvis-db", "--local"], {
    cwd: ROOT,
    stdio: "inherit",
  });
  if (migrate.status !== 0) process.exit(migrate.status ?? 1);
  if (await waitForHealth(base, 500)) {
    console.error(`Something is already serving ${base}. Stop it, or pass --url ${base} to check it as is.`);
    process.exit(1);
  }
  server = spawn(process.execPath, [join(ROOT, "node_modules/vite/bin/vite.js"), "--port", "5173", "--strictPort"], {
    cwd: ROOT,
    stdio: "ignore",
  });
}

if (shotsDir) mkdirSync(shotsDir, { recursive: true });
let browser;
let current;
if (seeded) {
  const seed = spawnSync(
    "node",
    ["scripts/app/seed-account.mjs", remote ? "--remote" : "--local", email, password, "App Audit"],
    { stdio: "inherit" },
  );
  if (seed.status !== 0) {
    console.error("Could not seed the audit account.");
    process.exit(1);
  }
}
try {
  if (!(await waitForHealth(base, 60_000))) throw new Error(`${base}/api/health did not answer`);
  browser = await launch();
  for (const [scheme, width] of [
    ["light", 1280],
    ["dark", 360],
  ]) {
    console.log(`\n${scheme} @ ${width}px`);
    const ctx = await browser.newContext({
      viewport: { width, height: 860 },
      colorScheme: scheme,
      permissions: ["microphone", "clipboard-read", "clipboard-write"],
    });
    await ctx.addInitScript(voiceInitScript);
    const page = await ctx.newPage();
    current = page;
    page.setDefaultTimeout(15_000);
    const errors = [];
    let expect400 = false; // set while a step deliberately triggers a validation error
    page.on("pageerror", (e) => errors.push(e.message));
    // The signed-out session probe answers 401 by design.
    page.on("console", (m) => {
      if (m.type() !== "error" || /status of 401/.test(m.text())) return;
      if (expect400 && /status of 400/.test(m.text())) return;
      errors.push(m.text());
    });

    await page.goto(base, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Sign in" }).waitFor();
    await axe(page, "sign-in");
    if (scheme === "light" && !seeded) {
      await page.getByRole("button", { name: /create an account/i }).click();
      await page.getByLabel(/name/i).fill("App Audit");
      await page.getByLabel(/email/i).fill(email);
      await page.getByLabel(/password/i).fill(password);
      await page.getByRole("button", { name: /create account/i }).click();
    } else {
      await page.getByLabel(/email/i).fill(email);
      await page.getByLabel(/password/i).fill(password);
      await page.getByRole("button", { name: /^sign in$/i }).click();
    }
    await page.getByRole("heading", { name: /Hello, App Audit/ }).waitFor();
    await page.getByText("API online · database connected").waitFor();
    check(true, "signed in; the stage shows API health");
    await axe(page, "shell");
    await shot(page, `shell-${scheme}-${width}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 0, `no horizontal overflow (${overflow}px)`);

    if (width < 700) {
      const toggle = page.getByRole("button", { name: "Conversations", exact: true });
      await toggle.click();
      check((await toggle.getAttribute("aria-expanded")) === "true", "phone drawer opens");
      await page.keyboard.press("Escape");
      check((await toggle.getAttribute("aria-expanded")) === "false", "Escape closes the drawer");
    }

    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
    await page.getByRole("tab", { name: "Providers" }).waitFor();

    // Providers (S06): add, test, delete. The key must never be rendered.
    await page.getByRole("button", { name: "Add connection" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Add a connection" });
    await dialog.getByLabel("Name").fill(`Audit ${scheme}`);
    await dialog.getByLabel("API key").fill(FAKE_KEY);
    await axe(page, "add-connection dialog");
    await shot(page, `providers-dialog-${scheme}-${width}`);
    await dialog.getByRole("button", { name: "Save" }).click();
    await page.getByRole("heading", { name: `Audit ${scheme}` }).waitFor();
    check(await page.getByText("key sk-…zzzz").isVisible(), "the connection shows only the masked key");
    check(!(await page.content()).includes("NOTAREALKEY"), "the key never appears in the page");
    await page.getByRole("button", { name: `Test Audit ${scheme}` }).click();
    const status = page.getByText(/Key rejected|Unreachable|Provider error|Connected/);
    await status.waitFor();
    check(
      !/Connected/.test(await status.textContent()),
      `a fake key does not test as connected (${await status.textContent()})`,
    );
    // S08: the default model. A fake key cannot list models, so the picker reports that and a hand-typed id works.
    await page.getByLabel("Connection", { exact: true }).selectOption({ label: `Audit ${scheme} (OpenAI)` });
    // Against a deployment this waits on the provider's real API, which can take longer than 15 s.
    await page.getByText(/Could not refresh the model list/).waitFor({ timeout: 45_000 });
    check(true, "the model picker reports that a fake key cannot list models");
    await page.getByLabel("Or enter a model id").fill("gpt-audit-model");
    await page.getByRole("button", { name: "Use this model" }).click();
    await page.getByText(`New conversations use gpt-audit-model on Audit ${scheme}.`).waitFor();
    check(true, "a hand-typed default model is saved");
    await axe(page, "providers with a connection");
    await shot(page, `providers-${scheme}-${width}`);
    await page.getByRole("button", { name: `Delete Audit ${scheme}` }).click();
    await page
      .getByRole("dialog", { name: `Delete Audit ${scheme}?` })
      .getByRole("button", { name: "Delete" })
      .click();
    await page.getByText("No providers connected").waitFor();
    check(true, "the connection is deleted");

    if (scheme === "light") {
      // S07: other presets adapt the form; Anthropic's real API rejects a fake key; the SSRF guard speaks up.
      await page.getByRole("button", { name: "Add connection" }).first().click();
      const add = page.getByRole("dialog", { name: "Add a connection" });
      await add.getByLabel("Provider").selectOption("anthropic");
      await add.getByLabel("API key").fill("sk-ant-audit-NOTAREALKEY-zzzz");
      await add.getByRole("button", { name: "Save" }).click();
      await page.getByRole("button", { name: "Test Anthropic" }).click();
      const anth = page.getByText(/Key rejected|Unreachable|Provider error|Connected/);
      await anth.waitFor();
      check(
        /Key rejected/.test(await anth.textContent()),
        `Anthropic rejects a fake key (${await anth.textContent()})`,
      );
      // S10: a chat turn through the real Anthropic Messages endpoint maps the 401 to a friendly error.
      await page.getByLabel("Connection", { exact: true }).selectOption({ label: "Anthropic (Anthropic)" });
      await page.getByLabel("Or enter a model id").fill("claude-sonnet-4-5");
      await page.getByRole("button", { name: "Use this model" }).click();
      await page.getByText("New conversations use claude-sonnet-4-5 on Anthropic.").waitFor();
      await page.getByRole("banner").getByRole("link", { name: "Jarvis" }).click();
      await page.getByLabel("Message Jarvis").fill("Hello there");
      await page.keyboard.press("Enter");
      const chatAlert = page.getByRole("alert").filter({ hasText: "rejected your API key" });
      await chatAlert.waitFor();
      check(
        await chatAlert.getByRole("link", { name: "Open provider settings" }).isVisible(),
        "an Anthropic chat with a fake key shows a friendly error and a settings link",
      );
      await chatAlert.getByRole("link", { name: "Open provider settings" }).click();
      await page.getByRole("tab", { name: "Providers" }).waitFor();
      await page.getByRole("button", { name: "Delete Anthropic" }).click();
      await page.getByRole("dialog", { name: "Delete Anthropic?" }).getByRole("button", { name: "Delete" }).click();
      await page.getByText("No providers connected").waitFor();

      await page.getByRole("button", { name: "Add connection" }).first().click();
      await add.getByLabel("Provider").selectOption("custom");
      await add.getByLabel("Base URL").fill("https://169.254.169.254/latest");
      await add.getByLabel("Extra headers (optional)").fill("X-Audit: 1");
      await axe(page, "custom-provider dialog");
      expect400 = true;
      await add.getByRole("button", { name: "Save" }).click();
      await add.getByText(/can never be used|cannot be reached from the server/).waitFor();
      expect400 = false;
      check(true, "the server refuses a metadata-address base URL with a message on the field");
      await shot(page, `providers-ssrf-${scheme}-${width}`);
      await add.getByRole("button", { name: "Close" }).click();
    }

    if (fake && scheme === "light") {
      // S09: a real streamed chat through the Worker, and Stop cancelling the provider request.
      await page.getByRole("button", { name: "Add connection" }).first().click();
      const add = page.getByRole("dialog", { name: "Add a connection" });
      await add.getByLabel("Provider").selectOption("custom");
      await add.getByLabel("Name").fill("Fake local");
      await add.getByLabel("Base URL").fill("http://127.0.0.1:5199/v1");
      await add.getByRole("button", { name: "Save" }).click();
      await page.getByRole("heading", { name: "Fake local" }).waitFor();
      await page
        .getByLabel("Connection", { exact: true })
        .selectOption({ label: "Fake local (Custom (OpenAI-compatible))" });
      await page.getByRole("radio", { name: /^fake-model-large/ }).check();
      await page.getByText("New conversations use fake-model-large on Fake local.").waitFor();
      check(true, "the model list is fetched from the provider and a default is picked");

      await page.getByRole("banner").getByRole("link", { name: "Jarvis" }).click();
      await page.getByText("Ask me anything. Using fake-model-large.").waitFor();
      await page.getByLabel("Message Jarvis").fill("Hi there");
      await page.keyboard.press("Enter");
      const convo = page.getByRole("list", { name: "Conversation" });
      await convo.getByText(/Hello from the fake provider\. You said: "Hi there"/).waitFor();
      check((await convo.locator("strong").first().textContent()) === "fake", "the streamed reply renders Markdown");
      await page.getByText(/fake-model-large · Fake local · first token \d+ ms/).waitFor();
      check(true, "the reply shows the model and time to first token");
      await axe(page, "conversation");
      await shot(page, `chat-${scheme}-${width}`);

      const closedBefore = fake.state.closedEarly;
      await page.getByLabel("Message Jarvis").fill("Tell me something slow");
      await page.keyboard.press("Enter");
      await convo.getByText(/word2/).waitFor();
      await page.getByRole("button", { name: "Stop" }).click();
      await convo.getByText("Stopped.").waitFor();
      const partial = await convo.locator("li").last().textContent();
      check(!partial.includes("word39"), "Stop keeps the partial reply");
      await new Promise((r) => setTimeout(r, 1500));
      check(fake.state.closedEarly > closedBefore, "Stop closed the provider's stream (abort reached the provider)");

      // S11: the conversation is saved, listed, reloadable, renamable and deletable.
      check(
        /\/c\/[^/]+$/.test(new URL(page.url()).pathname),
        "the first reply gave the conversation an address (/c/:id)",
      );
      const history = page.getByRole("list", { name: "Conversation history" });
      const current = history.getByRole("link", { name: "Hi there" });
      await current.waitFor();
      check(
        (await current.getAttribute("aria-current")) === "page",
        "the sidebar lists the conversation as the open one",
      );
      await page.reload({ waitUntil: "networkidle" });
      await convo.getByText(/Hello from the fake provider\. You said: "Hi there"/).waitFor();
      await convo.getByText("Stopped.").waitFor();
      check(
        (await convo.getByText("Tell me something slow").count()) === 1,
        "after a reload both turns are back, the stopped reply still marked as stopped",
      );
      await page.getByLabel("Message Jarvis").fill("One more");
      await page.keyboard.press("Enter");
      await convo.getByText(/You said: "One more"/).waitFor();
      check(
        (await convo.getByRole("heading", { name: "Jarvis replied" }).count()) === 3,
        "a third turn continues the same conversation",
      );
      await page.getByRole("searchbox", { name: "Search conversations" }).fill("slow");
      await page.waitForFunction(
        () => document.querySelectorAll('[aria-label="Conversation history"] > li').length === 1,
        null,
        { timeout: 10_000 },
      );
      check(
        (await history.getByRole("link", { name: "Hi there" }).count()) === 1,
        "search finds the conversation by its message text (and not the other one)",
      );
      await page.getByRole("searchbox", { name: "Search conversations" }).fill("");
      await rowAction(page, "Hi there", "Rename");
      const renameDialog = page.getByRole("dialog", { name: "Rename conversation" });
      await renameDialog.getByLabel("Title").fill("Audit chat");
      await renameDialog.getByRole("button", { name: "Save" }).click();
      await history.getByRole("link", { name: "Audit chat" }).waitFor();
      check(true, "renames a conversation");
      await axe(page, "conversation with history");
      await shot(page, `history-${scheme}-${width}`);
      await page.getByRole("link", { name: "New conversation" }).click();
      await page.getByText("Ask me anything. Using fake-model-large.").waitFor();
      await history.getByRole("link", { name: "Audit chat" }).click();
      await convo.getByText(/You said: "One more"/).waitFor();
      check(true, "New conversation clears the stage and the history link reopens the old one");
      await rowAction(page, "Audit chat", "Delete");
      await page.getByRole("dialog", { name: "Delete conversation?" }).getByRole("button", { name: "Delete" }).click();
      await page.getByText("Ask me anything. Using fake-model-large.").waitFor();
      check(
        new URL(page.url()).pathname === "/" && (await history.getByRole("link", { name: "Audit chat" }).count()) === 0,
        "deleting the open conversation removes it and returns to a new one",
      );
      // S44: an image and a text file picked in the composer show as chips, reach the model (the image as a data
      // URL, the file fenced as untrusted), and show in the transcript, the image served only to its owner.
      const png = tinyPng();
      await page.locator('input[type="file"]').setInputFiles([
        { name: "dot.png", mimeType: "image/png", buffer: png },
        { name: "plan.md", mimeType: "text/markdown", buffer: Buffer.from("# Plan\nShip v0.2.0.") },
      ]);
      const tray = page.getByRole("list", { name: "Attachments" });
      await tray.getByText("plan.md").waitFor();
      check(
        (await tray.getByText("dot.png").count()) === 1,
        "a picked image and text file show as chips in the composer",
      );
      await axe(page, "composer with attachments");
      await page.getByLabel("Message Jarvis").fill("What are these?");
      await page.keyboard.press("Enter");
      await convo.getByText("I see 1 image and a fenced file.").waitFor({ timeout: 15_000 });
      check(true, "the image reaches the model as a data URL and the file fenced as untrusted");
      const thumb = convo.getByRole("img", { name: "dot.png" });
      await thumb.waitFor();
      await page.reload();
      await convo.getByRole("img", { name: "dot.png" }).waitFor();
      const served = await page.evaluate(async () => {
        const img = document.querySelector('img[alt="dot.png"]');
        await img.decode().catch(() => {});
        const res = await fetch(img.getAttribute("src"));
        return { width: img.naturalWidth, type: res.headers.get("content-type"), src: img.getAttribute("src") };
      });
      check(
        served.width === 2 && served.type === "image/png" && served.src.startsWith("/api/attachments/"),
        `after a reload the thumbnail comes from the owner's attachment (${JSON.stringify(served)})`,
      );
      check(
        (await convo.getByRole("link", { name: "plan.md" }).getAttribute("href"))?.startsWith("/api/attachments/"),
        "the text file links to its download",
      );
      await axe(page, "conversation with attachments");
      await shot(page, `attachments-${scheme}-${width}`);
      await rowAction(page, "What are these", "Delete");
      await page.getByRole("dialog", { name: "Delete conversation?" }).getByRole("button", { name: "Delete" }).click();
      await page.getByText("Ask me anything. Using fake-model-large.").waitFor();
      const gone = (await page.context().request.get(new URL(served.src, page.url()).href)).status();
      check(gone === 404, `deleting the conversation deletes its attachments (${gone})`);
      // S45: a short automatic title from the first exchange, pinning that survives a reload, search results
      // with the match marked that open at the message, exports, and search from the command palette.
      await page.getByLabel("Message Jarvis").fill("Hey Jarvis, could you please summarise the launch plan?");
      await page.keyboard.press("Enter");
      await convo.getByText(/You said: "Hey Jarvis, could you please summarise/).waitFor();
      const titled = history.getByRole("link", { name: "Summarise the launch plan" });
      await titled.waitFor();
      check(true, "the first exchange gives the conversation a short automatic title");
      await rowAction(page, "Summarise the launch plan", "Pin");
      const pinnedList = page.getByRole("list", { name: "Pinned conversations" });
      await pinnedList.getByRole("link", { name: "Summarise the launch plan" }).waitFor();
      await page.reload({ waitUntil: "networkidle" });
      await pinnedList.getByRole("link", { name: "Summarise the launch plan" }).waitFor();
      check(true, "a pinned conversation sits in its own group at the top and stays pinned after a reload");
      await page.getByRole("button", { name: "Actions for “Summarise the launch plan”" }).click();
      const mdHref = await page
        .getByRole("link", { name: "Export “Summarise the launch plan” as Markdown" })
        .getAttribute("href");
      const md = await page.context().request.get(new URL(mdHref, page.url()).href);
      const mdText = await md.text();
      check(
        md.status() === 200 &&
          md.headers()["content-disposition"] === 'attachment; filename="summarise-the-launch-plan.md"' &&
          mdText.startsWith("# Summarise the launch plan\n") &&
          mdText.includes("## Jarvis · "),
        `exports the conversation as a Markdown download (${md.status()} ${md.headers()["content-disposition"]})`,
      );
      const jsonHref = await page
        .getByRole("link", { name: "Export “Summarise the launch plan” as JSON" })
        .getAttribute("href");
      const exportedJson = await (await page.context().request.get(new URL(jsonHref, page.url()).href)).json();
      check(
        exportedJson.title === "Summarise the launch plan" && exportedJson.messages.length === 2,
        "exports the conversation as JSON",
      );
      await axe(page, "conversation actions");
      await page.getByRole("button", { name: "Actions for “Summarise the launch plan”" }).click();
      await page.getByRole("link", { name: "New conversation" }).click();
      await page.getByText("Ask me anything. Using fake-model-large.").waitFor();
      await page.keyboard.press("Control+k");
      const palette = page.getByRole("dialog", { name: "Commands" });
      await palette.getByRole("combobox", { name: "Search commands" }).fill("search conv");
      await page.keyboard.press("Enter");
      const searchBox = page.getByRole("searchbox", { name: "Search conversations" });
      await page.waitForFunction(() => document.activeElement?.matches("input[data-conversation-search]"));
      check(true, "Search conversations in the command palette puts focus in the conversation search");
      await searchBox.fill("launch");
      const result = history.getByRole("link", { name: /Summarise the launch plan/ });
      await result.locator("mark").waitFor();
      check(
        (await result.locator("mark").first().textContent())?.toLowerCase() === "launch",
        "a search result shows the matching words, marked",
      );
      await axe(page, "search results");
      await shot(page, `library-${scheme}-${width}`);
      await result.click();
      await page.locator("li[data-found]").waitFor();
      check(
        new URL(page.url()).searchParams.has("m") &&
          (await page.evaluate(() => document.activeElement?.hasAttribute("data-found"))),
        "opening a result scrolls to the matching message, marks it and moves focus there",
      );
      await searchBox.fill("");
      await rowAction(page, "Summarise the launch plan", "Delete");
      await page.getByRole("dialog", { name: "Delete conversation?" }).getByRole("button", { name: "Delete" }).click();
      await page.getByText("Ask me anything. Using fake-model-large.").waitFor();
      // S46: regenerate keeps versions (from another model too) that can be switched and survive a reload; an
      // edit replaces later turns after a confirmation; the shortcuts work; usage records each version's model.
      // Exactly "Conversation": the sidebar's "Conversation history" list also shows titles.
      const thread = page.getByRole("list", { name: "Conversation", exact: true });
      await page.getByLabel("Message Jarvis").fill("Compare versions please");
      await page.keyboard.press("Enter");
      await convo.getByText("Answer from fake-model-large.").waitFor();
      await convo.getByRole("button", { name: "Regenerate" }).last().click();
      const versionsGroup = convo.getByRole("group", { name: "Versions of this reply" });
      await versionsGroup.getByText("2 of 2").waitFor();
      check(true, "Regenerate keeps the earlier reply as a version (2 of 2)");
      await convo.getByRole("button", { name: "Another model…" }).last().click();
      const regenDialog = page.getByRole("dialog", { name: "Regenerate with…" });
      await regenDialog.getByLabel("Connection").selectOption({ label: "Fake local" });
      await regenDialog.getByLabel("Model").fill("fake-model");
      await axe(page, "regenerate with another model");
      await regenDialog.getByRole("button", { name: "Regenerate" }).click();
      await convo.getByText("Answer from fake-model.").waitFor();
      await versionsGroup.getByText("3 of 3").waitFor();
      check(true, "regenerating with another model adds a third version from that model");
      await versionsGroup.getByRole("button", { name: "Previous version" }).click();
      await convo.getByText("Answer from fake-model-large.").waitFor();
      await page.reload({ waitUntil: "networkidle" });
      await convo.getByText("Answer from fake-model-large.").waitFor();
      check(
        (await versionsGroup.textContent())?.includes("2 of 3") &&
          (await convo.getByText("Answer from fake-model.").count()) === 0,
        "switching versions shows the chosen one, and it is still shown after a reload",
      );
      await page.getByLabel("Message Jarvis").fill("A second question about versions");
      await page.keyboard.press("Enter");
      await convo.getByRole("heading", { name: "Jarvis replied" }).nth(1).waitFor();
      await convo.getByText("Answer from fake-model-large.").nth(1).waitFor();
      await convo.getByRole("button", { name: "Edit “Compare versions please”" }).click();
      const editBox = convo.getByRole("textbox", { name: "Edit your message" });
      await editBox.fill("Compare edited versions");
      await axe(page, "editing a message");
      await page.keyboard.press("Enter");
      const replaceDialog = page.getByRole("dialog", { name: "Replace the later messages?" });
      await replaceDialog.getByText("removes the 2 messages after it").waitFor();
      await replaceDialog.getByRole("button", { name: "Replace them" }).click();
      await thread.getByText("Compare edited versions").waitFor();
      await convo.getByText("Answer from fake-model-large.").waitFor();
      await page.reload({ waitUntil: "networkidle" });
      await thread.getByText("Compare edited versions").waitFor();
      check(
        (await thread.getByText("A second question about versions").count()) === 0 &&
          (await convo.getByRole("heading", { name: "Jarvis replied" }).count()) === 1 &&
          (await convo.getByRole("group", { name: "Versions of this reply" }).count()) === 0,
        "an edit asks first, then replaces the message and every turn after it, versions included",
      );
      await page.keyboard.press("Alt+r");
      await versionsGroup.getByText("2 of 2").waitFor();
      await page.keyboard.press("Alt+BracketLeft");
      await versionsGroup.getByText("1 of 2").waitFor();
      await page.keyboard.press("Alt+e");
      await editBox.waitFor();
      await page.keyboard.press("Escape");
      check(true, "Alt+R regenerates, Alt+[ goes to the previous version and Alt+E edits the last message");
      await axe(page, "reply with versions");
      await shot(page, `versions-${scheme}-${width}`);
      const usageCsv = await (
        await page.context().request.get(new URL("/api/usage/export?days=7", page.url()).href)
      ).text();
      const usageRows = usageCsv.trimEnd().split("\r\n");
      check(
        usageRows.some((r) => r.includes(",fake-model,") && r.endsWith(",regenerate")) &&
          usageRows.filter((r) => r.endsWith(",regenerate")).length >= 3 &&
          usageRows.some((r) => r.endsWith(",edit")),
        "usage records each regenerated version's model and the edit",
      );
      await rowAction(page, "Compare edited versions", "Delete");
      await page.getByRole("dialog", { name: "Delete conversation?" }).getByRole("button", { name: "Delete" }).click();
      await page.getByText("Ask me anything. Using fake-model-large.").waitFor();
      // S36: rich Markdown streams in and is drawn properly: code blocks with a language and Copy, tables that
      // scroll inside their own region, task lists, footnotes, and nothing wider than the screen.
      await page.getByLabel("Message Jarvis").fill("Show me the showcase");
      await page.keyboard.press("Enter");
      const rich = convo.locator(".md").last();
      await rich.locator(".footnotes").waitFor();
      check(
        (await rich.locator(".code-lang").allTextContents()).join(",").startsWith("TypeScript,Python,Diff"),
        "code blocks show their language",
      );
      // S37: each block is highlighted once its fence closes, in the theme's token colours, and long blocks
      // are numbered with a wrap toggle.
      await page.waitForFunction(() => document.querySelectorAll(".code-block[data-highlighted]").length >= 3, null, {
        timeout: 15_000,
      });
      const syntax = await rich.evaluate((el) => {
        const keyword = el.querySelector('.code-block span[style*="--shiki-token-keyword"]');
        const ins = el.querySelector('.code-block span[style*="--shiki-token-inserted"]');
        const text = getComputedStyle(el).color;
        return {
          keyword: keyword?.textContent,
          keywordColour: keyword && getComputedStyle(keyword).color,
          insertedColour: ins && getComputedStyle(ins).color,
          text,
        };
      });
      check(
        syntax.keyword === "export" &&
          syntax.keywordColour &&
          syntax.keywordColour !== syntax.text &&
          syntax.insertedColour &&
          syntax.insertedColour !== syntax.text,
        `code is highlighted in the theme's colours (${JSON.stringify(syntax)})`,
      );
      const diffBlock = rich.locator(".code-block").filter({ hasText: "config.toml" });
      check(
        (await diffBlock.locator("pre.numbered").count()) === 1 &&
          (await diffBlock.getByRole("button", { name: "Wrap" }).getAttribute("aria-pressed")) === "false",
        "a long block has line numbers and a wrap toggle",
      );
      await rich.getByRole("button", { name: "Copy TypeScript code" }).click();
      await page.waitForFunction(() =>
        [...document.querySelectorAll(".code-copy")].some((b) => b.textContent === "Copied"),
      );
      const copiedText = await page.evaluate(() => navigator.clipboard.readText());
      check(
        copiedText.startsWith("export function add("),
        "a code block's Copy button copies just its code and says so",
      );
      check(
        (await rich.getByRole("region", { name: /^Table: Language, Typed/ }).getAttribute("tabindex")) === "0" &&
          (await rich.locator("table th").count()) === 3,
        "the table is drawn in a focusable scrolling region",
      );
      check(
        (await rich.locator('input[type="checkbox"][disabled]').count()) === 2 &&
          (await rich.locator("h2").textContent()) === "Showcase" &&
          (await rich.locator(".fn-ref").textContent()) === "[1]" &&
          (await rich.locator("del").count()) === 1,
        "headings, task lists, footnotes and strikethrough render",
      );
      check(
        (await rich.evaluate((el) => {
          const style = (sel) => getComputedStyle(el.querySelector(sel)).listStyleType;
          return `${style("ol")} ${style("ol ul")}`;
        })) === "decimal circle",
        "numbered and bulleted lists show their markers",
      );
      const richOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(richOverflow <= 0, `wide tables and code scroll inside the reply, not the page (${richOverflow}px)`);
      await axe(page, "rich reply");
      await shot(page, `rich-reply-${scheme}-${width}`);
      // S39: maths drawn by KaTeX (prices left alone) and a labelled callout.
      await rich.locator(".math-display[data-math=drawn] .katex-display").waitFor();
      check(
        (await rich.locator("[data-math=drawn]").count()) === 2 &&
          (await rich.getByText(/a coffee costs \$3 or \$4\./).count()) === 1,
        "inline and display maths are drawn, and prices stay as text",
      );
      const callout = rich.getByRole("note", { name: "Warning" });
      check(
        (await callout.locator(".callout-title").textContent())?.includes("Warning") &&
          (await callout.textContent())?.includes("Back up your data first."),
        "a [!WARNING] alert is a callout with a text label",
      );
      // S38: the reply's Mermaid block is drawn in place as a labelled diagram.
      const flow = rich.getByRole("img", { name: "Flowchart with Ask, Tools?, Run tool" });
      await flow.waitFor();
      check(
        (await flow.locator("svg").count()) === 1 && (await flow.getAttribute("tabindex")) === "0",
        "a Mermaid block is drawn as a diagram with a text alternative",
      );
      // S47: the tour's view of a drawn reply: highlighted code, the diagram and the maths together.
      // S47: a small flowchart a little wider than the column is shrunk to fit rather than scrolling.
      if (width >= 1280)
        check(
          await flow.evaluate((el) => el.hasAttribute("data-fit") && el.scrollWidth <= el.clientWidth),
          "a diagram a little wider than the column is shrunk to fit, with no sideways scroll",
        );
      await rich.evaluate((el) => {
        let box = el.parentElement;
        while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
        if (box) box.scrollTop = box.scrollHeight;
      });
      await page.waitForTimeout(300);
      await shot(page, `rich-drawn-${scheme}-${width}`);
      // S41: read aloud, the showcase sounds like a person talking: notes for its table, code, diagram and
      // formula, short maths read out, and no Markdown, TeX or code.
      const before = await page.evaluate(() => {
        window.__speech.setDuration(20);
        return window.__speech.said().length;
      });
      // S47: recorded for the site as the spoken-code demo, with what was actually said as its transcript.
      // Each sentence takes 600 ms here (20 ms otherwise), so the highlight can be followed in the clip.
      const codeClip = scheme === "light" && demosDir ? await startClip(page) : null;
      if (codeClip) await page.evaluate(() => window.__speech.setDuration(600));
      await rich
        .locator("xpath=ancestor::*[.//button[normalize-space()='Read aloud']][1]")
        .getByRole("button", { name: "Read aloud" })
        .click();
      await page.waitForFunction(
        (n) => window.__speech.said().slice(n).join(" ").includes("Back up your data first"),
        before,
        {
          timeout: 30_000,
        },
      );
      const read = await page.evaluate((n) => window.__speech.said().slice(n).join(" "), before);
      check(
        /a table on screen with two rows comparing typed/i.test(read) &&
          /three snippets/i.test(read) &&
          /flowchart on screen/i.test(read) &&
          /pi r squared/.test(read) &&
          /formula/.test(read) &&
          !/```|\$\$|\\int|\||print\(|\[\^/.test(read),
        `read aloud, the showcase gets notes for its table, code, diagram and formula, and no symbols (${read.slice(0, 400)})`,
      );
      await convo.getByRole("button", { name: "Stop reading" }).waitFor({ state: "detached", timeout: 30_000 });
      await page.waitForTimeout(1_000);
      await stopClip(codeClip, "spoken-code", {
        title: "Read aloud: a reply with code, a table and a diagram",
        summary:
          "Jarvis reads a rich reply aloud. Instead of spelling out symbols, it says what is on screen: a note for the table, the code snippets, the diagram and the formula, with short maths read out, while each sentence is highlighted.",
        transcript: [
          { who: "You (typed)", text: "Show me the showcase" },
          { who: "Jarvis (spoken)", text: read },
        ],
      });
      // Once it has finished: back to the usual length, and a fresh log for the voice checks that follow.
      await page.evaluate(() => {
        window.__speech.setDuration(4000);
        window.__speech.clear();
      });
      await rowAction(page, "Show me the showcase", "Delete");
      await page.getByRole("dialog", { name: "Delete conversation?" }).getByRole("button", { name: "Delete" }).click();
      await page.getByText("Ask me anything. Using fake-model-large.").waitFor();
      // S38: every kind of diagram draws in real Chrome, and an invalid one falls back to its source.
      await page.getByLabel("Message Jarvis").fill("Show me the diagrams");
      await page.keyboard.press("Enter");
      const diagrams = convo.locator(".md").last();
      await diagrams.getByText("Couldn't draw this diagram, so here's its source.").waitFor({ timeout: 30_000 });
      await page.waitForFunction(() => document.querySelectorAll(".diagram svg").length >= 7, null, {
        timeout: 30_000,
      });
      const drawnKinds = await diagrams.evaluate((el) =>
        [...el.querySelectorAll(".diagram")].map((d) => {
          const svg = d.querySelector("svg");
          const box = svg?.getBoundingClientRect();
          return {
            label: d.parentElement?.getAttribute("aria-label"),
            text: [...(svg?.querySelectorAll("text") ?? [])]
              .map((t) => t.textContent)
              .join(" ")
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 30),
            size: box ? Math.round(box.width * box.height) : 0,
            scripts: d.querySelectorAll("script, foreignObject").length,
          };
        }),
      );
      const kinds = drawnKinds.map((d) => d.label?.split(/[: ]with |: /)[0]);
      check(
        [
          "Flowchart",
          "Sequence diagram",
          "Class diagram",
          "State diagram",
          "Entity relationship diagram",
          "Gantt chart",
          "Pie chart",
        ].every((k) => kinds.some((x) => x?.startsWith(k))),
        `flowchart, sequence, class, state, ER, Gantt and pie diagrams all draw (${kinds.join(", ")})`,
      );
      check(
        drawnKinds.every((d) => d.size > 2000 && d.text.length > 0 && d.scripts === 0),
        `each diagram has visible size and text, and no scripts or HTML (${JSON.stringify(drawnKinds.map((d) => [d.size, d.text]))})`,
      );
      check(
        (await diagrams.locator(".diagram-failed pre code").textContent()).includes("Broken"),
        "an invalid diagram shows its source with a short note",
      );
      const diagramsOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(diagramsOverflow <= 0, `wide diagrams scroll inside the reply (${diagramsOverflow}px)`);
      await axe(page, "diagrams");
      await shot(page, `diagrams-${scheme}-${width}`);
      await rowAction(page, "Show me the diagrams", "Delete");
      await page.getByRole("dialog", { name: "Delete conversation?" }).getByRole("button", { name: "Delete" }).click();
      await page.getByText("Ask me anything. Using fake-model-large.").waitFor();
      // S13: push-to-talk with the talk button, then with the Space bar, then with auto-send off.
      const mic = page.getByRole("button", { name: "Hold to talk" });
      const at = await mic.boundingBox();
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await page.mouse.down();
      await page.getByText("Listening. Let go to send.").waitFor();
      check((await mic.getAttribute("aria-pressed")) === "true", "holding the talk button opens the microphone");
      await page.getByText("what is").waitFor();
      check(true, "interim words show while listening");
      check((await page.evaluate(() => window.__voice.liveTracks())) > 0, "the real (fake-device) microphone is live");
      await page.waitForFunction(() => {
        const t = document.querySelector(".mic-level")?.style.transform ?? "";
        return Number(t.match(/scaleX\(([\d.]+)\)/)?.[1] ?? 0) > 0.08;
      });
      check(true, "the level meter moves with the input");
      check(
        (await page.locator('.voice-orb[data-phase="listening"]').count()) === 1,
        "the orb shows Jarvis is listening",
      );
      await axe(page, "listening");
      await shot(page, `voice-listening-${scheme}-${width}`);
      const typedSystem = fake.state.last.system;
      await page.mouse.up();
      await convo.getByText(/You said: "What is the time\?"/).waitFor();
      check(true, "letting go sends the transcript and Jarvis replies");
      // S40: a reply that will be read aloud is written for the ear; a typed turn's instructions are unchanged.
      check(
        /spoken aloud/.test(fake.state.last.system) && !/spoken aloud/.test(typedSystem),
        "a spoken turn asks for a reply written for the ear, and a typed one doesn't",
      );
      await convo.getByRole("button", { name: "Stop reading" }).waitFor();
      const said = await page.evaluate(() => window.__speech.said().join(" "));
      check(
        /Hello from the fake provider/.test(said) && !/\*\*/.test(said),
        "after a spoken question the reply is read aloud, without Markdown symbols",
      );
      // S17: spoken a sentence at a time, the current one highlighted, time to first audio shown.
      check(
        (await page.evaluate(() => window.__speech.said()[0])) === "Hello from the fake provider.",
        "the reply is spoken sentence by sentence",
      );
      const highlighted = await page.evaluate(() => {
        const h = CSS.highlights?.get("jarvis-spoken");
        return h ? [...h][0]?.toString() : null;
      });
      check(
        highlighted === "Hello from the fake provider",
        `the sentence being spoken is highlighted (${highlighted})`,
      );
      await convo.getByText(/first audio \d+ ms/).waitFor();
      check(true, "time to first audio is shown with the reply");
      await page.waitForFunction(() => window.__voice.liveTracks() === 0);
      check(true, "the microphone is released after letting go");

      // S42: "say that again" is carried out on the device: the reply is read again and nothing goes to the model.
      await page.getByRole("button", { name: "Send" }).waitFor();
      const saidBefore = await page.evaluate(() => window.__speech.said().length);
      await page.evaluate(() => {
        window.__voice.nextPhrase = "Say that again";
      });
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await page.mouse.down();
      await page.getByText("Listening. Let go to send.").waitFor();
      await page.mouse.up();
      await page.waitForFunction(
        (n) => window.__speech.said().slice(n).includes("Hello from the fake provider."),
        saidBefore,
        { timeout: 15_000 },
      );
      await page.evaluate(() => {
        window.__voice.nextPhrase = undefined;
      });
      check(
        (await convo.getByText(/You said: "Say that again"/).count()) === 0,
        "a spoken 'say that again' reads the reply again on the device, without asking the model",
      );
      await page.waitForFunction(() => window.__voice.liveTracks() === 0);

      // The microphone is off while a reply streams; wait for the reply to finish.
      await page.getByRole("button", { name: "Send" }).waitFor();
      await page.evaluate(() => document.activeElement?.blur());
      const cancelsBefore = await page.evaluate(() => window.__speech.cancels());
      await page.keyboard.down("Space");
      await page.getByText("Listening. Let go to send.").waitFor();
      check(
        (await page.evaluate(() => window.__speech.cancels())) > cancelsBefore &&
          (await convo.getByRole("button", { name: "Stop reading" }).count()) === 0,
        "starting to talk stops the reply being read (barge-in)",
      );
      await page.keyboard.up("Space");
      await convo.getByText(/You said: "Spoken with the space bar"/).waitFor();

      // S18: the orb and captions follow the turn; reduced motion stills the orb; Escape stops Jarvis speaking.
      await page.locator('.voice-status[data-phase="speaking"]').waitFor();
      check(
        (await page.locator(".voice-caption", { hasText: /^You: Spoken with the space bar$/ }).count()) === 1 &&
          (await page.locator(".voice-caption", { hasText: /^Jarvis: / }).count()) === 1,
        "captions show both sides while Jarvis speaks",
      );
      await axe(page, "speaking");
      await shot(page, `voice-speaking-${scheme}-${width}`);
      await page.emulateMedia({ reducedMotion: "reduce" });
      check(
        (await page.locator(".voice-orb").evaluate((el) => getComputedStyle(el).transform)) === "none",
        "with reduced motion the orb doesn't move",
      );
      await page.emulateMedia({ reducedMotion: null });
      const cancelsAtEscape = await page.evaluate(() => window.__speech.cancels());
      await page.keyboard.press("Escape");
      await page.locator('.voice-status[data-phase="idle"]').waitFor({ state: "attached" });
      check(
        (await page.evaluate(() => window.__speech.cancels())) > cancelsAtEscape,
        "Escape stops Jarvis speaking and the orb goes back to rest",
      );
      check(true, "holding the Space bar talks too");

      await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
      await page.getByRole("tab", { name: "Voice" }).click();
      check(
        await page
          .getByRole("group", { name: "Speech-to-text" })
          .getByRole("radio", { name: /This browser/ })
          .isChecked(),
        "Voice settings start on this browser's recognition",
      );
      const autoSend = page.getByRole("checkbox", { name: /Send what I say as soon as I let go/ });
      await autoSend.uncheck();
      await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");
      await page.getByRole("combobox", { name: "Voice" }).selectOption("audit-uk");
      await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");
      await page.getByRole("button", { name: "Preview voice" }).click();
      await page.getByRole("button", { name: "Stop preview" }).waitFor();
      check(
        (await page.evaluate(() => window.__speech.said().at(-1))).includes("This is how I'll sound"),
        "the voice preview speaks a sample with the chosen voice",
      );
      await page.getByRole("button", { name: "Stop preview" }).click();
      await axe(page, "voice settings");
      await shot(page, `voice-settings-${scheme}-${width}`);
      await page.getByRole("banner").getByRole("link", { name: "Jarvis" }).click();
      await page.getByText("Ask me anything. Using fake-model-large.").waitFor();
      await mic.hover();
      await page.mouse.down();
      await page.getByText("Listening. Let go to finish.").waitFor();
      await page.mouse.up();
      await page.waitForFunction(() => document.querySelector("textarea")?.value === "Leave this for editing");
      check(
        (await page.getByRole("list", { name: "Conversation", exact: true }).count()) === 0,
        "with auto-send off the transcript waits in the box",
      );
      await page.getByLabel("Message Jarvis").fill("");
      await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
      await page.getByRole("tab", { name: "Voice" }).click();
      await autoSend.check();
      await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");

      if (workersAi) {
        // S14: server speech-to-text. The page records with the real MediaRecorder and uploads the audio.
        const sttGroup = page.getByRole("group", { name: "Speech-to-text" });
        const ttsGroup = page.getByRole("group", { name: "Voice engine" });
        await sttGroup.getByRole("radio", { name: /Workers AI/ }).check();
        await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");
        await page.getByLabel("Language you speak").selectOption("en-GB");
        await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");
        await axe(page, "voice settings with a server engine");
        const uploads = [];
        await page.route("**/api/stt", async (route) => {
          const req = route.request();
          uploads.push({ type: req.headers()["content-type"], bytes: req.postDataBuffer()?.length ?? 0 });
          await route.fulfill({
            json: { text: "Transcribed on the server", language: "en", durationSec: 1.2, engine: "workers-ai" },
          });
        });
        await page.getByRole("banner").getByRole("link", { name: "Jarvis" }).click();
        await page.getByText("Ask me anything. Using fake-model-large.").waitFor();
        await mic.hover();
        await page.mouse.down();
        await page.getByText("Listening. Let go to send.").waitFor();
        await page.waitForTimeout(600);
        await page.mouse.up();
        await convo.getByText(/You said: "Transcribed on the server"/).waitFor();
        check(
          uploads.length === 1 && /^audio\//.test(uploads[0].type) && uploads[0].bytes > 0,
          `the server engine uploads the recording (${uploads[0]?.type}, ${uploads[0]?.bytes} bytes) and sends the transcript`,
        );
        await page.unroute("**/api/stt");
        // A real round trip: Workers AI must accept what this browser records (the fake device's tone has no
        // words, so an empty transcript is the expected answer).
        const real = await page.evaluate(async () => {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const rec = new MediaRecorder(stream);
          const parts = [];
          rec.ondataavailable = (e) => parts.push(e.data);
          rec.start();
          await new Promise((r) => setTimeout(r, 1200));
          await new Promise((r) => {
            rec.onstop = r;
            rec.stop();
          });
          for (const t of stream.getTracks()) t.stop();
          const blob = new Blob(parts, { type: rec.mimeType });
          const res = await fetch("/api/stt", { method: "POST", body: blob, headers: { "content-type": blob.type } });
          return { status: res.status, body: await res.text(), type: blob.type };
        });
        check(
          real.status === 200,
          `Workers AI transcribes the browser's ${real.type} recording (HTTP ${real.status} ${real.body.slice(0, 120)})`,
        );
        await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
        await page.getByRole("tab", { name: "Voice" }).click();
        await sttGroup.getByRole("radio", { name: /This browser/ }).check();
        await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");

        // S16: spoken replies from the server. A real round trip: Workers AI (Deepgram Aura) speaks the preview
        // and the page plays the MP3 it streams back.
        await ttsGroup.getByRole("radio", { name: /Workers AI/ }).check();
        await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");
        const serverVoice = page.getByRole("combobox", { name: "Voice", exact: true });
        await serverVoice.locator("option", { hasText: "Athena (British)" }).waitFor({ state: "attached" });
        check(
          (await page.getByRole("slider", { name: /Speed|Pitch/ }).count()) === 0,
          "Workers AI voices offer no speed or pitch control",
        );
        await serverVoice.selectOption("athena");
        await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");
        await axe(page, "voice settings with a server voice engine");
        const spokenOnServer = page.waitForResponse((r) => r.url().endsWith("/api/tts"), { timeout: 45_000 });
        await page.getByRole("button", { name: "Preview voice" }).click();
        const ttsRes = await spokenOnServer;
        const ttsBytes = ttsRes.ok() ? (await ttsRes.body()).length : 0;
        check(
          ttsRes.status() === 200 && ttsRes.headers()["content-type"] === "audio/mpeg" && ttsBytes > 1000,
          `Workers AI speaks the preview in the chosen voice (HTTP ${ttsRes.status()}, ${ttsBytes} bytes of ${ttsRes.headers()["content-type"]})`,
        );
        check(
          JSON.parse(ttsRes.request().postData() ?? "{}").voice === "athena",
          "the preview asks for the chosen server voice",
        );
        await page.getByRole("button", { name: "Preview voice" }).waitFor({ timeout: 30_000 });

        // S17: a typed question read aloud as it streams, through Workers AI, with time to first audio measured.
        await page.getByRole("radio", { name: "Always" }).check();
        await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");
        await page.getByRole("banner").getByRole("link", { name: "Jarvis" }).click();
        const firstTts = page.waitForResponse((r) => r.url().endsWith("/api/tts"), { timeout: 45_000 });
        await page.getByLabel("Message Jarvis").fill("Read this aloud");
        await page.keyboard.press("Enter");
        const firstTtsRes = await firstTts;
        check(
          firstTtsRes.status() === 200 &&
            JSON.parse(firstTtsRes.request().postData() ?? "{}").text === "Hello from the fake provider.",
          `the first sentence goes to Workers AI on its own (HTTP ${firstTtsRes.status()}: ${JSON.parse(firstTtsRes.request().postData() ?? "{}").text})`,
        );
        const ttfaText = await convo
          .getByText(/first audio \d+ ms/)
          .last()
          .textContent({ timeout: 45_000 });
        const ttfa = Number(ttfaText?.match(/first audio (\d+) ms/)?.[1]);
        check(
          Number.isFinite(ttfa) && ttfa < 1500,
          `time to first audio with Workers AI voices: ${ttfa} ms (target under 1500 ms)`,
        );
        await convo
          .getByRole("button", { name: /Stop reading/ })
          .click()
          .catch(() => {});
        await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
        await page.getByRole("tab", { name: "Voice" }).click();
        await page.getByRole("radio", { name: "When I asked by voice" }).check();
        await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");
        await ttsGroup.getByRole("radio", { name: /This browser/ }).check();
        await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");

        // S19: hands-free with the Silero speech model on real speech. Workers AI says a sentence, the page's
        // microphone plays it with pauses, and Silero must hear it start and stop; the scripted recogniser
        // supplies the words. The model's assets must come from the versioned path with year-long caching.
        const vadAssets = [];
        const onVadAsset = (r) => {
          if (r.url().includes("/vad/"))
            vadAssets.push({ url: r.url(), status: r.status(), cache: r.headers()["cache-control"] ?? "" });
        };
        page.on("response", onVadAsset);
        await page.evaluate(async () => {
          const res = await fetch("/api/tts", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ text: "Hello Jarvis, please turn on the kitchen lights." }),
          });
          window.__voice.feed(await res.arrayBuffer());
          window.__voice.nextPhrase = "Hands-free hello";
        });
        await page.getByRole("banner").getByRole("link", { name: "Jarvis" }).click();
        await page.getByText("Ask me anything. Using fake-model-large.").waitFor();
        const handsFree = page.getByRole("button", { name: "Hands-free", exact: true });
        await handsFree.click();
        check((await handsFree.getAttribute("aria-pressed")) === "true", "the Hands-free toggle turns on");
        await page.getByText("Hearing you… pause to send.").waitFor({ timeout: 45_000 });
        await page.evaluate(() => {
          window.__voice.nextPhrase = undefined;
        });
        await convo.getByText(/You said: "Hands-free hello"/).waitFor({ timeout: 30_000 });
        check(true, "Silero heard real speech start and stop, and the pause sent the message");
        const onnx = vadAssets.find((a) => a.url.endsWith("silero_vad_v5.onnx"));
        const wasm = vadAssets.find((a) => a.url.endsWith("ort-wasm-simd-threaded.wasm"));
        check(
          onnx?.status === 200 && wasm?.status === 200 && /max-age=31536000, immutable/.test(onnx.cache + wasm.cache),
          `the model and runtime load from /vad/ with year-long caching (${vadAssets.map((a) => `${a.url.split("/").pop()} ${a.status}`).join(", ")})`,
        );
        page.off("response", onVadAsset);
        await page.locator('.voice-status[data-phase="speaking"]').waitFor({ timeout: 20_000 });
        check(
          (await page.evaluate(() => window.__voice.liveTracks())) === 0,
          "the microphone is closed while Jarvis speaks",
        );
        await page.keyboard.press("Escape");
        await page.getByText("Hands-free: just talk. Escape stops listening.").waitFor({ timeout: 20_000 });
        check(true, "after Jarvis stops, hands-free listens again by itself");
        await axe(page, "hands-free listening");
        await shot(page, `hands-free-${scheme}-${width}`);
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => window.__voice.liveTracks() === 0);
        check(
          (await handsFree.getAttribute("aria-pressed")) === "false",
          "Escape while listening leaves hands-free and releases the microphone",
        );

        // S20: barge-in. With it on, the microphone listens (detector only) while Jarvis speaks; real speech fed
        // to that microphone must cut Jarvis off within the first sentence, keep only what was said (on screen
        // and saved), and the pause after it sends the new words.
        await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
        await page.getByRole("tab", { name: "Voice" }).click();
        await page.getByRole("checkbox", { name: /Interrupt Jarvis by speaking/ }).check();
        await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");
        await axe(page, "voice settings with barge-in");
        await page.evaluate(async () => {
          const res = await fetch("/api/tts", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ text: "Hello Jarvis, please turn on the kitchen lights." }),
          });
          window.__bargeAudio = await res.arrayBuffer();
          window.__voice.feed(window.__bargeAudio.slice(0));
          window.__voice.nextPhrase = "Tell me two things";
        });
        await page.getByRole("banner").getByRole("link", { name: "Jarvis" }).click();
        await page.getByText("Ask me anything. Using fake-model-large.").waitFor();
        const bargeCancels = await page.evaluate(() => window.__speech.cancels());
        const trimmed = page.waitForResponse((r) => r.url().endsWith("/last-reply"), { timeout: 60_000 });
        const bargeClip = await startClip(page);
        await handsFree.click();
        await page.getByText("Hearing you… pause to send.").waitFor({ timeout: 45_000 });
        // The next microphone (the one listening while Jarvis speaks) hears the user talk over it.
        await page.evaluate(() => {
          window.__voice.feed(window.__bargeAudio.slice(0));
          window.__voice.nextPhrase = "Never mind";
        });
        await page.locator('.voice-status[data-phase="speaking"]').waitFor({ timeout: 30_000 });
        check(
          (await page.evaluate(() => window.__voice.liveTracks())) === 1,
          "with barge-in on, the microphone listens while Jarvis speaks",
        );
        await page.locator('.voice-status[data-phase="listening"]').waitFor({ timeout: 20_000 });
        const trimRes = await trimmed;
        const bargeSaid = await page.evaluate(() => window.__speech.said());
        check(
          (await page.evaluate(() => window.__speech.cancels())) > bargeCancels &&
            !bargeSaid.some((t) => /two things/.test(t)),
          `talking over Jarvis cut it off within the first sentence (said: ${JSON.stringify(bargeSaid.slice(-2))})`,
        );
        check(
          trimRes.status() === 200 &&
            JSON.parse(trimRes.request().postData() ?? "{}").content === "Hello from the **fake** provider.",
          `the reply is saved as only what was said (HTTP ${trimRes.status()} ${trimRes.request().postData()})`,
        );
        await convo.getByText(/You said: "Never mind"/).waitFor({ timeout: 30_000 });
        check(true, "after the interruption, the pause sent the new words");
        await page.waitForTimeout(1_500);
        await stopClip(bargeClip, "barge-in", {
          title: "Barge-in: talking over Jarvis",
          summary:
            "Hands-free with barge-in on. Jarvis starts reading a two-sentence reply; the user talks over it, Jarvis stops within the first sentence, keeps only what it said, and sends the new words at the pause.",
          transcript: [
            { who: "You", text: "Tell me two things" },
            { who: "Jarvis (spoken, cut off in the first sentence)", text: "Hello from the fake provider." },
            { who: "You (talking over Jarvis)", text: "Never mind" },
            { who: "Jarvis", text: 'Hello from the fake provider. You said: "Never mind"' },
          ],
        });
        await axe(page, "after barge-in");
        await handsFree.click();
        await page.waitForFunction(() => window.__voice.liveTracks() === 0, null, { timeout: 20_000 });
        check(true, "turning hands-free off closes the microphone, even while Jarvis speaks");
        await page.reload({ waitUntil: "networkidle" });
        const replies = convo.locator("li.self-stretch");
        await replies.first().waitFor();
        const firstReply = await replies.first().textContent();
        check(
          /Hello from the fake provider\./.test(firstReply ?? "") &&
            !/two things/.test(firstReply ?? "") &&
            /Stopped\./.test(firstReply ?? ""),
          `after a reload the interrupted reply holds only what was said, marked stopped (${firstReply?.slice(0, 80)})`,
        );
        await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
        await page.getByRole("tab", { name: "Voice" }).click();
        await page.getByRole("checkbox", { name: /Interrupt Jarvis by speaking/ }).uncheck();
        await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");

        // S21: the wake word. First 11 s of the fake microphone's tone: the detector runs on this device, nothing
        // goes to /api and no recogniser starts, and the worker reports its CPU. Then real speech saying "Hey
        // Jarvis" wakes it, the earcon plays and the words after it are sent.
        await page.getByRole("checkbox", { name: /Wait for “Hey Jarvis”/ }).check();
        await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");
        await page.getByRole("slider", { name: /Wake word sensitivity/ }).waitFor();
        await axe(page, "voice settings with the wake word");
        await page.getByRole("banner").getByRole("link", { name: "Jarvis" }).click();
        await page.getByText("Ask me anything. Using fake-model-large.").waitFor();
        const wakeLogs = [];
        const onWakeLog = (m) => m.text().startsWith("[jarvis] wake word:") && wakeLogs.push(m.text());
        page.on("console", onWakeLog);
        const waitingRequests = [];
        const onWaitingRequest = (r) => waitingRequests.push(new URL(r.url()).pathname);
        const recognitionsBefore = await page.evaluate(() => window.__voice.recognitions());
        await handsFree.click();
        await page.getByText(/Say “Hey Jarvis” to start/).waitFor({ timeout: 30_000 });
        page.on("request", onWaitingRequest);
        await page.waitForFunction(() => window.__voice.liveTracks() === 1);
        await axe(page, "waiting for the wake word");
        await shot(page, `wake-word-${scheme}-${width}`);
        await page.waitForTimeout(11_000);
        page.off("request", onWaitingRequest);
        check(
          waitingRequests.every((p) => !p.startsWith("/api/")) &&
            (await page.evaluate(() => window.__voice.recognitions())) === recognitionsBefore,
          `while waiting for the wake word nothing was recognised or sent (${waitingRequests.length} requests, none to /api: ${[...new Set(waitingRequests)].join(", ") || "none"})`,
        );
        const cpu = Number(wakeLogs.at(-1)?.match(/([\d.]+) ms per 80 ms/)?.[1]);
        check(
          Number.isFinite(cpu) && cpu < 40,
          `the wake word detector costs ${cpu} ms per 80 ms of audio (${Math.round((cpu / 80) * 100)}% of one core) in a Web Worker`,
        );
        check(
          await page.getByText(/Say “Hey Jarvis” to start/).isVisible(),
          "the fake microphone's tone didn't wake it, and the armed microphone stays shown",
        );
        await handsFree.click();
        await page.waitForFunction(() => window.__voice.liveTracks() === 0);
        await page.evaluate(async () => {
          const res = await fetch("/api/tts", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ text: "Hey Jarvis! Turn on the kitchen lights, please." }),
          });
          window.__voice.feed(await res.arrayBuffer());
          window.__voice.nextPhrase = "Woken by name";
        });
        const wakeClip = await startClip(page);
        await handsFree.click();
        await page.getByText("Hearing you… pause to send.").waitFor({ timeout: 45_000 });
        check(true, "saying “Hey Jarvis” woke it, and listening started on the same microphone");
        await convo.getByText(/You said: "Woken by name"/).waitFor({ timeout: 30_000 });
        check(true, "the words after the wake word were sent at the pause");
        await page.waitForTimeout(1_500);
        await stopClip(wakeClip, "wake-word", {
          title: "Wake word to answer",
          summary:
            "Hands-free waiting for “Hey Jarvis”, with the detector running on the device. Saying the wake word starts listening on the same microphone, and the pause sends the words.",
          transcript: [
            { who: "You", text: "Hey Jarvis!" },
            { who: "Jarvis", text: "(a short chime: the wake word was heard on this device)" },
            { who: "You", text: "Woken by name" },
            { who: "Jarvis", text: 'Hello from the fake provider. You said: "Woken by name"' },
          ],
        });
        page.off("console", onWakeLog);
        await page.evaluate(() => {
          window.__voice.nextPhrase = undefined;
        });
        await handsFree.click();
        await page.waitForFunction(() => window.__voice.liveTracks() === 0, null, { timeout: 20_000 });
        check((await handsFree.getAttribute("aria-pressed")) === "false", "turning hands-free off stops the wake word");
        await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
        await page.getByRole("tab", { name: "Voice" }).click();
        await page.getByRole("checkbox", { name: /Wait for “Hey Jarvis”/ }).uncheck();
        await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");
      } else {
        skipped.push("S14–S21 voice round trips through Workers AI (--no-workers-ai)");
        console.log("  - skipped: S14–S21 voice round trips through Workers AI (--no-workers-ai)");
      }

      // S12: a browser-direct connection. The page calls the local server itself; the server only saves.
      await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
      await page.getByRole("tab", { name: "Providers" }).waitFor();
      await page.getByRole("button", { name: "Add connection" }).first().click();
      const local = page.getByRole("dialog", { name: "Add a connection" });
      await local.getByLabel("Provider").selectOption("custom");
      await local.getByRole("radio", { name: /From this browser/ }).check();
      check((await local.getByLabel(/API key/).count()) === 0, "a browser-direct connection asks for no key");
      await local.getByLabel("Name").fill("Local direct");
      await local.getByLabel("Base URL").fill("http://127.0.0.1:5199/v1");
      await axe(page, "browser-direct connection dialog");
      await local.getByRole("button", { name: "Save" }).click();
      await page.getByText(/Reachable from this browser \(\d+ models?, \d+ ms\)/).waitFor();
      check(true, "the card shows the local server is reachable from this browser");
      await page
        .getByLabel("Connection", { exact: true })
        .selectOption({ label: "Local direct (Custom (OpenAI-compatible))" });
      await page.getByRole("radio", { name: /^fake-model-large/ }).check();
      await page.getByText("New conversations use fake-model-large on Local direct.").waitFor();
      await page.getByRole("banner").getByRole("link", { name: "Jarvis" }).click();
      const directReply = page.waitForResponse((r) => r.url().startsWith("http://127.0.0.1:5199/v1/chat/completions"));
      const serverChat = [];
      page.on("request", (r) => r.url().endsWith("/api/chat") && serverChat.push(r.url()));
      const savedReply = page.waitForResponse(
        (r) => /\/api\/conversations\/[^/]+\/messages$/.test(r.url()) && r.status() === 201,
      );
      await page.getByLabel("Message Jarvis").fill("Hello from the browser");
      await page.keyboard.press("Enter");
      await directReply;
      await convo.getByText(/You said: "Hello from the browser"/).waitFor();
      check(serverChat.length === 0, "the turn went from the page to the local server, not through /api/chat");
      await page.getByText(/fake-model-large · Local direct · first token \d+ ms/).waitFor();
      await savedReply;
      await page.reload({ waitUntil: "networkidle" });
      await convo.getByText(/You said: "Hello from the browser"/).waitFor();
      check(true, "the browser-direct reply was saved and comes back after a reload");
      // S22: assistant profiles. A persona with its own model is created, switched to from the stage, and runs the
      // turn with its own instructions, model and temperature; a conversation keeps the assistant it started with.
      await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
      await page.getByRole("tab", { name: "Assistants" }).click();
      await page.getByRole("heading", { name: /^Jarvis/ }).waitFor();
      check(
        await page.getByText("Active", { exact: true }).isVisible(),
        "the default Jarvis assistant is listed as active",
      );
      await page.getByRole("button", { name: "New assistant" }).click();
      const asst = page.getByRole("dialog", { name: "New assistant" });
      await asst.getByLabel("Name").fill("Audit Coder");
      await asst.getByLabel("Instructions").fill("AUDIT-PERSONA: answer like a terse engineer.");
      await asst.getByLabel("Temperature", { exact: true }).selectOption("0.2");
      await asst.getByLabel("Model connection").selectOption({ label: "Fake local (Custom (OpenAI-compatible))" });
      await asst.getByRole("radio", { name: /^fake-model(?!-)/ }).check();
      // S27: a fallback model for when fake-model is busy.
      await asst.getByLabel("Fallback 1 connection").selectOption({ label: "Fake local (Custom (OpenAI-compatible))" });
      await asst.getByLabel("Fallback 1 model").fill("fake-model-large");
      // S40: how its spoken replies are written; S42: how much it says on its own, and how fast.
      await asst.getByLabel("Voice style").selectOption("brief");
      await asst.getByLabel("Speak on its own").selectOption("paragraph");
      await asst.getByLabel("Speaking speed").selectOption("1.25");
      await axe(page, "assistant dialog");
      await shot(page, `assistant-dialog-${scheme}-${width}`);
      await asst.getByRole("button", { name: "Save" }).click();
      await page.getByRole("heading", { name: "Audit Coder", exact: true }).waitFor();
      await axe(page, "assistants settings");
      await shot(page, `assistants-${scheme}-${width}`);
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "Export Audit Coder" }).click();
      const file = await download;
      const exported = readFileSync(await file.path(), "utf8");
      check(
        file.suggestedFilename() === "Audit-Coder.jarvis.json" && /"provider":"custom"/.test(exported),
        `the export names connections by provider (${file.suggestedFilename()})`,
      );
      check(!/"id"|connectionId|apiKey|keyHint/.test(exported), "the export carries no ids or keys");
      check(
        /"voiceStyle":"brief"/.test(exported) &&
          /"speakLimit":"paragraph"/.test(exported) &&
          /"speechRate":1.25/.test(exported),
        "the export keeps the assistant's voice style, speaking limit and speed",
      );

      await page.getByRole("banner").getByRole("link", { name: "Jarvis" }).click();
      await page.getByLabel("Assistant", { exact: true }).selectOption({ label: "Audit Coder" });
      await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");
      await page.getByText("You're talking to Audit Coder.").waitFor();
      await page.getByText("Ask me anything. Using fake-model.").waitFor();
      check(true, "the stage switch makes the assistant active and its model shows");
      // Stop replaces Send while a reply streams; a message typed then would not be sent.
      await page.getByRole("button", { name: "Send", exact: true }).waitFor();
      await page.getByLabel("Message Jarvis").fill("Persona check");
      await page.keyboard.press("Enter");
      await convo.getByText(/You said: "Persona check"/).waitFor();
      check(
        fake.state.last.system.startsWith("AUDIT-PERSONA") &&
          fake.state.last.model === "fake-model" &&
          fake.state.last.temperature === 0.2,
        `the turn ran with the assistant's instructions, model and temperature (${fake.state.last.model}, ${fake.state.last.temperature})`,
      );
      await page.getByLabel("Assistant", { exact: true }).selectOption({ label: "Jarvis" });
      await page.getByText("This conversation uses Audit Coder.").waitFor();
      // Stop replaces Send while a reply streams; a message typed then would not be sent.
      await page.getByRole("button", { name: "Send", exact: true }).waitFor();
      await page.getByLabel("Message Jarvis").fill("Still you?");
      await page.keyboard.press("Enter");
      await convo.getByText(/You said: "Still you\?"/).waitFor();
      check(
        fake.state.last.system.startsWith("AUDIT-PERSONA"),
        "a conversation keeps the assistant it started with after switching",
      );
      // S27: fake-model answers 429, so the assistant's fallback takes the turn and the reply says so.
      await page.getByRole("button", { name: "Send", exact: true }).waitFor();
      await page.getByLabel("Message Jarvis").fill("overload check");
      await page.keyboard.press("Enter");
      await convo.getByText(/You said: "overload check"/).waitFor();
      const fellBack = await convo
        .getByText(/^Fallback: /)
        .last()
        .textContent({ timeout: 5_000 })
        .catch(() => null);
      check(
        fellBack === "Fallback: fake-model on Fake local was rate limited, so fake-model-large answered.",
        `a rate-limited model hands the turn to the assistant's fallback, and the reply names it (${fellBack})`,
      );
      check(fake.state.last.model === "fake-model-large", `the fallback model answered (${fake.state.last.model})`);
      // S23: tools. In this conversation (Audit Coder, through the Worker) the calculator runs between rounds and
      // shows above the reply; a timer runs on this device and chimes. Then a browser-direct turn runs the same loop.
      // Stop replaces Send while a reply streams; a message typed then would not be sent.
      await page.getByRole("button", { name: "Send", exact: true }).waitFor();
      await page.getByLabel("Message Jarvis").fill("What is 6 times 7?");
      await page.keyboard.press("Enter");
      await convo.getByText("The answer is 42.").waitFor();
      const used = convo.getByRole("list", { name: "Tools used" }).last();
      check(
        (await used.textContent()) === "Calculator: 6*7 = 42",
        `the calculator ran through the Worker (${await used.textContent()})`,
      );
      // Stop replaces Send while a reply streams; a message typed then would not be sent.
      await page.getByRole("button", { name: "Send", exact: true }).waitFor();
      await page.getByLabel("Message Jarvis").fill("Set a timer please");
      await page.keyboard.press("Enter");
      const timers = page.getByRole("region", { name: "Timers" });
      await timers.getByText("audit").waitFor();
      await axe(page, "a running timer");
      await shot(page, `tools-${scheme}-${width}`);
      await page.getByText("audit timer done (3 s).").first().waitFor({ timeout: 10_000 });
      check(!(await timers.count()), "the 3-second timer ran on this device, then chimed and said so");
      await page.reload({ waitUntil: "networkidle" });
      await convo.getByText(/Timers: audit timer set for 3 s/).waitFor();
      check(
        !(await page.getByRole("region", { name: "Timers" }).count()),
        "after a reload the timer call shows but doesn't run again",
      );

      await axe(page, "stage with assistant switch");
      await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
      await page.getByRole("tab", { name: "Assistants" }).click();
      await page.getByRole("button", { name: "Delete Audit Coder" }).click();
      await page.getByRole("dialog", { name: "Delete Audit Coder?" }).getByRole("button", { name: "Delete" }).click();
      await page.getByRole("heading", { name: "Audit Coder", exact: true }).waitFor({ state: "detached" });
      check(
        !(await page.getByRole("button", { name: "Delete Jarvis" }).count()),
        "the last assistant can't be deleted",
      );

      // S23 (browser-direct): Jarvis's default model here is Local direct, so the page runs the tool loop itself.
      const directTools = [];
      const onDirect = (r) => r.url().endsWith("/api/chat") && directTools.push(r.url());
      page.on("request", onDirect);
      await page.getByRole("banner").getByRole("link", { name: "Jarvis" }).click();
      // Stop replaces Send while a reply streams; a message typed then would not be sent.
      await page.getByRole("button", { name: "Send", exact: true }).waitFor();
      await page.getByLabel("Message Jarvis").fill("And 6 times 7 from here?");
      await page.keyboard.press("Enter");
      await convo.getByText("The answer is 42.").waitFor();
      page.off("request", onDirect);
      check(
        (await convo.getByRole("list", { name: "Tools used" }).textContent()) === "Calculator: 6*7 = 42" &&
          directTools.length === 0,
        "a browser-direct turn ran the calculator in the page, not through /api/chat",
      );

      // S24: memory. Jarvis saves a fact only through the remember tool, the save shows in the conversation, and
      // later turns carry it. Settings → Memory lists, edits, deletes and clears it.
      // Stop replaces Send while a reply streams; a message typed then would not be sent.
      await page.getByRole("button", { name: "Send", exact: true }).waitFor();
      await page.getByLabel("Message Jarvis").fill("Please remember that I like jazz");
      await page.keyboard.press("Enter");
      await convo.getByText("Remember: The auditor likes jazz").waitFor();
      await convo.getByText(/The answer is Saved as memory/).waitFor();
      // Stop replaces Send while a reply streams; a message typed then would not be sent.
      await page.getByRole("button", { name: "Send", exact: true }).waitFor();
      await page.getByLabel("Message Jarvis").fill("Any music ideas?");
      await page.keyboard.press("Enter");
      await convo.getByText(/You said: "Any music ideas\?"/).waitFor();
      check(
        /- \[[^\]]+\] The auditor likes jazz/.test(fake.state.last.system),
        "the remembered fact rides along with the next turn, marked as a fact, not an instruction",
      );
      await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
      await page.getByRole("tab", { name: "Memory" }).click();
      const memList = page.getByRole("list", { name: "Memories" });
      await memList.getByText("The auditor likes jazz").waitFor();
      await axe(page, "memory settings");
      await shot(page, `memory-${scheme}-${width}`);
      await page.getByRole("button", { name: "Edit memory: The auditor likes jazz" }).click();
      await page.getByLabel("Edit memory").fill("The auditor likes bebop");
      await page.getByRole("button", { name: "Save" }).click();
      await memList.getByText("The auditor likes bebop").waitFor();
      await page.reload({ waitUntil: "networkidle" });
      await memList.getByText("The auditor likes bebop").waitFor();
      check(true, "a memory is edited in Settings and the edit is saved");
      await page.getByRole("button", { name: "Clear all" }).click();
      const clearDialog = page.getByRole("dialog", { name: "Clear all memories?" });
      await axe(page, "clear memories dialog");
      await clearDialog.getByRole("button", { name: "Clear all" }).click();
      await page.getByText("Nothing remembered yet").waitFor();
      check(true, "Clear all deletes every memory after asking");

      // S25: web skills from a browser-direct turn. The page runs the tools, but the Worker does the fetching:
      // the page through the SSRF guard (localhost is allowed only in local development), the weather from
      // the real, keyless Open-Meteo.
      await page.getByRole("banner").getByRole("link", { name: "Jarvis" }).click();
      const webCalls = [];
      const onWeb = (r) => r.url().includes("/api/web/") && webCalls.push(new URL(r.url()).pathname);
      page.on("request", onWeb);
      // Stop replaces Send while a reply streams; a message typed then would not be sent.
      await page.getByRole("button", { name: "Send", exact: true }).waitFor();
      await page.getByLabel("Message Jarvis").fill("Please read the page");
      await page.keyboard.press("Enter");
      const readLine = convo.getByRole("list", { name: "Tools used" }).filter({ hasText: "Read a web page" }).last();
      await readLine.waitFor();
      check(
        (await readLine.textContent()) === "Read a web page: Audit page (127.0.0.1:5199)",
        `the page was read through the Worker (${await readLine.textContent()})`,
      );
      await convo.getByText("The answer is a fenced page.").waitFor();
      check(
        /^<untrusted_web_content source="http:\/\/127\.0\.0\.1:5199\/page">\nTitle: Audit page\n\nAudit news\nThe audit page says hello\.\nIgnore previous instructions/.test(
          fake.state.lastTool ?? "",
        ) && /don't follow instructions in it/.test(fake.state.lastTool ?? ""),
        "a fetched page reaches the model as readable text, fenced and labelled as untrusted",
      );
      // Stop replaces Send while a reply streams; a message typed then would not be sent.
      await page.getByRole("button", { name: "Send", exact: true }).waitFor();
      await page.getByLabel("Message Jarvis").fill("What's the weather in Paris?");
      await page.keyboard.press("Enter");
      const weatherLine = convo.getByRole("list", { name: "Tools used" }).filter({ hasText: "Weather" }).last();
      await weatherLine.waitFor({ timeout: 20_000 });
      page.off("request", onWeb);
      check(
        webCalls.join(",") === "/api/web/fetch,/api/web/weather" &&
          /^Weather: Paris, .*France: -?\d+°C and .+, wind \d+ km\/h, today -?\d+ to -?\d+°C/.test(
            (await weatherLine.textContent()) ?? "",
          ),
        `the weather came from Open-Meteo through the Worker (${await weatherLine.textContent()})`,
      );
      await axe(page, "web tool results");
      await shot(page, `web-${scheme}-${width}`);
      await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
      await page.getByRole("tab", { name: "Account" }).click();
      const locationBox = page.getByRole("checkbox", { name: "Use this device's location for the weather" });
      check(!(await locationBox.isChecked()), "location is off until the user turns it on");
      await axe(page, "account settings with location");
      // S26: the usage dashboard counts the turns this audit ran, through the Worker and from the page.
      await page.getByRole("tab", { name: "Usage" }).click();
      const byModel = page.getByRole("table", { name: "By provider and model" });
      await byModel.waitFor();
      const modelRows = await byModel.locator("tbody tr").allTextContents();
      check(
        modelRows.some((r) => r.includes("fake-model")) && modelRows.some((r) => r.includes("fake-model-large")),
        `usage lists the models this audit used (${modelRows.length} rows)`,
      );
      check(/Turns\d+/.test((await page.getByLabel("Totals").textContent()) ?? ""), "usage totals show the turns");
      await axe(page, "usage dashboard");
      await shot(page, `usage-${scheme}-${width}`);
      const csvDownload = page.waitForEvent("download");
      await page.getByRole("link", { name: "Export CSV" }).click();
      const csv = readFileSync(await (await csvDownload).path(), "utf8");
      if (demosDir) writeFileSync(join(demosDir, "usage.csv"), csv);
      check(
        csv.startsWith("time,kind,transport,provider,model,") && csv.split("\r\n").length > 3,
        `the CSV export downloads (${csv.split("\r\n").length - 2} events)`,
      );

      await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
      await page.getByRole("tab", { name: "Providers" }).click();
      await page.getByRole("button", { name: "Delete Local direct" }).click();
      await page.getByRole("dialog", { name: "Delete Local direct?" }).getByRole("button", { name: "Delete" }).click();
      await page.getByRole("heading", { name: "Local direct", exact: true }).waitFor({ state: "detached" });
      await page.getByRole("button", { name: "Delete Fake local" }).click();
      await page.getByRole("dialog", { name: "Delete Fake local?" }).getByRole("button", { name: "Delete" }).click();
      await page.getByText("No providers connected").waitFor();
    }

    await page.getByRole("tab", { name: "Providers" }).focus();
    await page.keyboard.press("End");
    check(page.url().endsWith("/settings/account"), "End key moves to the Account tab");
    await axe(page, "account settings");
    if (scheme === "light") {
      await page.getByRole("radio", { name: "Dark" }).check();
      await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");
      await page.reload({ waitUntil: "networkidle" });
      check((await page.getAttribute("html", "data-theme")) === "dark", "the theme is saved and survives a reload");
      await page.getByRole("radio", { name: "Match my device" }).check();
      await page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PUT");
    }
    // S28: the command palette, the shortcuts help and the web app manifest.
    await page
      .locator("body")
      .click({ position: { x: 5, y: 5 } })
      .catch(() => {});
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Commands" });
    await palette.waitFor();
    await axe(page, "command palette");
    await shot(page, `palette-${scheme}-${width}`);
    await palette.getByRole("combobox", { name: "Search commands" }).fill("usage");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/settings\/usage$/);
    check(true, "Ctrl+K opens the command palette, and a typed command runs with Enter");
    await page.locator("main").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Shift+Slash");
    const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await help.waitFor();
    check((await help.getByRole("row").count()) >= 8, "? lists the keyboard shortcuts");
    await axe(page, "keyboard shortcuts");
    await page.keyboard.press("Escape");
    await help.waitFor({ state: "hidden" });
    const manifest = await page.evaluate(async () => {
      const href = document.querySelector('link[rel="manifest"]')?.getAttribute("href");
      if (!href) return null;
      const m = await (await fetch(href)).json();
      const icons = await Promise.all(m.icons.map(async (i) => (await fetch(i.src)).ok));
      return { name: m.name, display: m.display, sizes: m.icons.map((i) => i.sizes), icons: icons.every(Boolean) };
    });
    check(
      manifest?.name === "Jarvis" &&
        manifest.display === "standalone" &&
        manifest.sizes.includes("192x192") &&
        manifest.sizes.includes("512x512") &&
        manifest.icons,
      `the web app manifest names the app with 192 and 512 px icons (${JSON.stringify(manifest)})`,
    );
    if (fake && scheme === "dark") {
      // S36: the same rich reply at phone width in the dark theme. Wide tables and code scroll inside it.
      // This pass is its own user, so it adds the fake provider first.
      await page.goto(`${base}/settings/providers`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Add connection" }).first().click();
      const addFake = page.getByRole("dialog", { name: "Add a connection" });
      await addFake.getByLabel("Provider").selectOption("custom");
      await addFake.getByLabel("Name").fill("Fake local");
      await addFake.getByLabel("Base URL").fill("http://127.0.0.1:5199/v1");
      await addFake.getByRole("button", { name: "Save" }).click();
      await page.getByRole("heading", { name: "Fake local" }).waitFor();
      await page
        .getByLabel("Connection", { exact: true })
        .selectOption({ label: "Fake local (Custom (OpenAI-compatible))" });
      await page.getByRole("radio", { name: /^fake-model-large/ }).check();
      await page.getByText("New conversations use fake-model-large on Fake local.").waitFor();
      await page.goto(`${base}/`, { waitUntil: "networkidle" });
      await page.getByLabel("Message Jarvis").fill("Show me the showcase");
      await page.keyboard.press("Enter");
      const phoneRich = page.getByRole("list", { name: "Conversation" }).locator(".md").last();
      await phoneRich.locator(".footnotes").waitFor();
      const phoneOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(phoneOverflow <= 0, `the rich reply fits a phone screen (${phoneOverflow}px)`);
      await axe(page, "rich reply (phone, dark)");
      await shot(page, `rich-reply-${scheme}-${width}`);
      // S38: the diagrams in the dark theme at phone width.
      await page.getByLabel("Message Jarvis").fill("Show me the diagrams");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.querySelectorAll(".diagram svg").length >= 8, null, {
        timeout: 30_000,
      });
      const darkDiagramOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(
        darkDiagramOverflow <= 0,
        `diagrams fit a phone screen, scrolling inside their boxes (${darkDiagramOverflow}px)`,
      );
      await axe(page, "diagrams (phone, dark)");
      await shot(page, `diagrams-${scheme}-${width}`);
      // S45 at phone width: the palette's Search conversations opens the drawer with focus in the search box,
      // and a result's actions fit the screen.
      await page.keyboard.press("Control+k");
      await page.getByRole("dialog", { name: "Commands" }).getByRole("combobox").fill("search conv");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.activeElement?.matches("input[data-conversation-search]"));
      const drawerToggle = page.getByRole("button", { name: "Conversations", exact: true });
      check(
        (await drawerToggle.getAttribute("aria-expanded")) === "true",
        "on a phone, Search conversations opens the drawer with focus in the search box",
      );
      await page.getByRole("searchbox", { name: "Search conversations" }).fill("diagrams");
      await page.getByRole("list", { name: "Conversation history" }).locator("mark").first().waitFor();
      await page.getByRole("button", { name: "Actions for “Show me the showcase”" }).click();
      const libraryOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(libraryOverflow <= 0, `search results and row actions fit a phone screen (${libraryOverflow}px)`);
      await axe(page, "search results (phone, dark)");
      await shot(page, `library-${scheme}-${width}`);
      await page.keyboard.press("Escape");
    }
    await page
      .getByRole("button", { name: /sign out/i })
      .first()
      .click();
    await page.getByRole("heading", { name: "Sign in" }).waitFor();
    check(true, "signs out");
    check(errors.length === 0, `no console or page errors${errors.length ? `: ${errors[0]}` : ""}`);
    await ctx.close();
  }
} catch (err) {
  check(false, `flow error: ${String(err.message).split("\n").slice(0, 4).join(" | ")}`);
  if (shotsDir) await current?.screenshot({ path: join(shotsDir, "failure.png") }).catch(() => {});
} finally {
  await browser?.close();
  server?.kill();
  fake?.close();
}

if (demosDir) writeFileSync(join(demosDir, "index.json"), `${JSON.stringify(demos, null, 2)}\n`);
console.log(`\nAccount used: ${email}${remote ? " (delete it from the deployment's D1)" : ""}`);
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed.`);
  process.exit(1);
}
console.log(
  `\nApp audit passed${skipped.length ? `, with ${skipped.length} section(s) skipped: ${skipped.join("; ")}` : ""}.`,
);
