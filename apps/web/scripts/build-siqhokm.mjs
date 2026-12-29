import { createRequire } from "node:module";
import { copyFile } from "node:fs/promises";
import path from "node:path";

const web = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const esbuild = createRequire(require.resolve("drizzle-kit/api"))("esbuild");
const game = process.argv[2] ?? "siqhokm";
if (!["siqhokm","siqpoker"].includes(game)) throw new Error("Unknown card game");
const out = path.join(web, "public/activities",game,"dist");
await esbuild.build({
  absWorkingDir: web,
  entryPoints: [game + "/game.tsx"],
  outdir: out,
  jsx: "automatic",
  bundle: true,
  minify: true,
  legalComments: "linked",
  define: { "process.env.NODE_ENV": '"production"' },
});
await copyFile(require.resolve("@letele/playing-cards/LICENSE"), path.join(out,"playing-cards.LICENSE.txt"));
