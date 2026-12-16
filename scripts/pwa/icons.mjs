// `node scripts/pwa/icons.mjs`: renders the app icons (S28) from the same mark as public/favicon.svg, in a
// real browser, into public/icons/. Run it again only if the mark changes; the PNGs are committed.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const OUT = resolve(import.meta.dirname, "../../public/icons");
const BLUE = "#2563eb";
const FONT = "ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif";

/** `any`: the rounded tile, as the favicon. `maskable`: full bleed, the letters inside the 80% safe zone. */
const svg = (size, maskable) => {
  const radius = maskable ? 0 : size * 0.22;
  const font = size * (maskable ? 0.3 : 0.41);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${radius}" fill="${BLUE}"/>
  <text x="50%" y="50%" dy="0.35em" text-anchor="middle" font-family="${FONT}" font-size="${font}" font-weight="600" fill="#fff">JA</text>
</svg>`;
};

const ICONS = [
  { name: "icon-192.png", size: 192, maskable: false },
  { name: "icon-512.png", size: 512, maskable: false },
  { name: "maskable-512.png", size: 512, maskable: true },
  { name: "apple-touch-icon.png", size: 180, maskable: true },
];

let browser;
for (const channel of ["chrome", "msedge"]) {
  try {
    browser = await chromium.launch({ channel, headless: true });
    break;
  } catch {}
}
if (!browser) throw new Error("Neither Chrome nor Edge could be launched.");
const page = await browser.newPage();
for (const icon of ICONS) {
  await page.setViewportSize({ width: icon.size, height: icon.size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${svg(icon.size, icon.maskable)}</body></html>`,
  );
  writeFileSync(resolve(OUT, icon.name), await page.screenshot({ omitBackground: true }));
  console.log(`wrote public/icons/${icon.name}`);
}
await browser.close();
