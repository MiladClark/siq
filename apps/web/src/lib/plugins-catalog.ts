import { createHash } from "node:crypto";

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
