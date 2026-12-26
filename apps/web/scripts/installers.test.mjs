import test from "node:test";
import assert from "node:assert/strict";
import { selectInstaller, stable } from "../src/lib/installers.mjs";

const release = (version, format = "setup") => ({
  tag_name: "v" + version,
  assets: [{ name: "siqord-v" + version + "-windows-" + format + ".exe", state: "uploaded", size: 100, digest: "sha256:" + "a".repeat(64) }],
});

test("stable stays pinned when newer releases have no usable installer", () => {
  const draft = { ...release("0.9.4"), draft: true };
  const partial = release("0.9.3");
  partial.assets[0].state = "starter";
  assert.equal(selectInstaller([draft, partial, release("0.9.2", "portable"), release("0.9.0")]), stable);
  assert.equal(stable.fileName, "siqord-v0.9.1-windows-setup.exe");
});

test("a published prerelease is downloadable separately from the original setup", () => {
  const latest = selectInstaller([release("0.9.2"), { ...release("0.10.0-beta.10"), prerelease: true },
    release("0.10.0-beta.2"), release("0.10.0", "portable")]);
  assert.equal(latest.version, "0.10.0-beta.10");
  assert.equal(latest.fileName, "siqord-v0.10.0-beta.10-windows-setup.exe");
  assert.equal(stable.version, "0.9.1");
});

test("a mismatched setup is never offered under a different version", () => {
  assert.equal(selectInstaller([{ ...release("0.9.1"), tag_name: "v0.9.5" }]), stable);
});

test("a later installer moves Beta and leaves Stable unchanged", () => {
  const first = { ...release("1.0.0"), prerelease: true };
  assert.equal(selectInstaller([first, release("0.9.1")]).version, "1.0.0");
  assert.equal(selectInstaller([release("1.0.1"), first, release("1.0.2", "portable")]).version, "1.0.1");
  assert.equal(stable.version, "0.9.1");
});

test("a new beta becomes the website download even after the release list is rate limited", async t => {
  const { newestInstaller } = await import("../src/lib/installers.mjs?feed");
  const manifest = version => ({ version, fileName: "siqord-v" + version + "-windows-setup.exe",
    sizeBytes: 12345, sha256: "a".repeat(64) });
  t.mock.method(globalThis, "fetch", async url => {
    if (url.endsWith("releases.atom")) return new Response(
      '<feed><entry><link href="https://github.com/MiladClark/siq/releases/tag/v1.7.4" /></entry>' +
      '<entry><link href="https://github.com/MiladClark/siq/releases/tag/v1.7.3" /></entry></feed>');
    if (url.endsWith("/v1.7.4/latest.json")) return Response.json(manifest("9.9.9"));
    if (url.endsWith("/v1.7.3/latest.json")) return Response.json(manifest("1.7.3"));
    return new Response(null, { status: 429 });
  });
  assert.equal((await newestInstaller()).version, "1.7.3");
});

test("the public release label updates with the installer and preserves its channel", async t => {
  const { newestInstaller } = await import("../src/lib/installers.mjs?cache");
  let now = 1000;
  t.mock.method(Date, "now", () => now);
  let builds = [release("1.0.1")];
  t.mock.method(globalThis, "fetch", async () => Response.json(builds));
  assert.equal((await newestInstaller()).version, "1.0.1");
  builds = [{ ...release("1.0.2"), prerelease: true }, ...builds];
  now += 61000;
  const current = await newestInstaller();
  assert.equal(current.version, "1.0.2");
  assert.equal(current.prerelease, true);
  assert.equal(current.fileName, "siqord-v1.0.2-windows-setup.exe");
});
