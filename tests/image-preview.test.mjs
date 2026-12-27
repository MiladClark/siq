import assert from "node:assert/strict";
import test from "node:test";
import { imagePreviewProps } from "../packages/shared/src/lib/image-preview.ts";

test("desktop previews request a bounded image while preserving the original upload URL", () => {
  const path = "/api/uploads/123-%D8%B3.webp";
  const original = "https://example.org" + path;
  for (const width of [128, 640]) {
    const props = imagePreviewProps(path, original, width);
    const url = new URL(props.src);
    assert.equal(url.origin, "https://example.org");
    assert.equal(url.pathname, "/_next/image");
    assert.equal(url.searchParams.get("url"), path);
    assert.equal(url.searchParams.get("w"), String(width));
    let writes = 0;
    let src = props.src;
    const currentTarget = { get src() { return src; }, set src(value) { writes++; src = value; } };
    props.onError({ currentTarget });
    props.onError({ currentTarget });
    assert.equal(src, original);
    assert.equal(writes, 1);
  }
});

test("web paths, animation, non-image attachments and external sources pass through", () => {
  for (const path of ["/api/uploads/avatar.gif", "/api/uploads/voice.mp3", "/api/uploads/icon.svg",
    "/other/avatar.png", "https://example.org/photo.jpg", "blob:local", "data:image/png;base64,AAA"]) {
    const src = path.startsWith("/") ? "https://example.org" + path : path;
    assert.deepEqual(imagePreviewProps(path, src, 128), { src });
  }
  const local = "/api/uploads/abc.webp";
  assert.deepEqual(imagePreviewProps(local, local, 640), { src: local });
});
