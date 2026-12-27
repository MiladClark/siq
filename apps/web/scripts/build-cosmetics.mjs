// Only the web host ships the catalog. Native clients request individual URLs.
import { createRequire } from "node:module";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve("next/package.json"))("sharp");
sharp.cache(false);
sharp.concurrency(1);
const src = path.resolve(import.meta.dirname, "../../../packages/shared/assets/cosmetics");
const dest = path.resolve(import.meta.dirname, "../public/cosmetics");
const changed = (await stat(fileURLToPath(import.meta.url))).mtimeMs;
const modified = p => stat(p).then(s => s.mtimeMs, () => 0);
let count = 0;
for (const group of ["avatar-decorations", "profile-effects"]) {
  const dir = path.join(dest, group);
  await mkdir(path.join(dir, "still"), { recursive: true });
  const queue = (await readdir(path.join(src, group))).filter(name => name.endsWith(".webp"));
  async function convert() {
    while (queue.length) {
      const name = queue.pop();
      const input = path.join(src, group, name);
      const output = path.join(dir, name);
      const poster = path.join(dir, "still", name);
      if (Math.min(await modified(output), await modified(poster)) >= Math.max(changed, await modified(input))) continue;
      const bytes = await readFile(input);
      const meta = await sharp(bytes).metadata();
      const avatar = group === "avatar-decorations";
      const still = await sharp(bytes, { pages: 1 })
        .resize(avatar ? 112 : 300, avatar ? 112 : 400, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 70, alphaQuality: 85, effort: 4 }).toBuffer();
      let motion = bytes;
      if (bytes.length > 32 * 1024) {
        const candidate = await sharp(bytes, { animated: true })
          .resize(avatar ? 128 : 320, avatar ? 128 : 480, { fit: "inside", withoutEnlargement: true })
          .webp({ quality: 63, alphaQuality: 80, effort: 2, mixed: false }).toBuffer();
        if (candidate.length < bytes.length &&
            (await sharp(candidate).metadata()).pages === meta.pages) motion = candidate;
      }
      await writeFile(output, motion);
      await writeFile(poster, still);
      count++;
    }
  }
  await Promise.all([convert(), convert(), convert()]);
}
console.log("Prepared " + count + " cosmetics with separate single-frame WebP previews.");
