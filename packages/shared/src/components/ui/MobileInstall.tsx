"use client";

import { Download, Share, X } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { isAppleMobile, isMobileWeb } from "@siq/shared/lib/mobile";

// Pin the asset so a later Windows-only release cannot break APK downloads.
const androidApk = "https://github.com/MiladClark/siq/releases/download/v0.8.9/siqord-v0.1.0-android-test.apk";
const mode = "(display-mode: standalone), (display-mode: minimal-ui)";

function subscribe(update: () => void) {
  const media = window.matchMedia(mode);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

function getPlatform() {
  if (!isMobileWeb()) return "desktop";
  if (window.SiqAndroid || window.matchMedia(mode).matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone) return "installed";
  return "mobile";
}

export function useAppPlatform() {
  return useSyncExternalStore(subscribe, getPlatform, () => "pending");
}

export function MobileInstall() {
  const [help, setHelp] = useState(false);
  const platform = useAppPlatform();
  if (platform === "pending" || platform === "desktop" || window.SiqAndroid) return null;

  // Let existing Android PWA users migrate from the same entry point.
  if (!isAppleMobile()) {
    return (
      <div className="siq-install">
        <a href={androidApk} download>
          <Download size={18} aria-hidden="true" />
          Download APK
        </a>
      </div>
    );
  }

  if (platform === "installed") return null;
  return (
    <div className="siq-install">
      <button type="button" onClick={() => setHelp(!help)} aria-expanded={help}>
        {help ? <X size={18} /> : <Download size={18} />}
        {help ? "Close install guide" : "Install siqord"}
      </button>
      {help && <p role="status">
        {!window.isSecureContext ? "Open siqord over HTTPS to install the app."
          : window.top !== window || /Instagram|FBAN|FBAV|Telegram/i.test(navigator.userAgent)
            ? "Open this page in Safari to install siqord."
            : <>In Safari, tap <Share size={15} className="inline" /> Share, then Add to Home Screen. Keep Open as Web App on if shown, then tap Add.</>}
      </p>}
    </div>
  );
}
