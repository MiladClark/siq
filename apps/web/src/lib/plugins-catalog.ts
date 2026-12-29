import { createHash } from "node:crypto";
import { DETECTABLE_GAMES, type DetectableGame } from "@/lib/game-catalog";

import type { PluginCatalogEntry, PluginRuntimeConfig } from "@siq/shared/lib/plugin-manifest";
export type { PluginCatalogEntry, PluginRuntimeConfig } from "@siq/shared/lib/plugin-manifest";

interface PluginDefinition {
  card?: PluginCatalogEntry["card"];
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  category: string;
  kind?: "plugin" | "game";
  features: string[];
  capabilities: string[];
  widget: {
    entry: string;
    panelWidth: number;
    requiresVoiceChannel: boolean;
  };
  runtime?: PluginRuntimeConfig;
  games?: readonly DetectableGame[];
  iconEndpoint?: string;
}

const PLUGIN_DEFINITIONS: readonly PluginDefinition[] = [
  {
    id: "siqotify",
    card: { summary: "Listen together in voice channels with a shared queue and live lyrics.", artwork: "siqotify", tint: "#50dbc2" },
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
    card: { summary: "Show friends what you’re playing on Windows and how long you’ve played.", artwork: "game-activity", tint: "#77a7ff" },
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
    card: { summary: "Customize your profile with avatar frames, effects and backdrops.", artwork: "cosmetics-pack", tint: "#d294ff" },
    name: "Themes & Effects Pack",
    version: "1.0.0",
    description:
      "Profile effects, avatar decorations, and visual backdrops downloaded strictly on demand from the server so the desktop app stays ~66 MB lighter.",
    author: "Siqord",
    category: "Appearance",
    features: [
      "Removes 66+ MB of bundled decorations & effects from the installer",
      "On-demand download — only assets you or your friends use are fetched",
      "Still previews while idle, animation on hover",
      "Uninstall to hide effects and stop future downloads",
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
    card: { summary: "Control a friend’s shared screen with their permission.", artwork: "remote-control", tint: "#5dccee" },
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
  {
    id: "monopoly",
    card: { summary: "Buy cities, trade properties and build hotels with 2–8 players.", artwork: "siqopoly", tint: "#ffae54" },
    name: "siqopoly",
    version: "1.1.0",
    description: "Host or join one of four tables on your server. Play with 2–8 players including bots.",
    author: "Siqord",
    category: "Games & Activities",
    kind: "game",
    features: [
      "22 cities across 8 countries",
      "Live auctions and player trades",
      "3D houses, hotels and cards",
      "English and فارسی",
    ],
    capabilities: [
      "remote-iframe-app",
      "server-lobbies",
      "multiplayer-turn-based",
      "bilingual-ui",
    ],
    widget: {
      entry: "monopoly",
      panelWidth: 1080,
      requiresVoiceChannel: false,
    },
    runtime: {
      kind: "remote-iframe",
      entryPath: "/api/plugins/monopoly/app",
      sessionPath: "/api/games/session",
      accentColor: "#ffbf56",
      shortLabel: "siqopoly",
      iconPath: "/activities/siqopoly/mark.svg",
      requiresVoiceChannel: false,
      allowFullscreen: true,
    },
  },
  {
    id: "siqammon",
    card: { summary: "Play backgammon against a friend or take on the bot.", artwork: "siqte", tint: "#999dff" },
    name: "Siqte",
    version: "1.0.0",
    description: "Play backgammon with a friend on your server or challenge the bot.",
    author: "Siqord",
    category: "Games & Activities",
    kind: "game",
    features: [
      "Four independent tables per server",
      "Drag or tap checkers with legal move hints",
      "Timed turns, undo and rematches",
      "English and فارسی",
    ],
    capabilities: ["remote-iframe-app", "server-lobbies", "multiplayer-turn-based", "bilingual-ui"],
    widget: { entry: "siqammon", panelWidth: 1080, requiresVoiceChannel: false },
    runtime: {
      kind: "remote-iframe",
      entryPath: "/api/plugins/siqammon/app",
      sessionPath: "/api/games/session",
      accentColor: "#f9b878",
      shortLabel: "Siqte",
      iconPath: "/activities/siqammon/mark.svg",
      requiresVoiceChannel: false,
      allowFullscreen: true,
    },
  },
  {
    id: "siqhokm",
    card: { summary: "Pick a partner, call trump and race to seven in four-player Hokm.", artwork: "siqhokm", tint: "#ef7094" },
    name: "siqhokm",
    version: "1.0.0",
    description: "Four-player Persian Hokm. Choose a partner, call trump and race to seven points.",
    author: "Siqord",
    category: "Games & Activities",
    kind: "game",
    features: [
      "Two teams of two with optional bots",
      "3D playing cards and private hands",
      "Kot and Hakem Koti scoring",
      "English and فارسی",
    ],
    capabilities: ["remote-iframe-app","server-lobbies","multiplayer-turn-based","bilingual-ui"],
    widget: {entry:"siqhokm",panelWidth:1080,requiresVoiceChannel:false},
    runtime: {
      kind:"remote-iframe", entryPath:"/api/plugins/siqhokm/app", sessionPath:"/api/games/session",
      accentColor:"#edb25e", shortLabel:"siqhokm", iconPath:"/activities/siqhokm/mark.svg",
      requiresVoiceChannel:false, allowFullscreen:true,
    },
  },
  {
    id:"siqpoker", name:"SiqPoker", version:"1.0.0", author:"Siqord",
    card: { summary: "Play Hold’em, Omaha or Turbo with up to six players and virtual chips.", artwork: "siqpoker", tint: "#48dbaa" },
    category:"Games & Activities", kind:"game",
    description:"A six-seat poker table for friends. Play with virtual chips and build your Master Poker bankroll.",
    features:[
      "No-limit Hold’em, pot-limit Omaha and Turbo",
      "Master Poker with saved chips, wins and hand stats",
      "Practice with bots or join friends",
      "English and فارسی",
    ],
    capabilities:["remote-iframe-app","server-lobbies","multiplayer-turn-based","bilingual-ui"],
    widget:{entry:"siqpoker",panelWidth:1170,requiresVoiceChannel:false},
    runtime:{
      kind:"remote-iframe", entryPath:"/api/plugins/siqpoker/app", sessionPath:"/api/games/session",
      accentColor:"#43e1bd",shortLabel:"SiqPoker",iconPath:"/activities/siqpoker/mark.svg",
      requiresVoiceChannel:false,allowFullscreen:true,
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
    ...(def.kind ? { kind: def.kind } : {}),
    ...(def.runtime ? { runtime: def.runtime } : {}),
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
      ...(def.kind ? { kind: def.kind } : {}),
      features: def.features,
      bundlePath: `/api/plugins/${def.id}/bundle`,
      sizeBytes: bundle.sizeBytes,
      ...(def.card ? { card: def.card } : {}),
      sha256: bundle.sha256,
      ...(def.runtime ? { runtime: def.runtime } : {}),
    };
  });
}
