import { createHash } from "node:crypto";
import { DETECTABLE_GAMES, type DetectableGame } from "@/lib/game-catalog";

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

interface PluginDefinition {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  category: string;
  features: string[];
  capabilities: string[];
  widget: {
    entry: string;
    panelWidth: number;
    requiresVoiceChannel: boolean;
  };
  games?: readonly DetectableGame[];
  iconEndpoint?: string;
}

const PLUGIN_DEFINITIONS: readonly PluginDefinition[] = [
  {
    id: "siqotify",
    name: "Siqotify Music Widget",
    version: "1.0.0",
    description:
      "Listen together inside any voice channel with synchronized playback, Persian & Latin search, lyrics, and your auto-linked Siqord playlists.",
    author: "Siqord",
    category: "Music & Media",
    features: [
      "Synchronized channel playback with queue & host controls",
      "Auto-provisioned Siqotify profile & personal playlists",
      "Persian & Latin song and artist search with lyrics",
      "Independent per-user volume, mute & output device",
    ],
    capabilities: [
      "voice-channel-sync",
      "right-panel-widget",
      "siqord-auto-profile",
      "personal-playlists",
    ],
    widget: {
      entry: "channel-music",
      panelWidth: 320,
      requiresVoiceChannel: true,
    },
  },
  {
    id: "game-activity",
    name: "Game Activity",
    version: "1.0.0",
    description:
      "Discord-style rich game status. Detects running games locally on Windows, shares what you are playing with your servers, and caches tiny game icons on demand inside the Siqord plugins folder.",
    author: "Siqord",
    category: "Presence & Social",
    features: [
      "Local-only process scanning — your process list never leaves your PC",
      "On-demand tiny game thumbnails cached under plugins/game-activity/icons",
      "Live 'Playing' status & elapsed timer in member lists and profile cards",
      "Instant privacy toggle & one-click icon cache cleanup",
    ],
    capabilities: [
      "desktop-process-scanner",
      "on-demand-icon-cache",
      "presence-activity-sync",
      "privacy-toggle",
    ],
    widget: {
      entry: "game-activity",
      panelWidth: 300,
      requiresVoiceChannel: false,
    },
    games: DETECTABLE_GAMES,
    iconEndpoint: "/api/plugins/game-activity/icons",
  },
  {
    id: "cosmetics-pack",
    name: "Themes & Effects Pack",
    version: "1.0.0",
    description:
      "Profile effects, avatar decorations, and visual backdrops downloaded strictly on demand from the server so the desktop app stays ~66 MB lighter.",
    author: "Siqord",
    category: "Appearance",
    features: [
      "Removes 66+ MB of bundled decorations & effects from the installer",
      "On-demand download — only assets you or your friends use are fetched",
      "Cached locally under plugins/cosmetics-pack/cache with immutable headers",
      "One-click cache cleanup when uninstalling the plugin",
    ],
    capabilities: [
      "on-demand-cosmetics-cache",
      "avatar-decorations",
      "profile-effects",
    ],
    widget: {
      entry: "cosmetics-pack",
      panelWidth: 300,
      requiresVoiceChannel: false,
    },
    iconEndpoint: "/api/plugins/cosmetics-pack/assets",
  },
  {
    id: "remote-control",
    name: "Remote Control",
    version: "1.0.0",
    description:
      "AnyDesk-style live screen control over LiveKit DataChannel. Request mouse & keyboard control while watching a friend's screen share with explicit host consent and instant revoke.",
    author: "Siqord",
    category: "Screen & Collaboration",
    features: [
      "Request Control button right in the live stream control bar",
      "Explicit Allow / Deny consent prompt — never auto-accepts",
      "Low-latency Win32 SendInput for mouse, scroll & keyboard",
      "Accurate multi-monitor & single-window bounds mapping",
      "Instant Stop button, Esc safety revoke & automatic key release",
    ],
    capabilities: [
      "live-screen-control",
      "mouse-keyboard-input",
      "explicit-host-consent",
      "win32-sendinput",
    ],
    widget: {
      entry: "remote-control",
      panelWidth: 300,
      requiresVoiceChannel: true,
    },
  },
];

export function buildPluginBundle(pluginId: string): {
  def: PluginDefinition;
  body: string;
  sha256: string;
  sizeBytes: number;
} | null {
  const def = PLUGIN_DEFINITIONS.find((p) => p.id === pluginId);
  if (!def) return null;

  const payload = {
    schemaVersion: 1,
    id: def.id,
    name: def.name,
    version: def.version,
    author: def.author,
    category: def.category,
    description: def.description,
    features: def.features,
    capabilities: def.capabilities,
    widget: def.widget,
    ...(def.games ? { games: def.games } : {}),
    ...(def.iconEndpoint ? { iconEndpoint: def.iconEndpoint } : {}),
  };
  const body = JSON.stringify(payload, null, 2);
  const bytes = Buffer.from(body, "utf8");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { def, body, sha256, sizeBytes: bytes.length };
}

export function listPluginCatalog(): PluginCatalogEntry[] {
  return PLUGIN_DEFINITIONS.map((def) => {
    const bundle = buildPluginBundle(def.id)!;
    return {
      id: def.id,
      name: def.name,
      version: def.version,
      description: def.description,
      author: def.author,
      category: def.category,
      features: def.features,
      bundlePath: `/api/plugins/${def.id}/bundle`,
      sizeBytes: bundle.sizeBytes,
      sha256: bundle.sha256,
    };
  });
}
