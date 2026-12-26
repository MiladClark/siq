export interface DetectableGame {
  id: string;
  name: string;
  executables: readonly string[];
  accent: string;
  bg: string;
  monogram: string;
  iconVersion: number;
}

/**
 * Curated Discord-style detectable games database shipped inside the
 * `game-activity` plugin bundle. Thumbnails are NOT embedded in the bundle;
 * clients fetch `/api/plugins/game-activity/icons/<id>` on demand only when
 * a game is actively detected or displayed.
 */
export const DETECTABLE_GAMES: readonly DetectableGame[] = [
  {
    id: "cs2",
    name: "Counter-Strike 2",
    executables: ["cs2.exe"],
    accent: "#f59e0b",
    bg: "#1f1910",
    monogram: "CS2",
    iconVersion: 1,
  },
  {
    id: "valorant",
    name: "VALORANT",
    executables: ["valorant-win64-shipping.exe", "valorant.exe"],
    accent: "#ff4655",
    bg: "#241114",
    monogram: "VAL",
    iconVersion: 1,
  },
  {
    id: "dota2",
    name: "Dota 2",
    executables: ["dota2.exe"],
    accent: "#e11d48",
    bg: "#221015",
    monogram: "D2",
    iconVersion: 1,
  },
  {
    id: "lol",
    name: "League of Legends",
    executables: ["league of legends.exe"],
    accent: "#38bdf8",
    bg: "#0f1c26",
    monogram: "LoL",
    iconVersion: 1,
  },
  {
    id: "minecraft",
    name: "Minecraft",
    executables: ["minecraft.windows.exe", "javaw.exe"],
    accent: "#4ade80",
    bg: "#102116",
    monogram: "MC",
    iconVersion: 1,
  },
  {
    id: "gtav",
    name: "Grand Theft Auto V",
    executables: ["gta5.exe", "fivem_b2699_gtaprocess.exe", "fivem_gtaprocess.exe"],
    accent: "#22c55e",
    bg: "#101f15",
    monogram: "GTA",
    iconVersion: 1,
  },
  {
    id: "fortnite",
    name: "Fortnite",
    executables: ["fortniteclient-win64-shipping.exe"],
    accent: "#60a5fa",
    bg: "#111b2b",
    monogram: "FN",
    iconVersion: 1,
  },
  {
    id: "rocketleague",
    name: "Rocket League",
    executables: ["rocketleague.exe"],
    accent: "#3b82f6",
    bg: "#0f192b",
    monogram: "RL",
    iconVersion: 1,
  },
  {
    id: "apex",
    name: "Apex Legends",
    executables: ["r5apex.exe", "r5apex_dx12.exe"],
    accent: "#ef4444",
    bg: "#231111",
    monogram: "APX",
    iconVersion: 1,
  },
  {
    id: "eldenring",
    name: "ELDEN RING",
    executables: ["eldenring.exe"],
    accent: "#d4a853",
    bg: "#1d1810",
    monogram: "ER",
    iconVersion: 1,
  },
  {
    id: "warzone",
    name: "Call of Duty",
    executables: ["cod.exe", "modernwarfare.exe"],
    accent: "#a3e635",
    bg: "#161d0f",
    monogram: "CoD",
    iconVersion: 1,
  },
  {
    id: "overwatch2",
    name: "Overwatch 2",
    executables: ["overwatch.exe"],
    accent: "#fb923c",
    bg: "#24160e",
    monogram: "OW2",
    iconVersion: 1,
  },
  {
    id: "r6siege",
    name: "Rainbow Six Siege",
    executables: ["rainbowsix.exe", "rainbowsix_vulkan.exe"],
    accent: "#94a3b8",
    bg: "#14181e",
    monogram: "R6",
    iconVersion: 1,
  },
  {
    id: "pubg",
    name: "PUBG: BATTLEGROUNDS",
    executables: ["tslgame.exe"],
    accent: "#eab308",
    bg: "#201b0e",
    monogram: "PUBG",
    iconVersion: 1,
  },
  {
    id: "rust",
    name: "Rust",
    executables: ["rustclient.exe"],
    accent: "#ea580c",
    bg: "#24140d",
    monogram: "RST",
    iconVersion: 1,
  },
  {
    id: "cyberpunk2077",
    name: "Cyberpunk 2077",
    executables: ["cyberpunk2077.exe"],
    accent: "#facc15",
    bg: "#201c0b",
    monogram: "CP",
    iconVersion: 1,
  },
  {
    id: "rdr2",
    name: "Red Dead Redemption 2",
    executables: ["rdr2.exe"],
    accent: "#dc2626",
    bg: "#221010",
    monogram: "RDR",
    iconVersion: 1,
  },
  {
    id: "fc25",
    name: "EA SPORTS FC 25",
    executables: ["fc25.exe", "fc24.exe"],
    accent: "#34d399",
    bg: "#0e201a",
    monogram: "FC",
    iconVersion: 1,
  },
  {
    id: "roblox",
    name: "Roblox",
    executables: ["robloxplayerbeta.exe"],
    accent: "#e2e8f0",
    bg: "#181a1f",
    monogram: "RBX",
    iconVersion: 1,
  },
  {
    id: "genshin",
    name: "Genshin Impact",
    executables: ["genshinimpact.exe", "yuanshen.exe"],
    accent: "#c084fc",
    bg: "#1b1324",
    monogram: "GI",
    iconVersion: 1,
  },
];

export function findDetectableGame(gameId: string): DetectableGame | undefined {
  const normalized = gameId.trim().toLowerCase();
  return DETECTABLE_GAMES.find((g) => g.id === normalized);
}

export function renderGameIconSvg(game: DetectableGame): string {
  const safeLabel = game.monogram.replace(/[<>&"']/g, "");
  const fontSize = safeLabel.length >= 4 ? 22 : safeLabel.length === 3 ? 27 : 34;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96" role="img" aria-label="${game.name.replace(/[<>&"']/g, "")}">
  <rect width="96" height="96" rx="22" fill="${game.bg}"/>
  <rect x="2" y="2" width="92" height="92" rx="20" fill="none" stroke="${game.accent}" stroke-opacity="0.38" stroke-width="3"/>
  <text x="48" y="50" fill="${game.accent}" font-family="ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif" font-size="${fontSize}" font-weight="800" letter-spacing="-0.03em" text-anchor="middle" dominant-baseline="central">${safeLabel}</text>
</svg>`;
}
