import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { googleConfig, startGoogle } from "@/lib/google-auth";

export async function POST(request: Request) {
  const config = googleConfig();
  if (!config) return new Response("Google sign-in is not configured.", { status: 503 });
  if (request.headers.get("origin") !== config.origin) {
    return new Response("Open siqord at its configured address to sign in.", { status: 403 });
  }
  if (await getCurrentUser()) return NextResponse.redirect(config.origin, 303);
  const url = await startGoogle(config, await request.formData());
  return NextResponse.redirect(url, { status: 303, headers: { "Cache-Control": "no-store" } });
}
