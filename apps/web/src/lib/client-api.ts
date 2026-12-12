import { saveDownload } from "@siq/shared/lib/save-download";
import { registerPwaServiceWorker } from "@siq/shared/lib/pwa-voice";

export const apiFetch = fetch;

export function mediaUrl<T extends string | null | undefined>(url: T): T {
  return url;
}

export function siteUrl(path: string): string {
  return `${window.location.origin}${path}`;
}

export function markPresenceOffline() {
  navigator.sendBeacon("/api/presence/offline");
}

export async function downloadFile(url: string, name: string): Promise<string | undefined> {
  saveDownload(url, name);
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

const NOTICE_CLICK = "siq:system-notice-click";

export function systemNotificationsSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

/** Asks for permission once; resolves true when notices can be shown. */
export async function ensureSystemNotificationPermission(): Promise<boolean> {
  if (!systemNotificationsSupported()) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  try {
    return (await Notification.requestPermission()) === "granted";
  } catch {
    return false;
  }
}

/** Shows an OS notification (the browser's). Silent: the page plays its own sound. */
export function showSystemNotification(notice: SystemNotice): void {
  if (!systemNotificationsSupported() || Notification.permission !== "granted") return;
  try {
    const n = new Notification(notice.title, {
      body: notice.body,
      tag: notice.tag,
      silent: true,
    });
    n.onclick = () => {
      window.focus();
      n.close();
      window.dispatchEvent(new CustomEvent(NOTICE_CLICK, { detail: notice.route ?? "" }));
    };
  } catch {
    // Mobile Chrome requires persistent notifications created by a service worker.
    void registerPwaServiceWorker().then(async (registration) => {
      if (!registration) return;
      const worker = registration.active ?? (await navigator.serviceWorker.ready).active;
      worker?.postMessage({ type: "SIQ_NOTICE", notice });
    }).catch(() => {});
  }
}

export function onSystemNotificationClick(handler: (route: string) => void): () => void {
  const listener = (event: Event) => handler(String((event as CustomEvent).detail ?? ""));
  const message = (event: MessageEvent) => {
    if (event.data?.type === "SIQ_NOTICE_CLICK") handler(String(event.data.route ?? ""));
  };
  navigator.serviceWorker?.addEventListener("message", message);
  window.addEventListener(NOTICE_CLICK, listener);
  return () => {
    window.removeEventListener(NOTICE_CLICK, listener);
    navigator.serviceWorker?.removeEventListener("message", message);
  };
}
