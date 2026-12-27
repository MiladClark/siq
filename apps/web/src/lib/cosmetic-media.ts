import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type CosmeticSlot = "nameplate" | "avatarDecoration" | "profileEffect";

export const MAX_COSMETIC_RAW_BYTES = 6 * 1024 * 1024; // 6 MB raw upload

const SLOT_CONFIG: Record<
  CosmeticSlot,
  { scale: string; fps: number; maxSec: number; quality: number }
> = {
  nameplate: {
    scale: "scale=280:64:force_original_aspect_ratio=increase,crop=280:64",
    fps: 12,
    maxSec: 5,
    quality: 68,
  },
  avatarDecoration: {
    scale: "scale=160:160:force_original_aspect_ratio=decrease,pad=160:160:(ow-iw)/2:(oh-ih)/2:color=black@0",
    fps: 12,
    maxSec: 4,
    quality: 74,
  },
  profileEffect: {
    scale: "scale=360:480:force_original_aspect_ratio=decrease",
    fps: 15,
    maxSec: 5,
    quality: 70,
  },
};

function safeExt(name: string, contentType: string): string {
  const raw = path.extname(name).toLowerCase();
  if ([".gif", ".webp", ".png", ".apng", ".jpg", ".jpeg", ".mp4", ".webm"].includes(raw)) {
    return raw === ".apng" ? ".png" : raw;
  }
  if (contentType.includes("gif")) return ".gif";
  if (contentType.includes("webp")) return ".webp";
  if (contentType.includes("webm")) return ".webm";
  if (contentType.includes("mp4")) return ".mp4";
  if (contentType.includes("jpeg")) return ".jpg";
  return ".png";
}

export async function compressCosmeticMedia(opts: {
  slot: CosmeticSlot;
  rawBuffer: Buffer;
  originalName: string;
  contentType: string;
}): Promise<{
  animatedBuffer: Buffer;
  animatedExt: string;
  animatedContentType: string;
  staticBuffer: Buffer;
  staticExt: string;
  staticContentType: string;
  compressed: boolean;
}> {
  const cfg = SLOT_CONFIG[opts.slot];
  const ext = safeExt(opts.originalName, opts.contentType);
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "siq-cos-"));
  const inputPath = path.join(tmpDir, `in${ext}`);
  const outAnimPath = path.join(tmpDir, "out.webp");
  const outStaticPath = path.join(tmpDir, "static.webp");

  try {
    await writeFile(inputPath, opts.rawBuffer);

    // 1. Animated WebP (looping, alpha-preserved, trimmed <= maxSec, lightweight for WebView2)
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-i",
        inputPath,
        "-t",
        String(cfg.maxSec),
        "-an",
        "-map_metadata",
        "-1",
        "-vf",
        `fps=${cfg.fps},${cfg.scale}`,
        "-c:v",
        "libwebp",
        "-lossless",
        "0",
        "-compression_level",
        "4",
        "-q:v",
        String(cfg.quality),
        "-loop",
        "0",
        "-preset",
        "default",
        outAnimPath,
      ],
      { timeout: 25_000 }
    );

    // 2. Single-frame static WebP shown inside Member List when not hovered (near-zero RAM)
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-i",
        inputPath,
        "-vf",
        cfg.scale,
        "-vframes",
        "1",
        "-c:v",
        "libwebp",
        "-q:v",
        "70",
        outStaticPath,
      ],
      { timeout: 10_000 }
    );

    const [animatedBuffer, staticBuffer] = await Promise.all([
      readFile(outAnimPath),
      readFile(outStaticPath),
    ]);

    return {
      animatedBuffer,
      animatedExt: ".webp",
      animatedContentType: "image/webp",
      staticBuffer,
      staticExt: ".webp",
      staticContentType: "image/webp",
      compressed: true,
    };
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === "ENOENT") {
      // Local dev without ffmpeg: accept images <= 2 MB directly
      if (opts.contentType.startsWith("video/") || [".mp4", ".webm"].includes(ext)) {
        throw new Error("Video cosmetics require ffmpeg on the server. Upload a GIF, WebP, or PNG.");
      }
      if (opts.rawBuffer.byteLength > 2 * 1024 * 1024) {
        throw new Error("Server ffmpeg unavailable; please upload an image under 2 MB.");
      }
      const mime = opts.contentType.startsWith("image/") ? opts.contentType : "image/webp";
      return {
        animatedBuffer: opts.rawBuffer,
        animatedExt: ext,
        animatedContentType: mime,
        staticBuffer: opts.rawBuffer,
        staticExt: ext,
        staticContentType: mime,
        compressed: false,
      };
    }
    throw new Error("Could not process cosmetic file. Try GIF, WebP, PNG, or short WebM/MP4.");
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
