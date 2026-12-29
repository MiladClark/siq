"use client";

import {
  Check, CheckCircle2, ChevronDown, ChevronRight, Download, FolderOpen, Gamepad2,
  LayoutGrid, Loader2, MousePointerClick, Music2, Play, Puzzle, RefreshCw,
  Search, SearchX, Sparkles, Trash2, Users, X, type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { siteUrl } from "@/lib/client-api";
import { ActivityIcon } from "./ChannelActivityDock";
import s from "./plugins-hub.module.css";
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

const categoryStyles = new Map<string, [string, LucideIcon]>([
  ["Games & Activities", ["Games", Gamepad2]],
  ["Music & Media", ["Music", Music2]],
  ["Presence & Social", ["Social", Users]],
  ["Appearance", ["Appearance", Sparkles]],
  ["Screen & Collaboration", ["Collaboration", MousePointerClick]],
]);

function categoryStyle(category: string): [string, LucideIcon] {
  return categoryStyles.get(category) ?? [category, Puzzle];
}

function tint(plugin: PluginCatalogEntry) {
  const color = plugin.card?.tint || plugin.runtime?.accentColor;
  return { "--tint": color && /^#[a-f\d]{6}$/i.test(color) ? color : "var(--color-emerald-400)" } as CSSProperties;
}

function Artwork({ plugin }: { plugin: PluginCatalogEntry }) {
  const [failed,setFailed] = useState(false);
  const art = plugin.card?.artwork;
  const [,Icon] = categoryStyle(plugin.category);
  return (
    <div aria-hidden="true" className={s.art}>
      {art && /^[a-z0-9-]+$/.test(art) && !failed ? (
        // The server also supplies the image when this view runs inside Tauri.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={siteUrl(`/activities/catalog/${art}.svg`)} alt="" width={180} height={150}
          loading="lazy" draggable={false} onError={() => setFailed(true)} />
      ) : plugin.runtime?.iconPath ? <ActivityIcon runtime={plugin.runtime} size={64} />
        : plugin.runtime?.iconEmoji || <Icon size={56} strokeWidth={1.5} />}
    </div>
  );
}

function PluginDetails({ plugin, info, close }: {
  plugin: PluginCatalogEntry;
  info?: InstalledPluginInfo;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className={s.dialog} style={tint(plugin)} aria-labelledby="plugin-details-title"
      onClose={close} onClick={event => { if (event.target === event.currentTarget) ref.current?.close(); }}>
      <div className={s.detailBody}>
        <button type="button" className={s.close} aria-label="Close details" onClick={() => ref.current?.close()}><X size={19} /></button>
        <div className={s.detailTop}>
          <Artwork plugin={plugin} />
          <div>
            <span className={s.category}>{plugin.category}</span>
            <h2 id="plugin-details-title">{plugin.name}</h2>
            <span className={s.byline}>By {plugin.author} · v{info?.version || plugin.version} <span className="whitespace-nowrap">· {formatBytes(info?.sizeBytes || plugin.sizeBytes)}</span></span>
          </div>
        </div>
        <p>{plugin.description}</p>
        <ul>{plugin.features.map(feature => (
          <li key={feature}><Check size={16} aria-hidden="true"/>{feature}</li>
        ))}</ul>
        {info?.installDir && <p className={s.directory}><FolderOpen size={16}/> {info.installDir}</p>}
      </div>
    </dialog>
  );
}

export function PluginsHubView({
  installed,
  onOpenSiqotify,
  onOpenRemotePlugin,
  onCatalog,
  onNotify,
}: {
  installed: InstalledPluginInfo[];
  onOpenSiqotify?: () => void;
  onCatalog?: (entries: PluginCatalogEntry[]) => void;
  onOpenRemotePlugin?: (plugin: PluginCatalogEntry) => void;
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
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [installedOnly, setInstalledOnly] = useState(false);
  const [details, setDetails] = useState<PluginCatalogEntry | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const nativeHost = isNativePluginHost();

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchPluginCatalog();
      setCatalog(list);
      onCatalog?.(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load plugins catalog.");
    } finally {
      setLoading(false);
    }
  }, [onCatalog]);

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

  const categories = Array.from(new Set(catalog.map(item => item.category)));
  const current = categories.includes(category) ? category : "";
  const term = query.trim().toLowerCase();
  const visible = catalog.filter(plugin => {
    if (installedOnly && !installedById.has(plugin.id)) return false;
    if (current && current !== plugin.category) return false;
    return !term || [plugin.name, plugin.category, plugin.author, plugin.card?.summary, plugin.description, ...plugin.features]
      .some(text => text?.toLowerCase().includes(term));
  }).sort((a,b) => Number(b.kind === "game") - Number(a.kind === "game"));
  const availableCategories = ["", ...categories.sort((a,b) => Number(b === "Games & Activities") - Number(a === "Games & Activities"))];

  function resetFilters() {
    setCategory("");
    setQuery("");
    setInstalledOnly(false);
  }

  return (
    <div className={s.hub}>
      <div className={s.library}>
        <div className={s.heading}>
          <h2>Plugin library</h2>
          <div className={s.tools}>
            <div className={s.search}>
              <Search size={17} aria-hidden="true"/>
              <input ref={search} type="text" inputMode="search" aria-label="Search plugins" placeholder="Search plugins"
                value={query} onChange={e => setQuery(e.target.value)}
                onKeyDown={e => { if (e.key === "Escape" && query) { e.stopPropagation(); setQuery(""); } }} />
              {query && <button type="button" aria-label="Clear search"
                onClick={() => {setQuery(""); search.current?.focus();}}><X size={16}/></button>}
            </div>
            <button type="button" className={s.refresh} title="Refresh plugins" aria-label="Refresh plugins"
              disabled={loading} onClick={() => void loadCatalog()}>
              <RefreshCw size={17} className={loading ? "animate-spin" : ""}/>
            </button>
          </div>
        </div>
        <div className={s.toolbar}>
          <div className={s.categories} role="group" aria-label="Plugin category">
            {availableCategories.map(value => {
              const [label,Icon] = value ? categoryStyle(value) : ["All",LayoutGrid] as const;
              return <button type="button" key={value} aria-pressed={current === value}
                onClick={() => setCategory(value)}><Icon size={16} aria-hidden="true"/>{label}</button>;
            })}
          </div>
          <label className={s.choose}>
            <LayoutGrid size={16} aria-hidden="true"/>
            <select aria-label="Plugin category" value={current} onChange={e => setCategory(e.target.value)}>
              {availableCategories.map(value => <option key={value} value={value}>{value ? categoryStyle(value)[0] : "All categories"}</option>)}
            </select>
            <ChevronDown size={15} aria-hidden="true"/>
          </label>
          <button type="button" className={s.installed} aria-pressed={installedOnly} onClick={() => setInstalledOnly(!installedOnly)}>
            <CheckCircle2 size={16} aria-hidden="true"/> Installed <span>{installedById.size}</span>
          </button>
        </div>
        <span className="sr-only" role="status">{loading ? "Loading plugins" : `${visible.length} plugins shown`}</span>
        {error && <div className={s.alert} role="alert"><span>{error}</span>
          <button type="button" onClick={() => void loadCatalog()}>Retry</button>
        </div>}
        {loading && !catalog.length ? (
          <div className={s.grid} aria-hidden="true">
            {[0,1,2,3].map(index => <div key={index} className={s.skeleton}/>)}
          </div>
        ) : !visible.length && !error ? (
          <div className={s.empty}>
            <SearchX size={32} aria-hidden="true"/>
            <h3>{installedOnly && !installed.length ? "No plugins installed" : "No matching plugins"}</h3>
            <button type="button" onClick={resetFilters}>{installedOnly && !installed.length ? "Browse plugins" : "Clear filters"}</button>
          </div>
        ) : (
          <div className={s.grid}>
            {visible.map((plugin,index) => {
              const info = installedById.get(plugin.id);
              const busy = busyId === plugin.id;
              const [label,Icon] = categoryStyle(plugin.category);
              const game = plugin.kind === "game";
              const open = plugin.id === "siqotify" ? onOpenSiqotify
                : plugin.runtime?.kind === "remote-iframe" && onOpenRemotePlugin ? () => onOpenRemotePlugin(plugin) : undefined;
              return (
                <article key={plugin.id} className={s.card} style={{...tint(plugin), animationDelay: Math.min(index,5)*30+"ms"}}>
                  <Artwork plugin={plugin}/>
                  <div className={s.caption}>
                    <span className={s.category}><Icon size={15} aria-hidden="true"/>{label}</span>
                    {info && <span className={s.status}><Check size={14} aria-hidden="true"/> Installed</span>}
                  </div>
                  <h3>{plugin.name}</h3>
                  <p>{plugin.card?.summary || plugin.description}</p>
                  <div className={s.actions}>
                    {!info ? (
                      <button type="button" className={s.install} disabled={!!busyId} onClick={() => void handleInstall(plugin)}>
                        {busy ? <Loader2 size={16} className="animate-spin"/> : <Download size={16}/>}
                        {busy ? "Installing…" : "Install"}
                      </button>
                    ) : open ? (
                      <button type="button" disabled={busy} className={"siq-cta " + s.launch} onClick={open}>
                        {game ? <Play size={15} fill="currentColor"/> : plugin.id === "siqotify" ? <Music2 size={16}/> : <Puzzle size={16}/>}
                        {game ? "Play" : "Open"}
                      </button>
                    ) : null}
                    <button type="button" className={s.details} aria-haspopup="dialog"
                      aria-label={`Details for ${plugin.name}`} onClick={() => setDetails(plugin)}>Details <ChevronRight size={15}/></button>
                    {info && <button type="button" className={s.remove} disabled={!!busyId} title="Uninstall"
                      aria-label={`Uninstall ${plugin.name}`} onClick={() => void handleUninstall(plugin,info)}>
                      {busy ? <Loader2 size={16} className="animate-spin"/> : <Trash2 size={16}/>}
                    </button>}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
      {details && <PluginDetails plugin={details} info={installedById.get(details.id)} close={() => setDetails(null)}/>}
    </div>
  );
}
