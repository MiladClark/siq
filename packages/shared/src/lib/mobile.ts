export function isAppleMobile() {
  return typeof window !== "undefined" && (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  );
}

export function isMobileWeb() {
  return typeof window !== "undefined" &&
    !("__TAURI_INTERNALS__" in window || "__TAURI__" in window) &&
    (isAppleMobile() || /Android/i.test(navigator.userAgent));
}
