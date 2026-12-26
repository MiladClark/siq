import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const ALLOWED_ROOTS = new Set(["avatar-decorations", "profile-effects"]);
const CONTENT_TYPES: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
};

export async function GET(
  _req: Request,
  context: { params: Promise<{ path: string[] }> }
) {
  const segments = (await context.params).path ?? [];
  if (segments.length < 2 || segments.length > 4) {
    return NextResponse.json({ error: "Invalid asset path." }, { status: 400 });
  }
  const [root, ...rest] = segments;
  if (!ALLOWED_ROOTS.has(root)) {
    return NextResponse.json({ error: "Invalid asset category." }, { status: 400 });
  }
  if (rest.some((s) => !s || s === "." || s === ".." || s.includes("\\") || s.includes("/"))) {
    return NextResponse.json({ error: "Invalid asset path." }, { status: 400 });
  }

  const baseDir = path.resolve(process.cwd(), "public", "cosmetics", root);
  const targetPath = path.resolve(baseDir, ...rest);
  if (!targetPath.startsWith(baseDir + path.sep)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const ext = path.extname(targetPath).toLowerCase();
  const contentType = CONTENT_TYPES[ext];
  if (!contentType) {
    return NextResponse.json({ error: "Unsupported asset type." }, { status: 415 });
  }

  try {
    const bytes = await fs.readFile(targetPath);
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json({ error: "Asset not found." }, { status: 404 });
  }
}
