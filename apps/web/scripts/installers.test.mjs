import test from "node:test";
import assert from "node:assert/strict";
import { selectInstaller, stable } from "../src/lib/installers.mjs";

const release = (version, format = "setup") => ({
  tag_name: "v" + version,
  assets: [{ name: "siqord-v" + version + "-windows-" + format + ".exe", state: "uploaded", size: 100 }],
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
