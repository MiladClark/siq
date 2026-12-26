// Compile the same SIQ artwork used for desktop, Android and the installed PWA.
// Run: node apps/web/scripts/generate-pwa-icons.mjs
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve("next/package.json"))("sharp");
const artwork = join(import.meta.dirname, "../../desktop-native/src-tauri/icons/app-icon.svg");
const out = join(import.meta.dirname, "../public/icons");

// Leave a safe margin for OS masks and provide an opaque background on iOS.
for (const [file, size, padding] of [
  ["icon-192.png", 192, 0],
  ["icon-512.png", 512, 0],
  ["apple-touch-icon.png", 180, 25],
  ["icon-maskable-512.png", 512, 72],
]) {
  const icon = sharp(artwork).resize(size - 2 * padding);
  if (padding) {
    const background = "#101012";
    icon.flatten({ background }).extend({ top: padding, right: padding, bottom: padding, left: padding, background });
  }
  await icon.png().toFile(join(out, file));
}

const src = join(out, "icon-512.png");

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
