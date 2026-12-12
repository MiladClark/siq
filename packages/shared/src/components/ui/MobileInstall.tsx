"use client";

import { Download, Share, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { isAppleMobile, isMobileWeb } from "@siq/shared/lib/mobile";

type Choice = { outcome: "accepted" | "dismissed" };
declare global {
  interface Window {
    siqInstallPrompt?: Event & { prompt(): Promise<Choice | void>; userChoice: Promise<Choice> };
    siqInstalled?: boolean;
  }
}

const mode = "(display-mode: standalone), (display-mode: minimal-ui)";
function subscribe(update: () => void) {
  const media = window.matchMedia(mode);
  media.addEventListener("change", update);
  window.addEventListener("siq:install-change", update);
  return () => {
    media.removeEventListener("change", update);
    window.removeEventListener("siq:install-change", update);
  };
}

function getPlatform() {
  if (!isMobileWeb()) return "desktop";
  if (window.siqInstalled || window.matchMedia(mode).matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone) return "installed";
  return "mobile";
}

export function useAppPlatform() {
  return useSyncExternalStore(subscribe, getPlatform, () => "pending");
}

export function MobileInstall() {
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const platform = useAppPlatform();
  const apple = isAppleMobile();

  useEffect(() => {
    const browser = navigator as Navigator & {
      getInstalledRelatedApps?(): Promise<{ platform: string }[]>;
    };
    if (!isMobileWeb() || !browser.getInstalledRelatedApps) return;
    let revision = 0;
    const check = () => {
      const current = ++revision;
      void browser.getInstalledRelatedApps?.().then((apps) => {
        if (current !== revision || window.siqInstallPrompt) return;
        window.siqInstalled = apps.some((app) => app.platform === "webapp");
        window.dispatchEvent(new Event("siq:install-change"));
      }).catch(() => {});
    };
    check();
    const invalidate = () => { revision++; };
    window.addEventListener("appinstalled", invalidate);
    window.addEventListener("focus", check);
    return () => {
      revision++;
      window.removeEventListener("appinstalled", invalidate);
      window.removeEventListener("focus", check);
    };
  }, []);

  if (platform !== "mobile") return null;
  async function install() {
    const prompt = window.siqInstallPrompt;
    if (!prompt) return setHelp(true);
    delete window.siqInstallPrompt;
    setBusy(true);
    setHelp(false);
    try {
      const choice = (await prompt.prompt()) ?? await prompt.userChoice;
      if (choice.outcome === "accepted") {
        window.siqInstalled = true;
        window.dispatchEvent(new Event("siq:install-change"));
      }
    } catch {
      setHelp(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="siq-install">
      <button type="button" onClick={help ? () => setHelp(false) : install}
        disabled={busy} aria-expanded={help}>
        {help ? <X size={18} /> : <Download size={18} />}
        {help ? "Close install guide" : "Install siqord"}
      </button>
      {help && <p role="status">
        {!window.isSecureContext ? "Open siqord over HTTPS to install the app."
          : window.top !== window || /; wv\)|Instagram|FBAN|FBAV|Telegram/i.test(navigator.userAgent)
            ? `Open this page in ${apple ? "Safari" : "Chrome"} to install siqord.`
            : apple
              ? <>In Safari, tap <Share size={15} className="inline" /> Share, then Add to Home Screen. Keep Open as Web App on if shown, then tap Add.</>
              : "In Chrome, open the ⋮ menu, then Add to Home screen → Install. If you only see Create shortcut, app installation isn’t available yet."}
      </p>}
    </div>
  );
}
