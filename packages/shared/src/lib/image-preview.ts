// Desktop resolves local uploads to the HTTPS app server. Request a thumbnail
// from that same server, never from the local WebView or a third-party origin.
export function imagePreviewProps(path: string, original: string, width: 128 | 640) {
  if (path === original || !original.startsWith("https://") || !original.endsWith(path) ||
      !/^\/api\/uploads\/[\w.%-]+\.(?:webp|jpe?g|png)$/i.test(path)) {
    return { src: original };
  }
  const origin = original.slice(0, -path.length);
  const src = `${origin}/_next/image?url=${encodeURIComponent(path)}&w=${width}&q=75`;
  return {
    src,
    onError({ currentTarget }: { currentTarget: HTMLImageElement }) {
      // Older deployments may not serve optimized images. Retry the original once.
      if (currentTarget.src === src) currentTarget.src = original;
    },
  };
}
