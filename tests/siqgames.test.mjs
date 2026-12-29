import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";

// Resolve the same TS aliases and extensionless route imports used by Next.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) specifier = new URL("../apps/web/src/" + specifier.slice(2) + ".ts", import.meta.url).href;
    if (specifier.startsWith("@siq/shared/")) specifier = new URL("../packages/shared/src/" + specifier.slice(12) + ".ts", import.meta.url).href;
    if (specifier.endsWith("/app/route")) specifier += ".ts";
    return next(specifier, context);
  },
});
const { listPluginCatalog, buildPluginBundle } = await import("../apps/web/src/lib/plugins-catalog.ts");
const { GET } = await import("../apps/web/src/app/api/plugins/siqgames/app/route.ts");
hooks.deregister();

test("SiqGames is the only installable game and ships metadata only", () => {
  const games = listPluginCatalog().filter(plugin => plugin.kind === "game");
  assert.deepEqual(games.map(g => g.id), ["siqgames"]);
  const bundle = buildPluginBundle("siqgames");
  const { runtime } = JSON.parse(bundle.body);
  assert.equal(runtime.entryPath, "/api/plugins/siqgames/app");
  assert.equal(runtime.sessionPath, "/api/games/session");
  assert.ok(bundle.sizeBytes < 4096);
});

test("game documents stay inert until selection and keep their own IDs and artwork", async () => {
  const html = await (await GET()).text();
  assert.deepEqual([...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]), ["/activities/siqgames/hub.js"]);
  const entries = JSON.parse(html.match(/<script id="entries" type="application\/json">([^<]+)<\/script>/)[1]);
  assert.deepEqual(entries.map(e => e.id).sort(), ["monopoly", "siqammon", "siqhokm", "siqpoker"]);
  for (const { html: document, id, art } of entries) {
    assert.ok(existsSync(new URL("../apps/web/public/activities/catalog/" + art + ".svg", import.meta.url)));
    assert.ok(document.includes("/activities/" + (id === "monopoly" ? "siqopoly" : id) + "/"));
    assert.match(document, /\/game\.js"/);
  }
});
