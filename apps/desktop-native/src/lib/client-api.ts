import { DESKTOP_CLIENT, DESKTOP_CLIENT_HEADER } from "@siq/shared/lib/desktop-origin";
import { saveDownload } from "@siq/shared/lib/save-download";

export const desktopServerOrigin = process.env.NEXT_PUBLIC_SIQ_API_ORIGIN;
export const DESKTOP_SESSION_RECHECK = "siq:desktop-session-recheck";

let desktopToken: string | null = null;

export function setDesktopToken(token: string | null) {
  desktopToken = token;
}

export function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  if (!desktopServerOrigin) return fetch(path, init);
  if (!path.startsWith("/api/")) throw new Error("Expected a relative siq API path.");

  const headers = new Headers(init?.headers);
  headers.set(DESKTOP_CLIENT_HEADER, DESKTOP_CLIENT);
  const token = desktopToken;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  // Older servers ignore the opt-in and return a remembered desktop JWT.
  const sessionPath = init?.method === "POST" && ["/api/auth/login", "/api/auth/register", "/api/auth/desktop"].includes(path)
    ? path + "?session=device"
    : path;
  return fetch(`${desktopServerOrigin}${sessionPath}`, {
    ...init,
    headers,
    credentials: "omit",
    redirect: "error",
  }).then((response) => {
    if (response.status === 401 && token && token === desktopToken && path.startsWith("/api/presence?")) {
      window.dispatchEvent(new Event(DESKTOP_SESSION_RECHECK));
    }
    return response;
  });
}

export function mediaUrl<T extends string | null | undefined>(url: T): T | string {
  return desktopServerOrigin &&
    (url?.startsWith("/api/uploads/") || url?.startsWith("/cosmetics/"))
    ? `${desktopServerOrigin}${url}`
    : url;
}

export function siteUrl(path: string): string {
  return `${desktopServerOrigin ?? window.location.origin}${path}`;
}

export function markPresenceOffline() {
  if (desktopServerOrigin) {
    void apiFetch("/api/presence/offline", { method: "POST", keepalive: true }).catch(() => {});
  } else {
    navigator.sendBeacon("/api/presence/offline");
  }
}

/**
 * Downloads an attachment and saves it to the user's Downloads folder.
 * WebView2 silently ignores `<a download>` clicks on blob URLs inside the app,
 * so the bytes go to the native side (raw IPC body) which writes the file and
 * shows it in Explorer. Resolves with the saved path.
 */
export async function downloadFile(url: string, name: string): Promise<string | undefined> {
  if (window.SiqAndroid && desktopToken) {
    window.SiqAndroid.saveFile(url, name, desktopToken);
    return undefined;
  }
  const response = await apiFetch(url);
  if (!response.ok) {
    throw new Error(
      response.status === 404 ? "That file is no longer on the server." : "Could not download the attachment."
    );
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if ("__TAURI_INTERNALS__" in window) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<string>("desktop_save_download", bytes, {
      headers: { "x-siq-file-name": encodeURIComponent(name) },
    });
  }

  // UI preview in a normal browser
  const objectUrl = URL.createObjectURL(new Blob([bytes]));
  try {
    saveDownload(objectUrl, name);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
  return undefined;
}

export interface SystemNotice {
  title: string;
  body: string;
  /** a newer notice with the same tag replaces the older one */
  tag?: string;
  /** handed back to the click handler, e.g. "dm:<id>" or "channel:<serverId>:<id>" */
  route?: string;
}

export function systemNotificationsSupported(): boolean {
  return typeof window !== "undefined" && (!!window.SiqAndroid || "__TAURI_INTERNALS__" in window);
}

/** Windows toasts need no permission prompt. */
export async function ensureSystemNotificationPermission(): Promise<boolean> {
  const android = window.SiqAndroid;
  if (android) return new Promise((resolve) => {
    window.addEventListener("siq:notice-permission", event => resolve((event as CustomEvent).detail === true), { once: true });
    android.requestNotices();
  });
  return systemNotificationsSupported();
}

/** Shows a native Windows toast and flashes the taskbar button (notify.rs). */
export function showSystemNotification(notice: SystemNotice): void {
  if (!systemNotificationsSupported()) return;
  if (window.SiqAndroid) {
    window.SiqAndroid.notify(notice.title, notice.body, notice.tag ?? "", notice.route ?? "");
    return;
  }
  void import("@tauri-apps/api/core")
    .then(({ invoke }) =>
      invoke("desktop_notify", {
        title: notice.title,
        body: notice.body,
        tag: notice.tag ?? null,
        route: notice.route ?? null,
      })
    )
    .catch(() => {});
}

export function onSystemNotificationClick(handler: (route: string) => void): () => void {
  if (!systemNotificationsSupported()) return () => {};
  if (window.SiqAndroid) {
    const clicked = (event: Event) => handler((event as CustomEvent).detail);
    window.addEventListener("siq:notice-click", clicked);
    return () => window.removeEventListener("siq:notice-click", clicked);
  }
  let disposed = false;
  let unlisten: (() => void) | null = null;
  void import("@tauri-apps/api/event").then(({ listen }) =>
    listen<string>("siq://notification-activated", (event) => handler(String(event.payload ?? ""))).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    })
  );
  return () => {
    disposed = true;
    unlisten?.();
  };
}
