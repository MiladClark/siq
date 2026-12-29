import { createRequire } from "node:module";
import { copyFile } from "node:fs/promises";
import path from "node:path";

const web = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const esbuild = createRequire(require.resolve("drizzle-kit/api"))("esbuild");
const out = path.join(web, "public/activities/siqammon/dist");
await esbuild.build({
  absWorkingDir: web,
  entryPoints: ["siqammon/game.tsx"],
  outdir: out,
  jsx: "automatic",
  bundle: true,
  minify: true,
  legalComments: "linked",
  define: { "process.env.NODE_ENV": '"production"' },
});
await copyFile(path.resolve(require.resolve("backgammon-ui"), "../../LICENSE"), path.join(out, "backgammon-ui.LICENSE.txt"));
// Ship the shared renderer under this game's own URL.
await copyFile(path.join(web, "public/activities/siqopoly/dice.js"), path.join(out, "dice.js"));
