import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const root = path.resolve(import.meta.dirname, "../.."),
  web = path.join(root, "apps/web/src"),
  shared = path.join(root, "packages/shared/src"),
  base = path.join(import.meta.dirname, "build");
fs.mkdirSync(base, { recursive: true });
const webRequire = createRequire(root + "/apps/web/package.json");
const es = createRequire(webRequire.resolve("drizzle-kit/api"))("esbuild");
const tailwind = webRequire("@tailwindcss/postcss");
const postcss = createRequire(webRequire.resolve("@tailwindcss/postcss"))("postcss");
async function stylesheet() {
  const source = path.join(shared, "globals.css");
  const css = fs
    .readFileSync(source, "utf8")
    .replace('@import "tailwindcss";', '@import "tailwindcss" source(none);');
  const result = await postcss([tailwind({ base: shared, optimize: true })]).process(css, {
    from: source,
    to: path.join(base, "base.css"),
  });
  return result.css;
}
const js = (file) => path.join(import.meta.dirname, file);
const alias = { "@siq/shared": shared, "@": web };
const config = {
  bundle: true,
  nodePaths: [root + "/packages/shared/node_modules", root + "/apps/web/node_modules"],
  jsx: "automatic",
  logLimit: 5,
  absWorkingDir: import.meta.dirname,
};
if (!process.argv.includes("--ui")) {
  const endpoints = fs
    .readdirSync(web + "/app/api", { recursive: true })
    .map((s) => s.replaceAll("\\", "/"))
    .filter(
      (s) =>
        s.endsWith("/route.ts") &&
        !/^(android|desktop|download|auth\/(google|callback|desktop)|link-preview)\//.test(s),
    );
  const routes =
    endpoints.map((s, i) => "import * as R" + i + ' from "@/app/api/' + s + '"').join("\n") +
    "\nexport const routes={" +
    endpoints.map((s, i) => '"/api/' + s.slice(0, -9) + '":R' + i).join(",") +
    "}";
  fs.writeFileSync(js("build/routes.js"), routes);
  es.buildSync({
    ...config,
    alias: { ...alias, "next/headers": js("context.js"), "@/lib/livekit": js("rooms.js") },
    entryPoints: ["backend.js"],
    packages: "external",
    platform: "node",
    outfile: base + "/api.cjs",
  });
  console.log("API", endpoints.length);
}
if (!process.argv.includes("--api")) {
  const audio = fs.readFileSync(root + "/apps/desktop-native/src-tauri/src/voice/audio_io.rs", "utf8");
  const thresholds = Object.fromEntries(
    [
      "LOCAL_SPEAK_OPEN_RMS",
      "LOCAL_SPEAK_CLOSE_RMS",
      "REMOTE_SPEAK_OPEN_RMS",
      "REMOTE_SPEAK_CLOSE_RMS",
      "SPEAK_ONSET_FRAMES",
      "SPEAK_HOLD_MS",
    ].map((name) => {
      const line = audio.split("\n").find((l) => l.includes("const " + name + ":"));
      if (!line) throw Error("Missing native speaking threshold " + name);
      return [name, Number(line.split("=")[1].split(";")[0])];
    }),
  );
  execFileSync(
    process.execPath,
    [root + "/packages/shared/scripts/sync-public-assets.mjs", base + "/assets"],
    { stdio: "inherit" },
  );
  es.build({
    ...config,
    metafile: true,
    plugins: [{
      name: "studio-microphone-test",
      setup(build) {
        // The local room bridge doesn't implement the browser mic test.
        build.onResolve({ filter: /^@\/lib\/voice-controls$/ }, ({ importer }) => {
          if (importer.endsWith("LiveMicWaveform.tsx")) {
            return { path: path.join(web, "lib/voice-controls.ts") };
          }
        });
      },
    }],

    alias: {
      ...alias,
      "next/navigation": js("router.jsx"),
      "next/link": js("router.jsx"),
      "@/lib/voice-controls": js("bridge.jsx"),
    },
    entryPoints: ["Studio.jsx"],
    platform: "browser",
    loader: { ".module.css": "local-css", ".css": "css", ".woff2": "dataurl", ".svg": "dataurl" },
    outfile: base + "/studio.js",
    minify: true,
    define: {
      STUDIO_SPEECH: JSON.stringify(thresholds),
      "process.env.NODE_ENV": '"production"',
      "process.env.NEXT_PUBLIC_LIVEKIT_URL": '""',
    },
  })
    .then(async ({ metafile }) => {
      fs.writeFileSync(
        base + "/sources.json",
        JSON.stringify(
          Object.keys(metafile.inputs).filter((v) => v.includes("packages/shared/src/")),
          null,
          2,
        ),
      );
      fs.writeFileSync(
        base + "/base.css",
        (await stylesheet()) +
          "\n" +
          fs.readFileSync(base + "/studio.css", "utf8") +
          "\n" +
          fs.readFileSync(shared + "/studio.css", "utf8"),
      );
      console.log("UI built");
    })
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
}
