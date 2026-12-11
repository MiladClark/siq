// Generates the monochrome PWA icons from the full-colour logo:
//   public/icons/badge-96.png        -> Android status-bar notification icon (white on transparent)
//   public/icons/icon-monochrome-512.png -> manifest "monochrome" icon (themed launcher icons)
// Run: node apps/web/scripts/generate-pwa-icons.mjs
import { createRequire } from "node:module";
import { readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..");
const pnpmDir = join(root, "node_modules", ".pnpm");
const sharpDir = readdirSync(pnpmDir).find((d) => d.startsWith("sharp@"));
const sharp = createRequire(join(pnpmDir, sharpDir, "node_modules", "sharp", "package.json"))("sharp");

const src = join(here, "..", "public", "icons", "icon-512.png");
const out = join(here, "..", "public", "icons");

// Letters of the logo only (skip the rounded frame), keep bright pixels, paint them white.
const crop = { left: 40, top: 130, width: 435, height: 250 };
const { data, info } = await sharp(src)
  .extract(crop)
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const rgba = Buffer.alloc(info.width * info.height * 4);
for (let i = 0; i < info.width * info.height; i++) {
  const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const a = Math.max(0, Math.min(255, Math.round(((lum - 90) / 30) * 255)));
  rgba[i * 4] = 255; rgba[i * 4 + 1] = 255; rgba[i * 4 + 2] = 255; rgba[i * 4 + 3] = a;
}
const glyph = sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } });

async function render(size, fill, file) {
  const inner = Math.round(size * fill);
  const resized = await glyph.clone().resize(inner, inner, { fit: "inside" }).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: resized, gravity: "centre" }])
    .png()
    .toFile(join(out, file));
}
await render(96, 0.86, "badge-96.png");
await render(512, 0.6, "icon-monochrome-512.png");
console.log("done");
