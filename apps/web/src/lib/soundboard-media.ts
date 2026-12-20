import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const MAX_SOUNDBOARD_RAW_BYTES = 5 * 1024 * 1024; // 5 MB raw upload cap
export const MAX_SOUNDBOARD_DURATION_SEC = 7.0;
export const MAX_SOUNDS_PER_SERVER = 36;

export interface CompressedSoundResult {
  buffer: Buffer;
  ext: string;
  contentType: string;
  durationMs: number;
  compressed: boolean;
}

const ALLOWED_EXT_MIME: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".webm": "audio/webm",
  ".flac": "audio/flac",
};

function sanitizeExt(fileName: string, contentType: string): string {
  const ext = path.extname(fileName).toLowerCase();
  if (ALLOWED_EXT_MIME[ext]) return ext;
  if (contentType.includes("mpeg") || contentType.includes("mp3")) return ".mp3";
  if (contentType.includes("ogg") || contentType.includes("opus")) return ".ogg";
  if (contentType.includes("wav")) return ".wav";
  if (contentType.includes("mp4") || contentType.includes("m4a")) return ".m4a";
  if (contentType.includes("aac")) return ".aac";
  if (contentType.includes("webm")) return ".webm";
  if (contentType.includes("flac")) return ".flac";
  return ".mp3";
}

/**
 * Compresses & trims any uploaded audio clip into an ultra-compact mono 24 kHz 24 kbps OGG Opus
 * (~21 KB for a full 7-second clip) with crisp voice/music quality and Discord-style playback.
 * Falls back cleanly to mono 24 kHz 32 kbps MP3 if `libopus` is unavailable in the local ffmpeg build,
 * and to storing the client-pre-trimmed file if `ffmpeg` is not installed locally.
 */
export async function compressSoundboardAudio(params: {
  rawBuffer: Buffer;
  originalName: string;
  contentType: string;
  startSec: number;
  durationSec: number;
}): Promise<CompressedSoundResult> {
  const safeStart = Math.max(0, Math.min(3600, Number.isFinite(params.startSec) ? params.startSec : 0));
  const safeDuration = Math.max(
    0.2,
    Math.min(
      MAX_SOUNDBOARD_DURATION_SEC,
      Number.isFinite(params.durationSec) && params.durationSec > 0
        ? params.durationSec
        : MAX_SOUNDBOARD_DURATION_SEC
    )
  );
  const inExt = sanitizeExt(params.originalName, params.contentType);
  const tmpDir = os.tmpdir();
  const id = randomUUID();
  const inPath = path.join(tmpDir, `siq-sb-in-${id}${inExt}`);
  const outPathOgg = path.join(tmpDir, `siq-sb-out-${id}.ogg`);
  const outPathMp3 = path.join(tmpDir, `siq-sb-out-${id}.mp3`);

  const baseArgs = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-ss",
    safeStart.toFixed(3),
    "-t",
    safeDuration.toFixed(3),
    "-i",
    inPath,
    "-vn",
    "-map_metadata",
    "-1",
    "-ac",
    "1",
    "-ar",
    "24000",
    "-af",
    "alimiter=limit=0.95",
  ];

  async function probeDurationMs(filePath: string): Promise<number> {
    let durationMs = Math.round(safeDuration * 1000);
    try {
      const { stdout } = await execFileAsync(
        "ffprobe",
        [
          "-v",
          "error",
          "-show_entries",
          "format=duration",
          "-of",
          "default=noprint_wrappers=1:nokey=1",
          filePath,
        ],
        { timeout: 5_000, windowsHide: true }
      );
      const parsedSec = parseFloat(stdout.trim());
      if (Number.isFinite(parsedSec) && parsedSec > 0) {
        durationMs = Math.min(
          Math.round(MAX_SOUNDBOARD_DURATION_SEC * 1000),
          Math.round(parsedSec * 1000)
        );
      }
    } catch {
      // keep estimated duration
    }
    return durationMs;
  }

  try {
    await writeFile(inPath, params.rawBuffer);

    // Primary: OGG Opus 24 kbps VBR (~21 KB for 7s)
    try {
      await execFileAsync(
        "ffmpeg",
        [
          ...baseArgs,
          "-c:a",
          "libopus",
          "-b:a",
          "24k",
          "-vbr",
          "on",
          "-compression_level",
          "10",
          "-application",
          "audio",
          outPathOgg,
        ],
        { timeout: 15_000, windowsHide: true }
      );
      const outBuf = await readFile(outPathOgg);
      if (outBuf.byteLength === 0) {
        throw new Error("Empty ffmpeg OGG Opus output.");
      }
      return {
        buffer: outBuf,
        ext: ".ogg",
        contentType: "audio/ogg",
        durationMs: await probeDurationMs(outPathOgg),
        compressed: true,
      };
    } catch (opusErr) {
      const oe = opusErr as { code?: string };
      if (oe?.code === "ENOENT") {
        throw opusErr;
      }
      // Fallback: MP3 32 kbps if libopus is unavailable in this ffmpeg build
    }

    await execFileAsync(
      "ffmpeg",
      [...baseArgs, "-c:a", "libmp3lame", "-b:a", "32k", outPathMp3],
      { timeout: 15_000, windowsHide: true }
    );

    const outBuf = await readFile(outPathMp3);
    if (outBuf.byteLength === 0) {
      throw new Error("Empty ffmpeg output.");
    }

    return {
      buffer: outBuf,
      ext: ".mp3",
      contentType: "audio/mpeg",
      durationMs: await probeDurationMs(outPathMp3),
      compressed: true,
    };
  } catch (err) {
    const e = err as { code?: string };
    // Only fall back when ffmpeg binary is missing (e.g. local Windows dev without ffmpeg).
    if (e?.code === "ENOENT") {
      if (params.rawBuffer.byteLength > 512 * 1024) {
        throw new Error(
          "Audio compression (ffmpeg) is unavailable and this clip exceeds 512 KB. Trim it shorter or install ffmpeg."
        );
      }
      return {
        buffer: params.rawBuffer,
        ext: inExt,
        contentType: ALLOWED_EXT_MIME[inExt] ?? (params.contentType || "audio/mpeg"),
        durationMs: Math.round(safeDuration * 1000),
        compressed: false,
      };
    }
    throw new Error("Could not process this audio file. Try a standard MP3, WAV, M4A, or OGG clip.");
  } finally {
    await Promise.allSettled([
      rm(inPath, { force: true }),
      rm(outPathOgg, { force: true }),
      rm(outPathMp3, { force: true }),
    ]);
  }
}
