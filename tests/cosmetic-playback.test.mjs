import test from "node:test";
import assert from "node:assert/strict";
import { cosmeticSource, cosmeticPoster, isAnimatedIdentity } from "../packages/shared/src/lib/cosmetic-playback.ts";

const url = "/cosmetics/avatar-decorations/anim-fire.webp";
const still = "/cosmetics/avatar-decorations/still/anim-fire.webp";

test("visible decorations use single-frame files until hovered", () => {
  assert.equal(cosmeticSource(url, null, true, false, true, false), still);
  assert.equal(cosmeticSource(url, null, true, true, true, false), url);
  assert.equal(cosmeticSource(url, null, true, true, false, false), still);
  assert.equal(cosmeticPoster("/cosmetics/profile-effects/bg-01.webp"), "/cosmetics/profile-effects/still/bg-01.webp");
  assert.equal(cosmeticSource("/cosmetics/avatar-decorations/frame-01.webp", null, true, true, true, false),
    "/cosmetics/avatar-decorations/still/frame-01.webp");
});

test("hidden, offscreen and unrequested gallery items have no source", () => {
  for (const motion of [false, true]) {
    for (const hovered of [false, true]) {
      assert.equal(cosmeticSource(url, still, false, hovered, motion, false), undefined);
    }
    assert.equal(cosmeticSource(url, still, true, false, motion, true), undefined);
  }
  assert.equal(cosmeticSource(url, still, true, true, false, true), still);
});

test("missing and duplicate poster URLs never fall back to an animation", () => {
  for (const asset of ["/api/uploads/item.gif", "/api/uploads/item.webp", "/api/uploads/item.apng"]) {
    assert.equal(cosmeticPoster(asset), undefined);
    assert.equal(cosmeticPoster(asset, asset), undefined);
    assert.equal(cosmeticPoster(asset, "/api/uploads/a.gif"), undefined);
    assert.equal(cosmeticPoster(asset, "/api/uploads/item-static.webp"), "/api/uploads/item-static.webp");
  }
  const crop = "/api/uploads/123-xyz-banner-1776272882000.webp";
  assert.equal(cosmeticPoster(crop), crop);
});

test("animated server icons and avatars are distinguished from normal photos", () => {
  assert.equal(isAnimatedIdentity("https://example.org/a.GIF?cache=1"), true);
  assert.equal(isAnimatedIdentity("/api/uploads/old.apng"), true);
  assert.equal(isAnimatedIdentity(url), true);
  assert.equal(isAnimatedIdentity("/api/uploads/u-avatar-1776.webp"), false);
  assert.equal(isAnimatedIdentity("/api/uploads/photo.jpg"), false);
});
