export interface PluginRuntimeConfig {
  kind: "builtin" | "remote-iframe";
  entryPath?: string;
  sessionPath?: string;
  accentColor?: string;
  shortLabel?: string;
  iconPath?: string;
  iconEmoji?: string;
  requiresVoiceChannel?: boolean;
  allowFullscreen?: boolean;
}

export interface PluginCatalogEntry {
  card?: { summary: string; artwork: string; tint: string };
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  category: string;
  kind?: "plugin" | "game";
  features: string[];
  bundlePath: string;
  sizeBytes: number;
  sha256: string;
  runtime?: PluginRuntimeConfig;
}
