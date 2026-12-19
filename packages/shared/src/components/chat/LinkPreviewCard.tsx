"use client";

import { apiFetch } from "@/lib/client-api";
import { ExternalLink, X } from "lucide-react";
import { memo, useEffect, useState } from "react";
import type { LinkPreviewData } from "@siq/shared/lib/types";

const MAX_CLIENT_CACHE = 80;
const clientCache = new Map<string, LinkPreviewData | null>();
const inFlight = new Map<string, Promise<LinkPreviewData | null>>();

function getClientCached(url: string): { hit: true; value: LinkPreviewData | null } | { hit: false } {
  if (!clientCache.has(url)) return { hit: false };
  const value = clientCache.get(url) ?? null;
  // Refresh LRU order
  clientCache.delete(url);
  clientCache.set(url, value);
  return { hit: true, value };
}

function setClientCached(url: string, value: LinkPreviewData | null): void {
  clientCache.delete(url);
  clientCache.set(url, value);
  while (clientCache.size > MAX_CLIENT_CACHE) {
    const oldest = clientCache.keys().next().value;
    if (oldest === undefined) break;
    clientCache.delete(oldest);
  }
}

function fetchLinkPreview(url: string): Promise<LinkPreviewData | null> {
  const cached = getClientCached(url);
  if (cached.hit) return Promise.resolve(cached.value);
  const existing = inFlight.get(url);
  if (existing) return existing;

  const task = apiFetch(`/api/link-preview?url=${encodeURIComponent(url)}`, {
    cache: "force-cache",
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as { preview?: LinkPreviewData | null };
      const preview = data.preview ?? null;
      setClientCached(url, preview);
      return preview;
    })
    .catch(() => {
      setClientCached(url, null);
      return null;
    })
    .finally(() => {
      inFlight.delete(url);
    });

  inFlight.set(url, task);
  return task;
}

interface LinkPreviewCardProps {
  url: string;
  compact?: boolean;
  onDismiss?: () => void;
}

export const LinkPreviewCard = memo(function LinkPreviewCard({
  url,
  compact = false,
  onDismiss,
}: LinkPreviewCardProps) {
  const [preview, setPreview] = useState<LinkPreviewData | null>(() => {
    const cached = getClientCached(url);
    return cached.hit ? cached.value : null;
  });
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
    const cached = getClientCached(url);
    if (cached.hit) {
      setPreview(cached.value);
      return;
    }
    let active = true;
    const timer = window.setTimeout(
      () => {
        void fetchLinkPreview(url).then((result) => {
          if (active) setPreview(result);
        });
      },
      compact ? 450 : 0
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [url, compact]);

  if (!preview) return null;
  const showImage = Boolean(preview.image) && !imgFailed;
  // Don't render an empty card if there's neither a thumbnail nor meaningful text beyond hostname.
  if (!showImage && !preview.description && preview.title === preview.siteName) {
    return null;
  }

  if (compact) {
    return (
      <div className="mb-2 flex items-center gap-2.5 rounded-xl border border-white/[0.08] border-l-[3px] border-l-emerald-500/80 bg-[var(--siq-raised)] px-2.5 py-2">
        {showImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview.image!}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-10 w-10 shrink-0 rounded-md bg-black/30 object-cover"
          />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[10px] font-semibold text-emerald-400">
            {preview.siteName}
          </p>
          <p dir="auto" className="truncate text-xs font-semibold text-zinc-100">
            {preview.title}
          </p>
          {preview.description && (
            <p dir="auto" className="truncate text-[11px] text-zinc-400">
              {preview.description}
            </p>
          )}
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Hide link preview"
            title="Hide link preview"
            className="shrink-0 rounded-md p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    );
  }

  return (
    <a
      href={preview.url}
      target="_blank"
      rel="noopener noreferrer"
      className="group/lp mt-2 flex max-w-md overflow-hidden rounded-xl border border-white/[0.08] border-l-[3px] border-l-emerald-500/80 bg-[var(--siq-raised)] transition-colors hover:border-white/[0.14]"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-3">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
          <span className="truncate">{preview.siteName}</span>
          <ExternalLink className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover/lp:opacity-80" />
        </div>
        <p
          dir="auto"
          className="line-clamp-2 text-[13px] font-semibold leading-snug text-emerald-300 group-hover/lp:underline"
        >
          {preview.title}
        </p>
        {preview.description && (
          <p
            dir="auto"
            className="line-clamp-2 text-xs leading-relaxed text-zinc-400"
          >
            {preview.description}
          </p>
        )}
        {showImage && (
          <div className="mt-1.5 overflow-hidden rounded-lg bg-black/30">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={preview.image!}
              alt={preview.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="max-h-52 w-full object-cover"
            />
          </div>
        )}
      </div>
    </a>
  );
});
