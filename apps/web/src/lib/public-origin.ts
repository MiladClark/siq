import type { NextRequest } from "next/server";

/**
 * The origin the client actually used. Behind a reverse proxy (Coolify/Traefik) the standalone
 * server sees its own bind address, so `request.nextUrl.origin` is e.g. `https://0.0.0.0:3100`.
 * Prefer the forwarded host the proxy sets and fall back to nextUrl when it is missing or malformed.
 */
export function getPublicOrigin(request: NextRequest): string {
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))
    ?.split(",")[0]
    ?.trim();
  if (!host || !/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) return request.nextUrl.origin;

  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto =
    forwardedProto === "http" || forwardedProto === "https"
      ? forwardedProto
      : request.nextUrl.protocol.replace(":", "");
  return `${proto}://${host}`;
}
