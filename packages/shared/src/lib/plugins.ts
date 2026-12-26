"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/client-api";

export interface PluginCatalogEntry {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  category: string;
  features: string[];
  bundlePath: string;
  sizeBytes: number;
  sha256: string;
}

export interface InstalledPluginInfo {
  id: string;
  name: string;
  version: string;
  installedAt: string;
  sizeBytes: number;
  installDir?: string;
}

export interface PluginHostBridge {
  isNative: boolean;
  listInstalled(): Promise<InstalledPluginInfo[]>;
  install(pluginId: string): Promise<InstalledPluginInfo>;
  uninstall(pluginId: string): Promise<void>;
}

const STORAGE_KEY = "siq:installed-plugins";
const PLUGINS_CHANGED_EVENT = "siq:plugins-changed";

let hostBridge: PluginHostBridge | null = null;

export function registerPluginHostBridge(bridge: PluginHostBridge | null): void {
  hostBridge = bridge;
  emitPluginsChanged();
}

export function isNativePluginHost(): boolean {
  return Boolean(hostBridge?.isNative);
}

function emitPluginsChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(PLUGINS_CHANGED_EVENT));
}

function readWebInstalled(): InstalledPluginInfo[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as InstalledPluginInfo[]) : [];
  } catch {
    return [];
  }
}

function writeWebInstalled(list: InstalledPluginInfo[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

function purgePluginLocalCaches(pluginId: string): void {
  if (typeof window === "undefined") return;
  try {
    if (pluginId === "siqotify") {
      const toRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && (k.startsWith("siq.music.") || k.startsWith("siqotify."))) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) window.localStorage.removeItem(k);
    } else if (pluginId === "game-activity") {
      window.localStorage.removeItem("siq.game-activity.enabled");
    } else if (pluginId === "remote-control") {
      window.localStorage.removeItem("siq.rc.allow-requests");
    }
  } catch {
    // ignore
  }
}

export async function listInstalledPlugins(): Promise<InstalledPluginInfo[]> {
  if (hostBridge) {
    try {
      return await hostBridge.listInstalled();
    } catch {
      return [];
    }
  }
  return readWebInstalled();
}

export async function fetchPluginCatalog(): Promise<PluginCatalogEntry[]> {
  const res = await apiFetch("/api/plugins", { cache: "no-store" });
  if (!res.ok) throw new Error("Could not load plugins catalog.");
  const data = (await res.json()) as { plugins?: PluginCatalogEntry[] };
  return Array.isArray(data.plugins) ? data.plugins : [];
}

export async function installPlugin(pluginId: string): Promise<InstalledPluginInfo> {
  if (hostBridge) {
    const info = await hostBridge.install(pluginId);
    emitPluginsChanged();
    return info;
  }

  const res = await apiFetch(`/api/plugins/${encodeURIComponent(pluginId)}/bundle`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Could not download plugin (${res.status}).`);
  }
  const bodyText = await res.text();
  const parsed = JSON.parse(bodyText) as { name?: string; version?: string };
  const info: InstalledPluginInfo = {
    id: pluginId,
    name: parsed.name || pluginId,
    version: parsed.version || "1.0.0",
    installedAt: new Date().toISOString(),
    sizeBytes: new Blob([bodyText]).size,
  };
  const next = [...readWebInstalled().filter((p) => p.id !== pluginId), info];
  writeWebInstalled(next);
  emitPluginsChanged();
  return info;
}

export async function uninstallPlugin(pluginId: string): Promise<void> {
  if (hostBridge) {
    await hostBridge.uninstall(pluginId);
    purgePluginLocalCaches(pluginId);
    emitPluginsChanged();
    return;
  }

  const next = readWebInstalled().filter((p) => p.id !== pluginId);
  writeWebInstalled(next);
  purgePluginLocalCaches(pluginId);
  emitPluginsChanged();
}

export function useInstalledPlugins() {
  const [installed, setInstalled] = useState<InstalledPluginInfo[]>([]);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    const list = await listInstalledPlugins();
    setInstalled(list);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refresh();
    const onChange = () => void refresh();
    window.addEventListener(PLUGINS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(PLUGINS_CHANGED_EVENT, onChange);
  }, [refresh]);

  const isInstalled = useCallback(
    (pluginId: string) => installed.some((p) => p.id === pluginId),
    [installed]
  );

  return { installed, loaded, isInstalled, refresh };
}
