import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { Module } from "node:module";
import { pathToFileURL } from "node:url";
const desktop = process.argv[2] === "--desktop";
const studio = desktop ? path.resolve(process.argv[3]) : import.meta.dirname;
const root = path.resolve(studio, "../..");
const assets = studio + "/build/assets",
  base = desktop ? import.meta.dirname + "/engine" : studio + "/build";
const runtime = root + "/build/siqord-studio/engine/runtime";
const port = desktop ? 4189 : 4178,
  host = "127.0.0.1:" + port;
const cookie = "studio_" + port + "_session=";
if (desktop) process.stdin.on("end", () => process.exit(0)).resume();
for (const k of Object.keys(process.env))
  if (/^(DATABASE_|AUTH_|LIVEKIT_|BLOB_|SIQOTIFY_|NEXT_PUBLIC_|GOOGLE_|SUPER_ADMIN|PG[A-Z])/.test(k))
    delete process.env[k];
process.env.NODE_PATH = root + "/apps/web/node_modules";
Module._initPaths();
process.env.NEXT_PUBLIC_LIVEKIT_URL = "ws://" + host;
await import(pathToFileURL(studio + "/database.mjs"));
fs.mkdirSync(runtime, { recursive: true });
process.chdir(runtime);
const { default: api } = await import(pathToFileURL(base + "/api.cjs"));
const types = {
  ".wasm": "application/wasm",
  ".js": "application/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".webp": "image/webp",
  ".png": "image/png",
  ".wav": "audio/wav",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".jpg": "image/jpeg",
  ".json": "application/json",
};

const server = http
  .createServer(async (req, res) => {
    try {
      if (
        req.headers.host !== host ||
        (req.headers.origin && req.headers.origin !== "http://" + host) ||
        (req.headers["sec-fetch-site"] === "cross-site" && req.headers["sec-fetch-mode"] !== "navigate")
      ) {
        res.writeHead(403);
        res.end();
        return;
      }
      const input = new URL(req.url, "http://" + host),
        p = input.pathname;
      if (input.host !== host) throw Error("Host");
      if (p.startsWith("/api/") || p === "/studio/session" || p === "/studio/rooms") {
        const opt = {
          headers: {
            ...req.headers,
            cookie: (req.headers.cookie || "")
              .replace(/(?:^|; *)siq_session=[^;]*/g, "")
              .replace(cookie, "siq_session="),
          },
          method: req.method,
        };
        if (!["GET", "HEAD"].includes(req.method)) {
          opt.body = req;
          opt.duplex = "half";
        }
        const result = await api.handle(input.href, opt);
        res.writeHead(result.status, {
          ...Object.fromEntries(result.headers),
          "cache-control": "no-store",
          "set-cookie": result.headers.getSetCookie().map((s) => s.replace(/^siq_session=/, cookie)),
        });
        res.end(Buffer.from(await result.arrayBuffer()));
        return;
      }
      let file;
      if (p === "/" || p === "/siqadmin" || p.startsWith("/invite/"))
        file = import.meta.dirname + "/workspace.html";
      else if (["/studio.js", "/base.css"].includes(p)) file = base + p;
      else if (/^\/studio\/face[0-3]\.webp$/.test(p)) file = studio + "/public/crew.webp";
      else if (/^\/studio\/server[0-3]\.png$/.test(p)) file = studio + "/public/art.png";
      else if (desktop && p === "/controls.js") file = import.meta.dirname + p;
      else if (p === "/geist-latin.woff2")
        file = root + "/packages/shared/src/components/music/siqotify/fonts/geist-latin.woff2";
      else if (/^\/icons\/[\w.-]+$/.test(p) && !p.includes("..")) file = root + "/apps/web/public" + p;
      else if (p === "/studio.css") file = import.meta.dirname + "/workspace.css";
      else if (/^\/(crew.webp|art.png|ronin.png)$/.test(p)) file = studio + "/public" + p;
      else if (/^\/(cosmetics|sounds|audio-worklets)\/[\w./-]+$/.test(p) && !p.includes(".."))
        file = assets + p;
      if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, {
        "content-type": types[path.extname(file)] || "application/octet-stream",
        "cache-control": "no-store",
        "Content-Security-Policy":
          (desktop ? "connect-src 'self' ipc: http://ipc.localhost; " : "") +
          "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; worker-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; frame-ancestors 'none'",
        "X-Content-Type-Options": "nosniff",
      });
      fs.createReadStream(file).pipe(res);
    } catch (err) {
      console.error(err.message);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  })
  .on("listening", () => console.log("Studio http://" + host))
  .on("error", (err) => {
    console.error(err.message);
    process.exit(1);
  });
// Initialize the database before exposing the UI.

api
  .setup()
  .then(() => server.listen(port, "127.0.0.1"))
  .catch((e) => {
    console.error(e.message, e.cause?.message);
    process.exit(1);
  });
