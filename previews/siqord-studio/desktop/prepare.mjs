import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const studio = path.resolve(import.meta.dirname, ".."),
  root = path.resolve(studio, "../..");
const client = path.join(import.meta.dirname, "build", "client");
fs.mkdirSync(path.join(client, "engine"), { recursive: true });
const webRequire = createRequire(root + "/apps/web/package.json");
const es = createRequire(webRequire.resolve("drizzle-kit/api"))("esbuild");
es.buildSync({
  entryPoints: [import.meta.dirname + "/controls.jsx"],
  outfile: client + "/controls.js",
  minify: true,
  nodePaths: [root + "/packages/shared/node_modules"],
  bundle: true,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
for (const name of ["studio.js", "base.css", "api.cjs"])
  fs.copyFileSync(path.join(studio, "build", name), path.join(client, "engine", name));
const read = (name) => fs.readFileSync(path.join(studio, name), "utf8");
fs.writeFileSync(client + "/workspace.css", read("workspace.css") + "\n" + read("desktop/window.css"));
fs.writeFileSync(
  client + "/workspace.html",
  read("workspace.html")
    .replace("Siqord · Studio", "Siqord Studio")
    .replace("</body>", '<div id="windowTools"></div><script src="/controls.js"></script></body>'),
);
fs.copyFileSync(path.join(studio, "serve.mjs"), path.join(client, "service.mjs"));
fs.writeFileSync(path.join(client, "studio-root.txt"), studio);
console.log("Prepared desktop UI");
