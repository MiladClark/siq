// Only the APK's bundled UI is allowed to call this interface.
declare global {
  interface Window {
    SiqAndroid?: {
      loadSession(origin: string): string | null;
      saveSession(origin: string, token: string | null): boolean;
      openBrowser(url: string): boolean;
      syncCall(active: boolean, muted: boolean, deafened: boolean, revision: number): void;
      startScreen(id: number): void;
      stopScreen(id: number): void;
      requestNotices(): void;
      monitorCalls(enabled: boolean): void;
      takeIncomingAction(): string | null;
      hasSession(): boolean;
      saveFile(path: string, name: string, token: string): void;
      notify(title: string, body: string, tag: string, route: string): void;
    };
  }
}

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
