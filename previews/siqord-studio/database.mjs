// Isolated development cluster for the studio. Never use the project's database or .env.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
const state = path.resolve(import.meta.dirname, "../../build/siqord-studio");
fs.mkdirSync(state, { recursive: true });
const data = path.join(state, "local-db"),
  key = path.join(state, ".db-pass"),
  bin = process.env.STUDIO_PG_BIN || "C:/Program Files/PostgreSQL/17/bin";
const pg = (cmd, args, input) =>
  execFileSync(path.join(bin, cmd + ".exe"), args, {
    input,
    windowsHide: true,
    encoding: "utf8",
    timeout: 95000,
  });
const ctl = (...args) => pg("pg_ctl", ["-D", data, ...args]);
if (!fs.existsSync(key))
  fs.writeFileSync(key, crypto.randomBytes(24).toString("hex"), { flag: "wx", mode: 0o600 });
const pass = fs.readFileSync(key, "utf8").trim();
if (!fs.existsSync(path.join(data, "PG_VERSION")))
  pg(
    "initdb",
    ["-D", data, "-U", "studio", "--locale=C", "--encoding=UTF8", "-A", "scram-sha-256", "--pwfile=" + key],
    pass + "\n",
  );
if (process.argv.includes("--stop")) {
  console.log(ctl("stop"));
  process.exit();
}
let up = false;
try {
  up = ctl("status").includes("PID");
} catch {}
if (!up)
  execFileSync(
    path.join(bin, "pg_ctl.exe"),
    ["-D", data, "start", "-w", "-l", path.join(state, "database.log"), "-o", "-p 55487 -h 127.0.0.1"],
    { windowsHide: true, stdio: "ignore", timeout: 45000 },
  );
process.env.DATABASE_URL = "postgresql://studio:" + pass + "@127.0.0.1:55487/postgres";
process.env.AUTH_SECRET = crypto.createHmac("sha256", pass).update("studio-only").digest("hex");
process.env.LOCAL_STORAGE = "true";
