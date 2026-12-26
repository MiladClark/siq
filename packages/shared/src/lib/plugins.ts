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
  clearCosmeticsCache?(): Promise<void>;
  trimMemory?(): Promise<void>;
}

const STORAGE_KEY = "siq:installed-plugins";
const PLUGINS_CHANGED_EVENT = "siq:plugins-changed";

let hostBridge: PluginHostBridge | null = null;

// Single shared module-level store so mounting 100 avatars/rows never spams IPC calls.
let cachedInstalled: InstalledPluginInfo[] = [];
let cacheLoaded = false;
let inflightRefresh: Promise<InstalledPluginInfo[]> | null = null;
const storeListeners = new Set<() => void>();

function notifyStoreListeners(): void {
  for (const listener of storeListeners) listener();
}

export function registerPluginHostBridge(bridge: PluginHostBridge | null): void {
  hostBridge = bridge;
  cacheLoaded = false;
  inflightRefresh = null;
  if (!bridge) {
    cachedInstalled = [];
    notifyStoreListeners();
    emitPluginsChanged();
    return;
  }
  void refreshInstalledPluginsStore();
  emitPluginsChanged();
}

export function isNativePluginHost(): boolean {
  return Boolean(hostBridge?.isNative);
}

export function isCosmeticsPluginInstalledSync(): boolean {
  return cachedInstalled.some((p) => p.id === "cosmetics-pack");
}

export function requestMemoryTrim(): void {
  void hostBridge?.trimMemory?.().catch(() => {});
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

function setCachedInstalled(list: InstalledPluginInfo[]): void {
  cachedInstalled = list;
  cacheLoaded = true;
  notifyStoreListeners();
}

function refreshInstalledPluginsStore(): Promise<InstalledPluginInfo[]> {
  if (inflightRefresh) return inflightRefresh;
  const p = (hostBridge ? hostBridge.listInstalled().catch(() => []) : Promise.resolve(readWebInstalled()))
    .then((list) => {
      setCachedInstalled(list);
      return list;
    })
    .finally(() => {
      inflightRefresh = null;
    });
  inflightRefresh = p;
  return p;
}

export async function listInstalledPlugins(): Promise<InstalledPluginInfo[]> {
  if (cacheLoaded && !inflightRefresh) return cachedInstalled;
  return refreshInstalledPluginsStore();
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
    setCachedInstalled([...cachedInstalled.filter((p) => p.id !== pluginId), info]);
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
  setCachedInstalled(next);
  emitPluginsChanged();
  return info;
}

export async function uninstallPlugin(pluginId: string): Promise<void> {
  if (hostBridge) {
    await hostBridge.uninstall(pluginId);
    if (pluginId === "cosmetics-pack") {
      await hostBridge.clearCosmeticsCache?.().catch(() => {});
    }
    purgePluginLocalCaches(pluginId);
    setCachedInstalled(cachedInstalled.filter((p) => p.id !== pluginId));
    emitPluginsChanged();
    void hostBridge.trimMemory?.().catch(() => {});
    return;
  }

  const next = readWebInstalled().filter((p) => p.id !== pluginId);
  writeWebInstalled(next);
  purgePluginLocalCaches(pluginId);
  setCachedInstalled(next);
  emitPluginsChanged();
}

export function useInstalledPlugins() {
  const [installed, setInstalled] = useState<InstalledPluginInfo[]>(cachedInstalled);
  const [loaded, setLoaded] = useState(cacheLoaded);

  const refresh = useCallback(async () => {
    const list = await refreshInstalledPluginsStore();
    setInstalled(list);
    setLoaded(true);
  }, []);

  useEffect(() => {
    const sync = () => {
      setInstalled(cachedInstalled);
      setLoaded(cacheLoaded);
    };
    storeListeners.add(sync);
    if (!cacheLoaded) {
      void refreshInstalledPluginsStore();
    } else {
      sync();
    }
    const onChange = () => {
      if (cacheLoaded) sync();
      else void refreshInstalledPluginsStore();
    };
    window.addEventListener(PLUGINS_CHANGED_EVENT, onChange);
    return () => {
      storeListeners.delete(sync);
      window.removeEventListener(PLUGINS_CHANGED_EVENT, onChange);
    };
  }, []);

  const isInstalled = useCallback(
    (pluginId: string) => installed.some((p) => p.id === pluginId),
    [installed]
  );

  return { installed, loaded, isInstalled, refresh };
}

/**
 * Lightweight zero-IPC-spam hook for checking whether the Effects/Cosmetics plugin is installed.
 * Always defaults to `false` until explicitly confirmed installed.
 */
export function useCosmeticsEnabled(): boolean {
  const [enabled, setEnabled] = useState<boolean>(() => isCosmeticsPluginInstalledSync());

  useEffect(() => {
    const sync = () => setEnabled(isCosmeticsPluginInstalledSync());
    storeListeners.add(sync);
    if (!cacheLoaded) {
      void refreshInstalledPluginsStore();
    } else {
      sync();
    }
    window.addEventListener(PLUGINS_CHANGED_EVENT, sync);
    return () => {
      storeListeners.delete(sync);
      window.removeEventListener(PLUGINS_CHANGED_EVENT, sync);
    };
  }, []);

  return enabled;
}
