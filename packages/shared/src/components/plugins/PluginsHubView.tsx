"use client";

import {
  Check,
  Download,
  FolderOpen,
  Gamepad2,
  Loader2,
  MousePointerClick,
  Music2,
  Puzzle,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { useConfirm } from "@siq/shared/components/ui/ConfirmDialog";
import {
  fetchPluginCatalog,
  installPlugin,
  isNativePluginHost,
  uninstallPlugin,
  type InstalledPluginInfo,
  type PluginCatalogEntry,
} from "@siq/shared/lib/plugins";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1_048_576).toFixed(2)} MB`;
}

export function PluginsHubView({
  installed,
  onOpenSiqotify,
  onNotify,
}: {
  installed: InstalledPluginInfo[];
  onOpenSiqotify?: () => void;
  onNotify?: (payload: {
    kind: "info" | "success" | "warning" | "error";
    title: string;
    message: string;
  }) => void;
}) {
  const confirm = useConfirm();
  const [catalog, setCatalog] = useState<PluginCatalogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const nativeHost = isNativePluginHost();

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchPluginCatalog();
      setCatalog(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load plugins catalog.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  async function handleInstall(plugin: PluginCatalogEntry) {
    if (busyId) return;
    setBusyId(plugin.id);
    try {
      await installPlugin(plugin.id);
      onNotify?.({
        kind: "success",
        title: "Plugin Installed",
        message: `${plugin.name} is ready to use.`,
      });
    } catch (err) {
      onNotify?.({
        kind: "error",
        title: "Install Failed",
        message: err instanceof Error ? err.message : `Could not install ${plugin.name}.`,
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleUninstall(plugin: PluginCatalogEntry, info: InstalledPluginInfo) {
    if (busyId) return;
    const confirmed = await confirm({
      title: `Uninstall ${plugin.name}?`,
      message: nativeHost && info.installDir
        ? `This permanently deletes the plugin files from your app directory (${info.installDir}) and removes its widget from Siqord.`
        : `This removes ${plugin.name} and clears its local cache from this browser.`,
      confirmLabel: "Uninstall",
      danger: true,
    });
    if (!confirmed) return;

    setBusyId(plugin.id);
    try {
      await uninstallPlugin(plugin.id);
      onNotify?.({
        kind: "info",
        title: "Plugin Removed",
        message: `${plugin.name} was completely removed.`,
      });
    } catch (err) {
      onNotify?.({
        kind: "error",
        title: "Uninstall Failed",
        message: err instanceof Error ? err.message : `Could not uninstall ${plugin.name}.`,
      });
    } finally {
      setBusyId(null);
    }
  }

  const installedById = new Map(installed.map((item) => [item.id, item]));

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto w-full max-w-4xl space-y-6">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -16 }}
          transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
          className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--siq-hairline)] pb-5"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <span className="grid size-9 place-items-center rounded-[var(--siq-r-sm)] bg-[var(--siq-fill-1)] text-emerald-400">
                <Puzzle className="size-4.5" />
              </span>
              <h1 className="text-xl font-bold tracking-tight text-zinc-100">Plugins</h1>
              <span className="rounded-full bg-[var(--siq-fill-1)] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-zinc-300">
                {installed.length} installed
              </span>
            </div>
            <p className="max-w-xl text-[13px] text-zinc-400">
              Download optional widgets on demand. Uninstalling a plugin deletes its files
              completely from your {nativeHost ? "app directory" : "browser storage"}.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadCatalog()}
            disabled={loading}
            className="siq-press inline-flex h-9 items-center gap-1.5 rounded-[var(--siq-r-sm)] bg-[var(--siq-fill-1)] px-3 text-xs font-medium text-zinc-200 hover:bg-[var(--siq-fill-2)] disabled:opacity-50"
          >
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </motion.div>

        {/* Loading / Error */}
        {loading && catalog.length === 0 ? (
          <div className="flex items-center gap-2.5 rounded-[var(--siq-r-md)] bg-[var(--siq-raised)] p-6 text-sm text-zinc-400">
            <Loader2 className="size-4 animate-spin text-emerald-400" />
            Loading available plugins…
          </div>
        ) : error ? (
          <div className="flex items-center justify-between gap-4 rounded-[var(--siq-r-md)] bg-[var(--siq-raised)] p-5 text-sm text-rose-300 ring-1 ring-inset ring-rose-500/25">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadCatalog()}
              className="rounded-[var(--siq-r-sm)] bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {catalog.map((plugin, idx) => {
              const installedInfo = installedById.get(plugin.id);
              const isBusy = busyId === plugin.id;
              const isSiqotify = plugin.id === "siqotify";

              return (
                <motion.section
                  key={plugin.id}
                  initial={{ opacity: 0, x: -22 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -22 }}
                  transition={{
                    duration: 0.28,
                    delay: idx * 0.04,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  className="overflow-hidden rounded-[var(--siq-r-lg)] bg-[var(--siq-raised)] ring-1 ring-inset ring-white/[0.07]"
                >
                  <div className="flex flex-col gap-5 p-5 sm:p-6 md:flex-row md:items-start md:justify-between">
                    <div className="flex min-w-0 flex-1 items-start gap-4">
                      <div className="grid size-14 shrink-0 place-items-center rounded-[var(--siq-r-md)] bg-[var(--siq-sunken)] text-emerald-400 ring-1 ring-inset ring-white/[0.08]">
                        {isSiqotify ? (
                          <Music2 className="size-7" />
                        ) : plugin.id === "game-activity" ? (
                          <Gamepad2 className="size-7" />
                        ) : plugin.id === "cosmetics-pack" ? (
                          <Sparkles className="size-7" />
                        ) : plugin.id === "remote-control" ? (
                          <MousePointerClick className="size-7" />
                        ) : (
                          <Puzzle className="size-7" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-[16px] font-bold tracking-tight text-zinc-100">
                            {plugin.name}
                          </h2>
                          <span className="rounded-md bg-[var(--siq-fill-1)] px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-zinc-300">
                            v{installedInfo?.version || plugin.version}
                          </span>
                          <span className="rounded-md bg-[var(--siq-fill-1)] px-1.5 py-0.5 text-[10.5px] font-medium text-zinc-400">
                            {plugin.category}
                          </span>
                          {installedInfo ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-300">
                              <Check className="size-3" />
                              Installed
                            </span>
                          ) : (
                            <span className="rounded-full bg-white/[0.05] px-2 py-0.5 text-[10.5px] font-medium text-zinc-400">
                              Not installed
                            </span>
                          )}
                        </div>

                        <p className="max-w-2xl text-[13px] leading-relaxed text-zinc-400">
                          {plugin.description}
                        </p>

                        <ul className="grid gap-1.5 pt-1 text-[12px] text-zinc-300 sm:grid-cols-2">
                          {plugin.features.map((feat) => (
                            <li key={feat} className="flex items-start gap-2">
                              <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-400" />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>

                        <div className="flex flex-wrap items-center gap-3 pt-2 text-[11px] text-zinc-500">
                          <span>By {plugin.author}</span>
                          <span>·</span>
                          <span className="tabular-nums">
                            {formatBytes(installedInfo?.sizeBytes || plugin.sizeBytes)}
                          </span>
                          {nativeHost && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-zinc-400">
                                <FolderOpen className="size-3" />
                                plugins/{plugin.id}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2 md:flex-col md:items-stretch md:min-w-[152px]">
                      {installedInfo ? (
                        <>
                          {isSiqotify && onOpenSiqotify && (
                            <button
                              type="button"
                              onClick={onOpenSiqotify}
                              className="siq-cta inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--siq-r-sm)] px-4 text-xs font-semibold"
                            >
                              <Music2 className="size-3.5" />
                              Open Widget
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleUninstall(plugin, installedInfo)}
                            className="siq-press inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--siq-r-sm)] bg-rose-500/12 px-4 text-xs font-semibold text-rose-300 ring-1 ring-inset ring-rose-500/25 hover:bg-rose-500/20 disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="size-3.5" />
                            )}
                            {isBusy ? "Removing…" : "Uninstall"}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleInstall(plugin)}
                          className="siq-cta inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--siq-r-sm)] px-4 text-xs font-semibold disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Download className="size-3.5" />
                          )}
                          {isBusy ? "Installing…" : "Install"}
                        </button>
                      )}
                    </div>
                  </div>
                </motion.section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
