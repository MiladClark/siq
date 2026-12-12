import { fetchAndroidRelease } from "@/lib/android-release.mjs";

// Share one verified download between concurrent requests when the build ran offline.
let release: Promise<ArrayBuffer> | undefined;

export async function GET() {
  try {
    release ??= fetchAndroidRelease().catch((error) => {
      release = undefined;
      throw error;
    });
    const bytes = await release;
    return new Response(bytes, {
      headers: {
        "Content-Type": "application/vnd.android.package-archive",
        "Content-Disposition": 'attachment; filename="siqord.apk"',
        "Content-Length": String(bytes.byteLength),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("Android download temporarily unavailable.", {
      status: 503,
      headers: { "Content-Disposition": "inline", "Cache-Control": "no-store" },
    });
  }
}
