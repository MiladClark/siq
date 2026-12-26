import assert from "node:assert/strict";
import test from "node:test";
import { computeCustomSurfaceTokens } from "../packages/shared/src/lib/surface-colors.ts";

const defaults = {
  primaryHex: null, secondaryHex: null, accentHex: "#ff9159",
  mode: "dark", strengthPct: 65, angleDeg: 135,
};

test("changing just the accent leaves preset surfaces alone", () => {
  assert.equal(computeCustomSurfaceTokens(defaults), null);
  assert.equal(computeCustomSurfaceTokens({ ...defaults, primaryHex: "#oops" }), null);
});

test("solid surfaces honor exact colors in both modes, including true black", () => {
  for (const mode of ["light", "dark"]) {
    for (const color of ["#000000", "#ffffff", "#322412"]) {
      for (const strengthPct of [0, 65, 100]) {
        const surfaces = computeCustomSurfaceTokens({
          ...defaults, mode, primaryHex: color, secondaryHex: color, strengthPct,
        });
        for (const name of ["frame", "sidebar", "content", "dock", "frameBg", "sidebarBg", "contentBg", "dockBg"]) {
          assert.equal(surfaces[name], color);
        }
        assert.equal(surfaces.tone, color === "#ffffff" ? "light" : "dark");
      }
    }
  }
});

test("gradient intensity interpolates from the start without shifting the chosen endpoints", () => {
  const gradient = strengthPct => computeCustomSurfaceTokens({
    ...defaults, primaryHex: "#000000", secondaryHex: "#FFFFFF", angleDeg: -90, strengthPct,
  });
  assert.equal(gradient(0).contentBg, "#000000");
  assert.equal(gradient(50).contentBg, "linear-gradient(270deg, #000000, #808080)");
  assert.equal(gradient(100).contentBg, "linear-gradient(270deg, #000000, #ffffff)");
});
