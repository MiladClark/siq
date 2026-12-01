// Creates the database tables on an empty database, then exits.
// Runs as the one-shot `migrate` service in docker-compose.coolify.yml. Once the
// `users` table exists it does nothing, so later deploys never touch existing data;
// the app's ensureAppSchema() applies its own additive changes at runtime.
import { execFileSync } from "node:child_process";
import pg from "pg";

const url = process.env.DATABASE_URL?.trim();
if (!url) {
  console.error("[db-bootstrap] DATABASE_URL is not set");
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
const { rows } = await client.query("SELECT to_regclass('public.users') AS users");
await client.end();

if (rows[0]?.users) {
  console.log("[db-bootstrap] schema already present, nothing to do");
  process.exit(0);
}

console.log("[db-bootstrap] empty database, creating tables with drizzle-kit push");
execFileSync("node_modules/.bin/drizzle-kit", ["push", "--force"], { stdio: "inherit" });
console.log("[db-bootstrap] done");
