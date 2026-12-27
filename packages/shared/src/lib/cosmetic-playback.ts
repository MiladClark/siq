/** Never substitute the animation when a legacy upload has no still. */
export function cosmeticPoster(url: string, staticUrl?: string | null) {
  const builtin = url.match(/^\/cosmetics\/(avatar-decorations|profile-effects)\/([\w-]+\.webp)$/i);
  if (builtin) return "/cosmetics/" + builtin[1] + "/still/" + builtin[2];
  if (staticUrl && staticUrl !== url && /(?:-static(?:-[\w]+)?\.webp|\.jpe?g)(?:[?#]|$)/i.test(staticUrl)) {
    return staticUrl;
  }
  // ImageCropModal writes a single canvas frame.
  if (/\.jpe?g$|(?:^|[-/])banner-\d+(?:-[\w]+)?\.webp(?:[?#]|$)/i.test(url)) return url;
  return undefined;
}

export function cosmeticSource(
  url: string, staticUrl: string | null | undefined,
  visible: boolean, hovered: boolean, motion: boolean, previewOnly: boolean,
) {
  if (!visible || (previewOnly && !hovered)) return undefined;
  const poster = cosmeticPoster(url, staticUrl);
  return hovered && motion && !/\/frame-\d+\.webp$/i.test(url) ? url : poster;
}

export function isAnimatedIdentity(url: string) {
  return /\.(gif|apng)(?:[?#]|$)|^data:image\/(?:gif|apng)[;,]|\/cosmetics\//i.test(url);
}
