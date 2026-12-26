import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { findDetectableGame, renderGameIconSvg } from "@/lib/game-catalog";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const cleanId = id.replace(/\.(webp|png|svg)$/i, "").trim().toLowerCase();
  const game = findDetectableGame(cleanId);
  if (!game) {
    return NextResponse.json({ error: "Game icon not found." }, { status: 404 });
  }

  // Prefer a real compressed WebP/PNG icon if dropped in public/plugins/game-activity/icons/
  const publicDir = path.join(process.cwd(), "public", "plugins", "game-activity", "icons");
  for (const [ext, contentType] of [
    ["webp", "image/webp"],
    ["png", "image/png"],
  ] as const) {
    try {
      const fileBytes = await fs.readFile(path.join(publicDir, `${game.id}.${ext}`));
      return new Response(new Uint8Array(fileBytes), {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    } catch {
      // Fall back to lightweight SVG badge below
    }
  }

  const svg = renderGameIconSvg(game);
  return new Response(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
