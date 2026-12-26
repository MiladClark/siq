// Like previews/siqord-studio, compile the actual shared client against a local transport.
// Keep it out of the marketing bundle and out of the authenticated app's module graph.
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const web = path.resolve(import.meta.dirname, "..");
const shared = path.resolve(web, "../../packages/shared/src");
const out = path.join(web, "public/live-preview");
const require = createRequire(import.meta.url);
const esbuild = createRequire(require.resolve("drizzle-kit/api"))("esbuild");
const sharp = createRequire(require.resolve("next/package.json"))("sharp");
const postcss = createRequire(require.resolve("@tailwindcss/postcss"))("postcss");
const tailwind = require("@tailwindcss/postcss");
const source = name => path.join(web, "preview", name);

await mkdir(out, { recursive: true });
await esbuild.build({
  absWorkingDir: web,
  entryPoints: [source("app.tsx")],
  outfile: path.join(out, "app.js"),
  bundle: true,
  minify: true,
  jsx: "automatic",
  platform: "browser",
  tsconfig: "tsconfig.json",
  nodePaths: [path.join(web, "node_modules")],
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  loader: { ".module.css": "local-css", ".woff2": "dataurl", ".svg": "dataurl", ".webp": "dataurl" },
  alias: { "@/lib/client-api": source("transport.ts"), "next/navigation": source("navigation.ts"),
    "@livekit/krisp-noise-filter": source("devices.ts"),
    "@siq/shared/lib/pwa-voice": source("devices.ts"), "@siq/shared/lib/sounds": source("devices.ts") },
  plugins: [{
    name: "offline-voice",
    setup(build) {
      build.onResolve({filter: /\/VoiceProvider$/}, ({importer}) =>
        importer === source("voice.tsx") ? undefined : {path: source("voice.tsx")});
    },
  }],
});

const from = path.join(shared, "globals.css");
const globals = (await readFile(from, "utf8")).replace('@import "tailwindcss";', '@import "tailwindcss" source(none);');
const css = await postcss([tailwind({base: shared, optimize: true})]).process(globals, {from});
const files = ["Manrope-Variable", "Milad-Regular", "Milad-Bold"];
const fonts = await Promise.all(files.map(async (name, i) => {
  const bytes = await readFile(path.join(shared, "fonts", name + ".woff2"));
  return "@font-face{font-family:" + (i ? "Milad" : "Manrope") + ";font-weight:" +
    ["200 800", "400", "700"][i] + ";src:url(data:font/woff2;base64," + bytes.toString("base64") + ")}";
}));
await writeFile(path.join(out, "base.css"), [
  css.css, await readFile(path.join(shared, "studio.css"), "utf8"), ...fonts,
  ":root{--font-manrope:Manrope;--font-milad:Milad}",
].join("\n"));
const crew = await readFile(path.join(shared, "components/landing/crew.webp"));
for (let i = 0; i < 4; i++) {
  await sharp(crew).resize(320, 320).extract({left: (i % 2) * 160, top: Math.floor(i / 2) * 160, width: 160, height: 160})
    .webp().toFile(path.join(out, "face" + i + ".webp"));
}
await writeFile(path.join(out, "index.html"), await readFile(source("index.html")));
