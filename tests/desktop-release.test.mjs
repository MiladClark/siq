import assert from "node:assert/strict";
import test from "node:test";
import { selectInstaller, stable } from "../apps/web/src/lib/installers.mjs";

const sha256 = "a".repeat(64);
const setup = version => `siqord-v${version}-windows-setup.exe`;
const release = version => ({
  tag_name: "v" + version,
  prerelease: true,
  assets: [{ name: setup(version), size: 123, state: "uploaded", digest: "sha256:" + sha256 }],
});

test("desktop updates select the newest published, verifiable Windows setup", () => {
  const incomplete = release("1.0.2");
  delete incomplete.assets[0].digest;
  const wrongFile = release("1.0.3");
  wrongFile.assets[0].name = setup("1.0.1");
  const draft = { ...release("1.0.4"), draft: true };
  assert.equal(selectInstaller([incomplete, wrongFile, draft]), stable);
  const current = selectInstaller([draft, release("1.0.1"), incomplete, release("1.0.0")]);
  assert.equal(current.version, "1.0.1");
  assert.equal(current.sha256, sha256);
  assert.equal(current.fileName, setup("1.0.1"));
});

test("a rate-limited release API can still update a cached beta using its manifest", async t => {
  const { newestInstaller } = await import("../apps/web/src/lib/installers.mjs?fallback");
  const manifest = { version: "1.0.1", fileName: setup("1.0.1"), sizeBytes: 123, sha256 };
  let limited = false;
  t.mock.method(globalThis, "fetch", async url => {
    if (!limited) return Response.json([release("1.0.0")]);
    if (url.endsWith("/download/v1.0.1/latest.json")) return Response.json(manifest);
    return new Response(null, { status: 429 });
  });
  assert.equal((await newestInstaller()).version, "1.0.0");
  limited = true;
  assert.deepEqual(await newestInstaller(true), manifest);
});
