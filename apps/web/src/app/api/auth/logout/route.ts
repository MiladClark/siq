import { NextResponse } from "next/server";
import { isDesktopRequest } from "@siq/shared/lib/desktop-origin";
import { clearSessionCookie, revokeDeviceSession } from "@/lib/auth";

export async function POST(request: Request) {
  if (isDesktopRequest(request.headers)) await revokeDeviceSession(request);
  else await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
