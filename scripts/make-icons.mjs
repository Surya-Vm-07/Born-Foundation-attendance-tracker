// Renders public/icons/icon.svg to the PNG sizes the PWA manifest needs (uses the preinstalled Playwright Chromium).
import { createRequire } from "node:module";
// Playwright is preinstalled globally in this environment; resolve it the CommonJS way.
const { chromium } = createRequire(import.meta.url)("playwright");
import { readFileSync } from "node:fs";

const svg = readFileSync("public/icons/icon.svg", "utf8");
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, pad] of [
  ["icon-192.png", 192, 0],
  ["icon-512.png", 512, 0],
  ["icon-maskable-512.png", 512, 0.1],
]) {
  await page.setViewportSize({ width: size, height: size });
  const inner = Math.round(size * (1 - 2 * pad));
  await page.setContent(
    `<html><body style="margin:0;background:${pad ? "#1e3a8a" : "transparent"};display:grid;place-items:center;width:${size}px;height:${size}px">` +
      `<div style="width:${inner}px;height:${inner}px">${svg.replace("<svg ", `<svg width="${inner}" height="${inner}" `)}</div></body></html>`,
  );
  await page.screenshot({ path: `public/icons/${name}`, omitBackground: !pad });
  console.log("wrote", name);
}
await browser.close();
