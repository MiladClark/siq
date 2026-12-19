import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import type { LinkPreviewData } from "@siq/shared/lib/types";

export const dynamic = "force-dynamic";

const MAX_URL_LENGTH = 2048;
const MAX_REDIRECTS = 3;
const MAX_HTML_BYTES = 128 * 1024;
const FETCH_TIMEOUT_MS = 5000;
const CACHE_MAX_ENTRIES = 200;
const HIT_TTL_MS = 30 * 60 * 1000;
const MISS_TTL_MS = 5 * 60 * 1000;

const previewCache = new Map<string, { value: LinkPreviewData | null; expiresAt: number }>();

function getCached(key: string): { hit: true; value: LinkPreviewData | null } | { hit: false } {
  const entry = previewCache.get(key);
  if (!entry) return { hit: false };
  if (Date.now() >= entry.expiresAt) {
    previewCache.delete(key);
    return { hit: false };
  }
  // Refresh LRU order
  previewCache.delete(key);
  previewCache.set(key, entry);
  return { hit: true, value: entry.value };
}

function setCached(key: string, value: LinkPreviewData | null): void {
  previewCache.delete(key);
  previewCache.set(key, {
    value,
    expiresAt: Date.now() + (value ? HIT_TTL_MS : MISS_TTL_MS),
  });
  while (previewCache.size > CACHE_MAX_ENTRIES) {
    const oldest = previewCache.keys().next().value;
    if (oldest === undefined) break;
    previewCache.delete(oldest);
  }
}

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const kind = isIP(ip);
  if (kind === 4) return isPrivateIPv4(ip);
  if (kind !== 6) return true;
  if (ip === "::" || ip === "::1" || ip === "0:0:0:0:0:0:0:1" || ip === "0:0:0:0:0:0:0:0") {
    return true;
  }
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(ip)) return true;
  if (ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe8") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb") || ip.startsWith("ff")) {
    return true;
  }
  return false;
}

async function validatePublicUrl(raw: string): Promise<URL | null> {
  if (!raw || raw.length > MAX_URL_LENGTH) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return null;
  }

  const cleanHost = host.replace(/^\[|\]$/g, "");
  if (isIP(cleanHost)) {
    return isPrivateIp(cleanHost) ? null : parsed;
  }

  try {
    const records = await lookup(cleanHost, { all: true, verbatim: true });
    if (records.length === 0) return null;
    if (records.some((r) => isPrivateIp(r.address))) return null;
  } catch {
    return null;
  }

  return parsed;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    });
}

function cleanText(value: string | null | undefined, maxLen: number): string | null {
  if (!value) return null;
  const cleaned = decodeHtmlEntities(value).replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1).trimEnd()}…` : cleaned;
}

function extractMetaTags(html: string): Map<string, string> {
  const tags = new Map<string, string>();
  const metaRe = /<meta\s+([^>]*?)>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaRe.exec(html)) !== null) {
    const attrsText = match[1];
    const attrs: Record<string, string> = {};
    const attrRe = /([a-zA-Z0-9:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRe.exec(attrsText)) !== null) {
      const key = attrMatch[1].toLowerCase();
      const val = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? "";
      attrs[key] = val;
    }
    const name = (attrs.property || attrs.name || "").toLowerCase().trim();
    const content = attrs.content?.trim();
    if (name && content && !tags.has(name)) {
      tags.set(name, content);
    }
  }
  return tags;
}

function extractTitleTag(html: string): string | null {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? match[1] : null;
}

function resolveSafeHttpUrl(raw: string | null | undefined, base: URL): string | null {
  if (!raw) return null;
  const decoded = decodeHtmlEntities(raw).trim();
  if (!decoded || decoded.startsWith("data:") || decoded.startsWith("javascript:")) return null;
  try {
    const resolved = new URL(decoded, base);
    if (resolved.protocol !== "https:" && resolved.protocol !== "http:") return null;
    if (resolved.username || resolved.password) return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

function extractYouTubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^www\.|^m\./, "");
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0];
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const v = url.searchParams.get("v");
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
    const parts = url.pathname.split("/").filter(Boolean);
    if ((parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live") && parts[1] && /^[A-Za-z0-9_-]{11}$/.test(parts[1])) {
      return parts[1];
    }
  }
  return null;
}

async function readHeadHtml(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let html = "";
  let totalBytes = 0;
  try {
    while (totalBytes < MAX_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      html += decoder.decode(value, { stream: true });
      if (/<\/head>/i.test(html)) break;
    }
    html += decoder.decode();
  } finally {
    void reader.cancel().catch(() => {});
  }
  return html;
}

async function fetchPreview(rawUrl: string): Promise<LinkPreviewData | null> {
  let current = await validatePublicUrl(rawUrl);
  if (!current) return null;

  let response: Response | null = null;
  const deadline = AbortSignal.timeout(FETCH_TIMEOUT_MS);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(current.toString(), {
      method: "GET",
      redirect: "manual",
      cache: "no-store",
      signal: deadline,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; siqord-link-preview/1.0)",
        Accept: "text/html,application/xhtml+xml,image/*;q=0.8,*/*;q=0.1",
        "Accept-Language": "fa,en;q=0.8",
      },
    });

    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {});
      const loc = res.headers.get("location");
      if (!loc || hop === MAX_REDIRECTS) return null;
      let nextUrl: URL;
      try {
        nextUrl = new URL(loc, current);
      } catch {
        return null;
      }
      const safeNext = await validatePublicUrl(nextUrl.toString());
      if (!safeNext) return null;
      current = safeNext;
      continue;
    }

    response = res;
    break;
  }

  if (!response || !response.ok) {
    await response?.body?.cancel().catch(() => {});
    const ytId = extractYouTubeId(current);
    if (ytId) {
      return {
        url: current.toString(),
        title: "YouTube",
        description: null,
        siteName: "YouTube",
        image: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      };
    }
    return null;
  }

  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  const displayHost = current.hostname.toLowerCase().replace(/^www\./, "");

  // Direct image URLs render cleanly as a thumbnail card.
  if (contentType.startsWith("image/")) {
    await response.body?.cancel().catch(() => {});
    return {
      url: current.toString(),
      title: current.pathname.split("/").filter(Boolean).pop() || displayHost,
      description: null,
      siteName: displayHost,
      image: current.toString(),
    };
  }

  if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
    await response.body?.cancel().catch(() => {});
    return null;
  }

  const html = await readHeadHtml(response);
  const meta = extractMetaTags(html);
  const ytId = extractYouTubeId(current);

  const title = cleanText(
    meta.get("og:title") || meta.get("twitter:title") || extractTitleTag(html),
    160
  );
  const description = cleanText(
    meta.get("og:description") || meta.get("twitter:description") || meta.get("description"),
    260
  );
  const siteName = cleanText(
    meta.get("og:site_name") || (ytId ? "YouTube" : displayHost),
    60
  );
  const image =
    resolveSafeHttpUrl(
      meta.get("og:image:secure_url") ||
        meta.get("og:image") ||
        meta.get("twitter:image:src") ||
        meta.get("twitter:image"),
      current
    ) || (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : null);

  if (!title && !image && !description) {
    return null;
  }

  return {
    url: current.toString(),
    title: title || displayHost,
    description,
    siteName: siteName || displayHost,
    image,
  };
}

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const rawUrl = searchParams.get("url")?.trim() ?? "";
  if (!rawUrl || rawUrl.length > MAX_URL_LENGTH) {
    return NextResponse.json({ error: "Invalid url." }, { status: 400 });
  }

  const cached = getCached(rawUrl);
  if (cached.hit) {
    return NextResponse.json(
      { preview: cached.value },
      { headers: { "Cache-Control": "private, max-age=1800" } }
    );
  }

  try {
    const preview = await fetchPreview(rawUrl);
    setCached(rawUrl, preview);
    return NextResponse.json(
      { preview },
      {
        headers: {
          "Cache-Control": preview
            ? "private, max-age=1800"
            : "private, max-age=300",
        },
      }
    );
  } catch {
    setCached(rawUrl, null);
    return NextResponse.json(
      { preview: null },
      { headers: { "Cache-Control": "private, max-age=120" } }
    );
  }
}
