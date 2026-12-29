/**
 * Authoritative siqopoly rules engine — pure deterministic TypeScript.
 *
 * Includes classic complete rules:
 * - 40-space world board: 22 cities across 8 countries (USA, UK, Germany, France,
 *   Japan, Italy, Spain, Brazil), 4 Airports, 2 Utilities (Electric & Water Works),
 *   Chance & Treasure decks, GO (+$200), Income/Luxury Tax, Jail, Free Parking, Go To Jail.
 * - Doubles extra roll & 3-doubles speeding to Jail
 * - Jail: Pay $50, use Get Out of Jail Free card, or roll doubles (max 3 tries)
 * - Unowned property: Buy OR Open Auction (all active players can bid)
 * - Monopoly 2x base rent, even building & selling rules, 32 houses / 12 hotels bank cap
 * - Mortgage / Unmortgage (+10% interest), no rent on mortgaged tiles
 * - Player-to-player Trading (cash + properties + Jail Free cards)
 * - Debt recovery before bankruptcy, full asset transfer on bankruptcy
 * - Optional AI bot players so you can play solo or fill empty seats
 * - Bilingual action logs ({ en, fa }) so every player uses their preferred language
 */

export type TileKind =
  | "go"
  | "street"
  | "airport"
  | "utility"
  | "tax"
  | "chance"
  | "treasure"
  | "jail"
  | "parking"
  | "go_to_jail";

export type ColorGroup =
  | "brown"
  | "lightblue"
  | "pink"
  | "orange"
  | "red"
  | "yellow"
  | "green"
  | "darkblue";

export const PAWN_IDS = ["car", "ship", "plane", "crown", "rocket", "hat", "star", "gem"] as const;
export type PawnId = typeof PAWN_IDS[number];
export const PAWN_COLORS: readonly string[] = [
  "#ef4444", // red
  "#3b82f6", // blue
  "#10b981", // emerald
  "#f59e0b", // amber
  "#a855f7", // violet
  "#06b6d4", // cyan
  "#f472b6", // rose
  "#a3e635", // lime
];

export const GROUP_COLORS: Record<ColorGroup, string> = {
  brown: "#8d5524",
  lightblue: "#38bdf8",
  pink: "#ec4899",
  orange: "#f97316",
  red: "#ef4444",
  yellow: "#eab308",
  green: "#22c55e",
  darkblue: "#2563eb",
};

export interface BoardTile {
  id: number;
  kind: TileKind;
  nameEn: string;
  nameFa: string;
  countryEn?: string;
  countryFa?: string;
  flag?: string;
  group?: ColorGroup;
  price?: number;
  mortgage?: number;
  houseCost?: number;
  rent?: readonly number[]; // [base, 1h, 2h, 3h, 4h, hotel]
  taxAmount?: number;
}

export const BOARD_TILES: readonly BoardTile[] = [
  { id: 0, kind: "go", nameEn: "GO", nameFa: "شروع" },
  { id: 1, kind: "street", nameEn: "Salvador", nameFa: "سالوادور", countryEn: "Brazil", countryFa: "برزیل", flag: "BR", group: "brown", price: 60, mortgage: 30, houseCost: 50, rent: [2, 10, 30, 90, 160, 250] },
  { id: 2, kind: "treasure", nameEn: "Treasure", nameFa: "گنجینه" },
  { id: 3, kind: "street", nameEn: "Rio", nameFa: "ریو", countryEn: "Brazil", countryFa: "برزیل", flag: "BR", group: "brown", price: 60, mortgage: 30, houseCost: 50, rent: [4, 20, 60, 180, 320, 450] },
  { id: 4, kind: "tax", nameEn: "Income Tax", nameFa: "مالیات درآمد", taxAmount: 200 },
  { id: 5, kind: "airport", nameEn: "JFK Airport", nameFa: "فرودگاه JFK", countryEn: "USA", countryFa: "آمریکا", flag: "US", price: 200, mortgage: 100 },
  { id: 6, kind: "street", nameEn: "Valencia", nameFa: "والنسیا", countryEn: "Spain", countryFa: "اسپانیا", flag: "ES", group: "lightblue", price: 100, mortgage: 50, houseCost: 50, rent: [6, 30, 90, 270, 400, 550] },
  { id: 7, kind: "chance", nameEn: "Surprise", nameFa: "شانس" },
  { id: 8, kind: "street", nameEn: "Madrid", nameFa: "مادرید", countryEn: "Spain", countryFa: "اسپانیا", flag: "ES", group: "lightblue", price: 100, mortgage: 50, houseCost: 50, rent: [6, 30, 90, 270, 400, 550] },
  { id: 9, kind: "street", nameEn: "Barcelona", nameFa: "بارسلونا", countryEn: "Spain", countryFa: "اسپانیا", flag: "ES", group: "lightblue", price: 120, mortgage: 60, houseCost: 50, rent: [8, 40, 100, 300, 450, 600] },
  { id: 10, kind: "jail", nameEn: "Jail / Visit", nameFa: "زندان / ملاقات" },
  { id: 11, kind: "street", nameEn: "Venice", nameFa: "ونیز", countryEn: "Italy", countryFa: "ایتالیا", flag: "IT", group: "pink", price: 140, mortgage: 70, houseCost: 100, rent: [10, 50, 150, 450, 625, 750] },
  { id: 12, kind: "utility", nameEn: "Electric Co.", nameFa: "نیروگاه برق", price: 150, mortgage: 75 },
  { id: 13, kind: "street", nameEn: "Milan", nameFa: "میلان", countryEn: "Italy", countryFa: "ایتالیا", flag: "IT", group: "pink", price: 140, mortgage: 70, houseCost: 100, rent: [10, 50, 150, 450, 625, 750] },
  { id: 14, kind: "street", nameEn: "Rome", nameFa: "رم", countryEn: "Italy", countryFa: "ایتالیا", flag: "IT", group: "pink", price: 160, mortgage: 80, houseCost: 100, rent: [12, 60, 180, 500, 700, 900] },
  { id: 15, kind: "airport", nameEn: "Heathrow", nameFa: "فرودگاه هیترو", countryEn: "UK", countryFa: "انگلیس", flag: "GB", price: 200, mortgage: 100 },
  { id: 16, kind: "street", nameEn: "Hamburg", nameFa: "هامبورگ", countryEn: "Germany", countryFa: "آلمان", flag: "DE", group: "orange", price: 180, mortgage: 90, houseCost: 100, rent: [14, 70, 200, 550, 750, 950] },
  { id: 17, kind: "treasure", nameEn: "Treasure", nameFa: "گنجینه" },
  { id: 18, kind: "street", nameEn: "Munich", nameFa: "مونیخ", countryEn: "Germany", countryFa: "آلمان", flag: "DE", group: "orange", price: 180, mortgage: 90, houseCost: 100, rent: [14, 70, 200, 550, 750, 950] },
  { id: 19, kind: "street", nameEn: "Berlin", nameFa: "برلین", countryEn: "Germany", countryFa: "آلمان", flag: "DE", group: "orange", price: 200, mortgage: 100, houseCost: 100, rent: [16, 80, 220, 600, 800, 1000] },
  { id: 20, kind: "parking", nameEn: "Free Parking", nameFa: "پارکینگ آزاد" },
  { id: 21, kind: "street", nameEn: "Lyon", nameFa: "لیون", countryEn: "France", countryFa: "فرانسه", flag: "FR", group: "red", price: 220, mortgage: 110, houseCost: 150, rent: [18, 90, 250, 700, 875, 1050] },
  { id: 22, kind: "chance", nameEn: "Surprise", nameFa: "شانس" },
  { id: 23, kind: "street", nameEn: "Marseille", nameFa: "مارسی", countryEn: "France", countryFa: "فرانسه", flag: "FR", group: "red", price: 220, mortgage: 110, houseCost: 150, rent: [18, 90, 250, 700, 875, 1050] },
  { id: 24, kind: "street", nameEn: "Paris", nameFa: "پاریس", countryEn: "France", countryFa: "فرانسه", flag: "FR", group: "red", price: 240, mortgage: 120, houseCost: 150, rent: [20, 100, 300, 750, 925, 1100] },
  { id: 25, kind: "airport", nameEn: "Frankfurt", nameFa: "فرودگاه فرانکفورت", countryEn: "Germany", countryFa: "آلمان", flag: "DE", price: 200, mortgage: 100 },
  { id: 26, kind: "street", nameEn: "Osaka", nameFa: "اوساکا", countryEn: "Japan", countryFa: "ژاپن", flag: "JP", group: "yellow", price: 260, mortgage: 130, houseCost: 150, rent: [22, 110, 330, 800, 975, 1150] },
  { id: 27, kind: "street", nameEn: "Kyoto", nameFa: "کیوتو", countryEn: "Japan", countryFa: "ژاپن", flag: "JP", group: "yellow", price: 260, mortgage: 130, houseCost: 150, rent: [22, 110, 330, 800, 975, 1150] },
  { id: 28, kind: "utility", nameEn: "Water Works", nameFa: "شرکت آب", price: 150, mortgage: 75 },
  { id: 29, kind: "street", nameEn: "Tokyo", nameFa: "توکیو", countryEn: "Japan", countryFa: "ژاپن", flag: "JP", group: "yellow", price: 280, mortgage: 140, houseCost: 150, rent: [24, 120, 360, 850, 1025, 1200] },
  { id: 30, kind: "go_to_jail", nameEn: "Go To Jail", nameFa: "برو به زندان" },
  { id: 31, kind: "street", nameEn: "Manchester", nameFa: "منچستر", countryEn: "UK", countryFa: "انگلیس", flag: "GB", group: "green", price: 300, mortgage: 150, houseCost: 200, rent: [26, 130, 390, 900, 1100, 1275] },
  { id: 32, kind: "street", nameEn: "Edinburgh", nameFa: "ادینبرو", countryEn: "UK", countryFa: "انگلیس", flag: "GB", group: "green", price: 300, mortgage: 150, houseCost: 200, rent: [26, 130, 390, 900, 1100, 1275] },
  { id: 33, kind: "treasure", nameEn: "Treasure", nameFa: "گنجینه" },
  { id: 34, kind: "street", nameEn: "London", nameFa: "لندن", countryEn: "UK", countryFa: "انگلیس", flag: "GB", group: "green", price: 320, mortgage: 160, houseCost: 200, rent: [28, 150, 450, 1000, 1200, 1400] },
  { id: 35, kind: "airport", nameEn: "Haneda", nameFa: "فرودگاه هاندا", countryEn: "Japan", countryFa: "ژاپن", flag: "JP", price: 200, mortgage: 100 },
  { id: 36, kind: "chance", nameEn: "Surprise", nameFa: "شانس" },
  { id: 37, kind: "street", nameEn: "Los Angeles", nameFa: "لس‌آنجلس", countryEn: "USA", countryFa: "آمریکا", flag: "US", group: "darkblue", price: 350, mortgage: 175, houseCost: 200, rent: [35, 175, 500, 1100, 1300, 1500] },
  { id: 38, kind: "tax", nameEn: "Luxury Tax", nameFa: "مالیات لوکس", taxAmount: 100 },
  { id: 39, kind: "street", nameEn: "New York", nameFa: "نیویورک", countryEn: "USA", countryFa: "آمریکا", flag: "US", group: "darkblue", price: 400, mortgage: 200, houseCost: 200, rent: [50, 200, 600, 1400, 1700, 2000] },
];

export interface MonopolyCard {
  id: string;
  deck: "chance" | "treasure";
  textEn: string;
  textFa: string;
  effect:
    | { kind: "move"; to: number; passGo?: boolean }
    | { kind: "move_rel"; delta: number }
    | { kind: "nearest"; target: "airport" | "utility" }
    | { kind: "cash"; delta: number }
    | { kind: "all_players"; delta: number } // positive = collect from each, negative = pay each
    | { kind: "repairs"; perHouse: number; perHotel: number }
    | { kind: "jail_free" }
    | { kind: "go_to_jail" };
}

export const CHANCE_CARDS: readonly MonopolyCard[] = [
  { id: "c1", deck: "chance", textEn: "Advance to GO. Collect $200.", textFa: "به خانه شروع برو و $200 بگیر.", effect: { kind: "move", to: 0, passGo: true } },
  { id: "c2", deck: "chance", textEn: "Fly to New York!", textFa: "پرواز مستقیم به نیویورک!", effect: { kind: "move", to: 39, passGo: true } },
  { id: "c3", deck: "chance", textEn: "Advance to Berlin. If you pass GO, collect $200.", textFa: "به برلین برو. اگر از شروع رد شدی $200 بگیر.", effect: { kind: "move", to: 19, passGo: true } },
  { id: "c4", deck: "chance", textEn: "Advance to Paris. If you pass GO, collect $200.", textFa: "به پاریس برو. اگر از شروع رد شدی $200 بگیر.", effect: { kind: "move", to: 24, passGo: true } },
  { id: "c5", deck: "chance", textEn: "Advance to the nearest Airport (pay 2× rent if owned).", textFa: "به نزدیک‌ترین فرودگاه برو (اگر صاحب دارد ۲ برابر اجاره بده).", effect: { kind: "nearest", target: "airport" } },
  { id: "c6", deck: "chance", textEn: "Advance to the nearest Utility (10× dice roll if owned).", textFa: "به نزدیک‌ترین شرکت آب یا برق برو (۱۰× تاس اگر صاحب دارد).", effect: { kind: "nearest", target: "utility" } },
  { id: "c7", deck: "chance", textEn: "Bank pays you dividend of $50.", textFa: "بانک سود سهام $50 به تو می‌پردازد.", effect: { kind: "cash", delta: 50 } },
  { id: "c8", deck: "chance", textEn: "Get Out of Jail Free card!", textFa: "کارت آزادی رایگان از زندان!", effect: { kind: "jail_free" } },
  { id: "c9", deck: "chance", textEn: "Go back 3 spaces.", textFa: "۳ خانه به عقب برگرد.", effect: { kind: "move_rel", delta: -3 } },
  { id: "c10", deck: "chance", textEn: "Go directly to Jail. Do not pass GO.", textFa: "مستقیماً به زندان برو. از شروع رد نمی‌شوی.", effect: { kind: "go_to_jail" } },
  { id: "c11", deck: "chance", textEn: "Make general repairs: $25/house, $100/hotel.", textFa: "تعمیرات عمومی املاک: $25 هر خانه، $100 هر هتل.", effect: { kind: "repairs", perHouse: 25, perHotel: 100 } },
  { id: "c12", deck: "chance", textEn: "Speeding fine — pay $15.", textFa: "جریمه سرعت غیرمجاز — $15 بپرداز.", effect: { kind: "cash", delta: -15 } },
  { id: "c13", deck: "chance", textEn: "Take a trip to JFK Airport.", textFa: "سفر به فرودگاه JFK.", effect: { kind: "move", to: 5, passGo: true } },
  { id: "c14", deck: "chance", textEn: "You are elected Chair! Pay each player $50.", textFa: "رئیس هیئت‌مدیره شدی! به هر بازیکن $50 بده.", effect: { kind: "all_players", delta: -50 } },
  { id: "c15", deck: "chance", textEn: "Your building loan matures. Collect $150.", textFa: "وام ساختمانی‌ات سررسید شد. $150 دریافت کن.", effect: { kind: "cash", delta: 150 } },
  { id: "c16", deck: "chance", textEn: "Advance to London!", textFa: "به لندن سفر کن!", effect: { kind: "move", to: 34, passGo: true } },
];

export const TREASURE_CARDS: readonly MonopolyCard[] = [
  { id: "t1", deck: "treasure", textEn: "Advance to GO. Collect $200.", textFa: "به خانه شروع برو و $200 بگیر.", effect: { kind: "move", to: 0, passGo: true } },
  { id: "t2", deck: "treasure", textEn: "Bank error in your favor! Collect $200.", textFa: "اشتباه بانکی به نفع تو! $200 بگیر.", effect: { kind: "cash", delta: 200 } },
  { id: "t3", deck: "treasure", textEn: "Doctor's fee — pay $50.", textFa: "ویزیت دکتر — $50 بپرداز.", effect: { kind: "cash", delta: -50 } },
  { id: "t4", deck: "treasure", textEn: "From sale of stock you get $50.", textFa: "از فروش سهام $50 به دست آوردی.", effect: { kind: "cash", delta: 50 } },
  { id: "t5", deck: "treasure", textEn: "Get Out of Jail Free card!", textFa: "کارت آزادی رایگان از زندان!", effect: { kind: "jail_free" } },
  { id: "t6", deck: "treasure", textEn: "Go directly to Jail. Do not pass GO.", textFa: "مستقیماً به زندان برو.", effect: { kind: "go_to_jail" } },
  { id: "t7", deck: "treasure", textEn: "Holiday fund matures. Receive $100.", textFa: "صندوق تعطیلات آزاد شد. $100 بگیر.", effect: { kind: "cash", delta: 100 } },
  { id: "t8", deck: "treasure", textEn: "Income tax refund. Collect $20.", textFa: "بازپرداخت مالیات. $20 دریافت کن.", effect: { kind: "cash", delta: 20 } },
  { id: "t9", deck: "treasure", textEn: "It's your birthday! Collect $25 from every player.", textFa: "تولدت مبارک! از هر بازیکن $25 هدیه بگیر.", effect: { kind: "all_players", delta: 25 } },
  { id: "t10", deck: "treasure", textEn: "Life insurance matures. Collect $100.", textFa: "بیمه عمر سررسید شد. $100 بگیر.", effect: { kind: "cash", delta: 100 } },
  { id: "t11", deck: "treasure", textEn: "Hospital fees — pay $100.", textFa: "هزینه بیمارستان — $100 بپرداز.", effect: { kind: "cash", delta: -100 } },
  { id: "t12", deck: "treasure", textEn: "School fees — pay $50.", textFa: "شهریه دانشگاه — $50 بپرداز.", effect: { kind: "cash", delta: -50 } },
  { id: "t13", deck: "treasure", textEn: "Consultancy fee! Collect $25.", textFa: "حق مشاوره! $25 دریافت کن.", effect: { kind: "cash", delta: 25 } },
  { id: "t14", deck: "treasure", textEn: "Street repairs: $40/house, $115/hotel.", textFa: "بازسازی معابر: $40 هر خانه، $115 هر هتل.", effect: { kind: "repairs", perHouse: 40, perHotel: 115 } },
  { id: "t15", deck: "treasure", textEn: "Won second prize in a design contest! Collect $10.", textFa: "مقام دوم مسابقه طراحی! $10 بگیر.", effect: { kind: "cash", delta: 10 } },
  { id: "t16", deck: "treasure", textEn: "You inherit $100.", textFa: "$100 ارث بردی!", effect: { kind: "cash", delta: 100 } },
];

export interface MonopolyPlayer {
  id: string;
  name: string;
  avatarUrl: string | null;
  avatarColor: string;
  pawn: PawnId;
  color: string;
  isBot?: boolean;
  cash: number;
  position: number;
  inJail: boolean;
  jailTurns: number;
  jailFreeCards: number;
  bankrupt: boolean;
}

export interface PropertyState {
  ownerId: string | null;
  houses: number; // 0..4, 5 = hotel
  mortgaged: boolean;
}

export interface AuctionState {
  tileId: number;
  currentBid: number;
  highBidderId: string | null;
  passedIds: string[];
  startedBy: string;
  endsAt: number;
}

interface TradeTerms {
  toId: string;
  offerCash: number;
  offerProps: number[];
  offerJailCards: number;
  requestCash: number;
  requestProps: number[];
  requestJailCards: number;
}

export interface TradeOffer extends TradeTerms {
  id: string;
  createdAt: number;
  endsAt: number;
  fromId: string;
  counter?: boolean;
}

export interface LogEntry {
  id: string;
  en: string;
  fa: string;
  tone?: "info" | "money" | "danger" | "card" | "win";
  ts: number;
}

export interface DebtState {
  playerId: string;
  amount: number;
  creditorId: string | null; // null = Bank
  reasonEn: string;
  reasonFa: string;
  splitBetween?: string[];
  pendingJailMove?: number;
}

export interface MonopolyState {
  gameId: "monopoly";
  phase: "lobby" | "playing" | "finished";
  hostId: string;
  players: MonopolyPlayer[];
  properties: Record<number, PropertyState>;
  turnIndex: number;
  hasRolled: boolean;
  doublesCount: number;
  lastDice: [number, number] | null;
  lastMove?: { playerId: string; from: number; steps: number; ts: number };
  pendingBuyTileId: number | null;
  auction: AuctionState | null;
  trade: TradeOffer | null;
  debt: DebtState | null;
  lastCard: { deck: "chance" | "treasure"; textEn: string; textFa: string; playerId: string; ts: number } | null;
  chanceDeck: string[];
  treasureDeck: string[];
  bankHouses: number;
  bankHotels: number;
  freeParkingPot: number;
  winnerId: string | null;
  rollCount?: number;
  forfeit?: boolean;
  turnStartedAt: number;
  log: LogEntry[];
  nextBotSeq: number;
}

export interface MonopolyActor {
  id: string;
  name: string;
  avatarUrl?: string | null;
  avatarColor?: string;
}

export type MonopolyCommand =
  | { action: "join"; pawn?: PawnId }
  | { action: "select_pawn"; pawn: PawnId }
  | { action: "add_bot" }
  | { action: "remove_bot"; botId: string }
  | { action: "start" }
  | { action: "roll" }
  | { action: "buy" }
  | { action: "decline" }
  | { action: "bid"; amount: number }
  | { action: "auction_pass" }
  | { action: "build"; tileId: number }
  | { action: "sell_building"; tileId: number }
  | { action: "mortgage"; tileId: number }
  | { action: "unmortgage"; tileId: number }
  | { action: "pay_jail" }
  | { action: "use_jail_card" }
  | ({ action: "propose_trade" } & TradeTerms)
  | ({ action: "counter_trade"; tradeId: string } & TradeTerms)
  | { action: "accept_trade"; tradeId: string }
  | { action: "decline_trade"; tradeId: string }
  | { action: "bankrupt" }
  | { action: "end_turn" }
  | { action: "bot_step" }
  | { action: "leave" }
  | { action: "reset" };

export class MonopolyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MonopolyError";
  }
}

export const STARTING_CASH = 1500;
export const GO_SALARY = 200;
export const JAIL_FINE = 50;
export const JAIL_TILE = 10;
export const MAX_PLAYERS = PAWN_IDS.length;
export const MAX_LOG = 40;
export const TURN_MS = 90_000;
export const TRADE_MS = 30_000;
export const AUCTION_MS = 30_000;

const GROUP_TILES: Record<ColorGroup, number[]> = {
  brown: [1, 3],
  lightblue: [6, 8, 9],
  pink: [11, 13, 14],
  orange: [16, 18, 19],
  red: [21, 23, 24],
  yellow: [26, 27, 29],
  green: [31, 32, 34],
  darkblue: [37, 39],
};

function shuffle<T>(arr: readonly T[], rng: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function addLog(
  s: MonopolyState,
  en: string,
  fa: string,
  tone: LogEntry["tone"] = "info",
  now = Date.now()
) {
  s.log = [{ id: `${now}-${s.log.length}-${Math.random().toString(36).slice(2, 6)}`, en, fa, tone, ts: now }, ...s.log].slice(0, MAX_LOG);
}

export function initialMonopoly(host: MonopolyActor, now = Date.now(), rng = Math.random): MonopolyState {
  const state: MonopolyState = {
    gameId: "monopoly",
    phase: "lobby",
    hostId: host.id,
    players: [
      {
        id: host.id,
        name: host.name,
        avatarUrl: host.avatarUrl ?? null,
        avatarColor: host.avatarColor ?? "#f59e0b",
        pawn: PAWN_IDS[0],
        color: PAWN_COLORS[0],
        cash: STARTING_CASH,
        position: 0,
        inJail: false,
        jailTurns: 0,
        jailFreeCards: 0,
        bankrupt: false,
      },
    ],
    properties: {},
    turnIndex: 0,
    hasRolled: false,
    doublesCount: 0,
    lastDice: null,
    pendingBuyTileId: null,
    auction: null,
    trade: null,
    debt: null,
    lastCard: null,
    chanceDeck: shuffle(CHANCE_CARDS.map((c) => c.id), rng),
    treasureDeck: shuffle(TREASURE_CARDS.map((c) => c.id), rng),
    bankHouses: 32,
    bankHotels: 12,
    freeParkingPot: 0,
    winnerId: null,
    turnStartedAt: now,
    log: [],
    nextBotSeq: 1,
  };
  addLog(state, `${host.name} created a siqopoly table.`, `${host.name} میز siqopoly را ساخت.`, "info", now);
  return state;
}

export function cloneState(s: MonopolyState): MonopolyState {
  return JSON.parse(JSON.stringify(s)) as MonopolyState;
}

// Bots still take turns, pay rent and occupy a slot, but cannot keep a table alive.
export function getHumanPlayers(s: MonopolyState): MonopolyPlayer[] {
  return s.players.filter(p => !p.isBot && !p.bankrupt);
}

export function getActivePlayers(s: MonopolyState): MonopolyPlayer[] {
  return s.players.filter((p) => !p.bankrupt);
}

export function getCurrentPlayer(s: MonopolyState): MonopolyPlayer | undefined {
  return s.players[s.turnIndex];
}

export function hasFullGroup(s: MonopolyState, playerId: string, group: ColorGroup): boolean {
  return GROUP_TILES[group].every((id) => s.properties[id]?.ownerId === playerId);
}

function groupHasAnyMortgage(s: MonopolyState, group: ColorGroup): boolean {
  return GROUP_TILES[group].some((id) => s.properties[id]?.mortgaged);
}

function groupHasAnyBuildings(s: MonopolyState, group: ColorGroup): boolean {
  return GROUP_TILES[group].some((id) => (s.properties[id]?.houses ?? 0) > 0);
}

export function calculateRent(
  s: MonopolyState,
  tileId: number,
  diceSum: number,
  multiplierOverride?: { airport2x?: boolean; utility10x?: boolean }
): number {
  const tile = BOARD_TILES[tileId];
  const prop = s.properties[tileId];
  if (!prop?.ownerId || prop.mortgaged) return 0;

  if (tile.kind === "street" && tile.rent && tile.group) {
    if (prop.houses > 0) return tile.rent[Math.min(5, prop.houses)];
    return hasFullGroup(s, prop.ownerId, tile.group) ? tile.rent[0] * 2 : tile.rent[0];
  }
  if (tile.kind === "airport") {
    const owned = BOARD_TILES.filter(
      (t) => t.kind === "airport" && s.properties[t.id]?.ownerId === prop.ownerId
    ).length;
    const base = [0, 25, 50, 100, 200][Math.min(4, owned)] ?? 25;
    return multiplierOverride?.airport2x ? base * 2 : base;
  }
  if (tile.kind === "utility") {
    const owned = BOARD_TILES.filter(
      (t) => t.kind === "utility" && s.properties[t.id]?.ownerId === prop.ownerId
    ).length;
    const mult = multiplierOverride?.utility10x || owned >= 2 ? 10 : 4;
    return Math.max(1, diceSum) * mult;
  }
  return 0;
}

export function computeNetWorth(s: MonopolyState, playerId: string): number {
  const p = s.players.find((x) => x.id === playerId);
  if (!p) return 0;
  let total = p.cash;
  for (const tile of BOARD_TILES) {
    const prop = s.properties[tile.id];
    if (prop?.ownerId === playerId) {
      total += prop.mortgaged ? (tile.mortgage ?? 0) : (tile.price ?? 0);
      if (prop.houses > 0 && tile.houseCost) {
        total += prop.houses * tile.houseCost;
      }
    }
  }
  return total;
}

function chargePlayer(
  s: MonopolyState,
  player: MonopolyPlayer,
  amount: number,
  creditorId: string | null,
  reasonEn: string,
  reasonFa: string,
  now: number
) {
  if (amount <= 0) return;
  if (player.cash >= amount) {
    player.cash -= amount;
    if (creditorId) {
      const cred = s.players.find((p) => p.id === creditorId);
      if (cred && !cred.bankrupt) cred.cash += amount;
    }
    return;
  }
  s.debt = { playerId: player.id, amount, creditorId, reasonEn, reasonFa };
  addLog(
    s,
    `${player.name} owes $${amount} (${reasonEn}) — raise cash or go bankrupt.`,
    `${player.name} مبلغ $${amount} بدهکار است (${reasonFa}) — نقدینگی تأمین کن یا ورشکست شو.`,
    "danger",
    now
  );
}

function settleDebt(s: MonopolyState, player: MonopolyPlayer, now: number, rng: () => number) {
  const d = s.debt;
  if (!d || d.playerId !== player.id || player.cash < d.amount) return;
  s.debt = null;
  chargePlayer(s, player, d.amount, d.creditorId, d.reasonEn, d.reasonFa, now);
  if (d.splitBetween?.length) {
    for (const other of getActivePlayers(s)) {
      if (d.splitBetween.includes(other.id)) other.cash += d.amount / d.splitBetween.length;
    }
  }
  if (d.pendingJailMove) {
    player.position = (player.position + d.pendingJailMove) % 40;
    s.lastMove = { playerId: player.id, from: JAIL_TILE, steps: d.pendingJailMove, ts: now };
    resolveLanding(s, player, d.pendingJailMove, now, rng);
  }
}

function returnJailCard(s: MonopolyState) {
  if (!s.chanceDeck.includes("c8")) s.chanceDeck.push("c8");
  else if (!s.treasureDeck.includes("t5")) s.treasureDeck.push("t5");
}

function sendToJail(s: MonopolyState, player: MonopolyPlayer, now: number) {
  player.position = JAIL_TILE;
  player.inJail = true;
  player.jailTurns = 0;
  s.doublesCount = 0;
  s.pendingBuyTileId = null;
  s.hasRolled = true;
  addLog(s, `${player.name} was sent to Jail!`, `${player.name} به زندان رفت!`, "danger", now);
}

function resolveLanding(
  s: MonopolyState,
  player: MonopolyPlayer,
  diceSum: number,
  now: number,
  rng: () => number,
  cardMult?: { airport2x?: boolean; utility10x?: boolean }
) {
  const tile = BOARD_TILES[player.position];

  if (tile.kind === "go_to_jail") {
    sendToJail(s, player, now);
    return;
  }

  if (tile.kind === "tax" && tile.taxAmount) {
    chargePlayer(s, player, tile.taxAmount, null, tile.nameEn, tile.nameFa, now);
    if (!s.debt) {
      addLog(
        s,
        `${player.name} paid $${tile.taxAmount} for ${tile.nameEn}.`,
        `${player.name} مبلغ $${tile.taxAmount} بابت ${tile.nameFa} پرداخت کرد.`,
        "danger",
        now
      );
    }
    return;
  }

  if (tile.kind === "chance" || tile.kind === "treasure") {
    const isChance = tile.kind === "chance";
    const deck = isChance ? s.chanceDeck : s.treasureDeck;
    const pool = isChance ? CHANCE_CARDS : TREASURE_CARDS;
    if (deck.length === 0) {
      deck.push(...shuffle(pool.map((c) => c.id), rng));
    }
    const cardId = deck.shift()!;
    const card = pool.find((c) => c.id === cardId) ?? pool[0];
    s.lastCard = {
      deck: card.deck,
      textEn: card.textEn,
      textFa: card.textFa,
      playerId: player.id,
      ts: now,
    };
    addLog(
      s,
      `${player.name} drew ${isChance ? "Surprise" : "Treasure"}: ${card.textEn}`,
      `${player.name} کارت ${isChance ? "شانس" : "گنجینه"} کشید: ${card.textFa}`,
      "card",
      now
    );

    const eff = card.effect;
    if (eff.kind === "jail_free") {
      player.jailFreeCards += 1;
      return;
    }
    // Return regular card to bottom of deck
    deck.push(cardId);

    if (eff.kind === "go_to_jail") {
      sendToJail(s, player, now);
      return;
    }
    if (eff.kind === "cash") {
      if (eff.delta >= 0) {
        player.cash += eff.delta;
      } else {
        chargePlayer(s, player, -eff.delta, null, "Card fee", "جریمه کارت", now);
      }
      return;
    }
    if (eff.kind === "all_players") {
      const others = s.players.filter((p) => !p.bankrupt && p.id !== player.id);
      if (eff.delta >= 0) {
        for (const o of others) {
          const paid = Math.min(o.cash, eff.delta);
          o.cash -= paid;
          player.cash += paid;
        }
      } else {
        const total = others.length * -eff.delta;
        if (player.cash >= total) {
          player.cash -= total;
          for (const o of others) o.cash += -eff.delta;
        } else {
          chargePlayer(s, player, total, null, "Pay all players", "پرداخت به همه بازیکنان", now);
          if (s.debt) s.debt.splitBetween = others.map((p) => p.id);
        }
      }
      return;
    }
    if (eff.kind === "repairs") {
      let cost = 0;
      for (const t of BOARD_TILES) {
        const pr = s.properties[t.id];
        if (pr?.ownerId === player.id && pr.houses > 0) {
          cost += pr.houses === 5 ? eff.perHotel : pr.houses * eff.perHouse;
        }
      }
      if (cost > 0) {
        chargePlayer(s, player, cost, null, "Property repairs", "تعمیرات املاک", now);
      }
      return;
    }
    if (eff.kind === "move") {
      if (eff.passGo && eff.to <= player.position) {
        player.cash += GO_SALARY;
        addLog(s, `${player.name} passed GO (+$${GO_SALARY}).`, `${player.name} از شروع عبور کرد (+$${GO_SALARY}).`, "money", now);
      }
      player.position = eff.to;
      if (eff.to !== 0) {
        resolveLanding(s, player, diceSum, now, rng);
      }
      return;
    }
    if (eff.kind === "move_rel") {
      player.position = (player.position + eff.delta + 40) % 40;
      resolveLanding(s, player, diceSum, now, rng);
      return;
    }
    if (eff.kind === "nearest") {
      const targetIds = BOARD_TILES.filter((t) => t.kind === eff.target).map((t) => t.id);
      let next = targetIds.find((id) => id > player.position);
      if (next === undefined) {
        next = targetIds[0];
        player.cash += GO_SALARY;
        addLog(s, `${player.name} passed GO (+$${GO_SALARY}).`, `${player.name} از شروع عبور کرد (+$${GO_SALARY}).`, "money", now);
      }
      player.position = next;
      resolveLanding(
        s,
        player,
        diceSum,
        now,
        rng,
        eff.target === "airport" ? { airport2x: true } : { utility10x: true }
      );
      return;
    }
    return;
  }

  if (tile.kind === "street" || tile.kind === "airport" || tile.kind === "utility") {
    const prop = s.properties[tile.id];
    if (!prop?.ownerId) {
      s.pendingBuyTileId = tile.id;
      return;
    }
    if (prop.ownerId === player.id) return;
    if (prop.mortgaged) {
      addLog(
        s,
        `${tile.nameEn} is mortgaged — no rent due.`,
        `${tile.nameFa} در رهن است — اجاره ندارد.`,
        "info",
        now
      );
      return;
    }
    const owner = s.players.find((p) => p.id === prop.ownerId);
    if (!owner || owner.bankrupt) return;
    const rent = calculateRent(s, tile.id, diceSum, cardMult);
    chargePlayer(s, player, rent, owner.id, `${tile.nameEn} rent`, `اجاره ${tile.nameFa}`, now);
    if (!s.debt) {
      addLog(
        s,
        `${player.name} paid $${rent} rent to ${owner.name} (${tile.nameEn}).`,
        `${player.name} مبلغ $${rent} اجاره ${tile.nameFa} به ${owner.name} پرداخت کرد.`,
        "money",
        now
      );
    }
  }
}

function advanceTurn(s: MonopolyState, now: number) {
  s.trade = null;
  s.pendingBuyTileId = null;
  s.hasRolled = false;
  s.doublesCount = 0;
  s.turnStartedAt = now;
  const n = s.players.length;
  for (let i = 1; i <= n; i++) {
    const idx = (s.turnIndex + i) % n;
    if (!s.players[idx].bankrupt) {
      s.turnIndex = idx;
      break;
    }
  }
}

function checkWinner(s: MonopolyState, now: number) {
  const active = getActivePlayers(s);
  // If the last human is eliminated, rank the remaining bots instead of
  // waiting for a participant who can no longer advance the match.
  if (active.length > 1 && active.every(p => p.isBot)) {
    active.sort((a, b) => computeNetWorth(s, b.id) - computeNetWorth(s, a.id));
    active.length = 1;
  }
  if (active.length === 1 && s.phase === "playing") {
    s.trade = null;
    s.phase = "finished";
    s.winnerId = active[0].id;
    s.auction = null;
    s.debt = null;
    s.pendingBuyTileId = null;
    addLog(
      s,
      `🏆 ${active[0].name} wins siqopoly!`,
      `🏆 ${active[0].name} برنده siqopoly شد!`,
      "win",
      now
    );
  }
}

function liquidatePlayer(s: MonopolyState, player: MonopolyPlayer, creditorId: string | null, now: number) {
  player.bankrupt = true;
  const creditor = creditorId ? s.players.find((p) => p.id === creditorId && !p.bankrupt) : undefined;
  if (creditor) {
    creditor.cash += Math.max(0, player.cash);
    creditor.jailFreeCards += player.jailFreeCards;
  }
  if (!creditor) {
    for (let i = 0; i < player.jailFreeCards; i++) returnJailCard(s);
  }
  if (player.id === s.hostId) {
    s.hostId = getActivePlayers(s).find((p) => !p.isBot)?.id ?? s.hostId;
  }
  if (s.auction?.highBidderId === player.id) {
    s.auction.highBidderId = null;
    s.auction.currentBid = 0;
    s.auction.passedIds = [];
  }
  if (s.debt?.creditorId === player.id) s.debt.creditorId = null;
  player.cash = 0;
  player.jailFreeCards = 0;
  for (const tile of BOARD_TILES) {
    const pr = s.properties[tile.id];
    if (pr?.ownerId === player.id) {
      if (creditor) {
        pr.ownerId = creditor.id;
      } else {
        // Return buildings to bank and unown property
        if (pr.houses === 5) s.bankHotels += 1;
        else s.bankHouses += pr.houses;
        delete s.properties[tile.id];
      }
    }
  }
  if (s.debt?.playerId === player.id) s.debt = null;
  if (s.trade && (s.trade.fromId === player.id || s.trade.toId === player.id)) finishTrade(s, now);
  addLog(
    s,
    `${player.name} went bankrupt${creditor ? ` to ${creditor.name}` : ""}!`,
    `${player.name} ورشکست شد${creditor ? ` (املاک به ${creditor.name} منتقل شد)` : ""}!`,
    "danger",
    now
  );
  checkWinner(s, now);
  if (s.phase === "playing" && getCurrentPlayer(s)?.id === player.id) {
    advanceTurn(s, now);
  }
}

function finalizeAuction(s: MonopolyState, now: number) {
  const auc = s.auction;
  if (!auc) return;
  const tile = BOARD_TILES[auc.tileId];
  if (auc.highBidderId && auc.currentBid > 0) {
    const winner = s.players.find((p) => p.id === auc.highBidderId && !p.bankrupt);
    if (winner && winner.cash >= auc.currentBid) {
      winner.cash -= auc.currentBid;
      s.properties[auc.tileId] = { ownerId: winner.id, houses: 0, mortgaged: false };
      addLog(
        s,
        `${winner.name} won ${tile.nameEn} at auction for $${auc.currentBid}!`,
        `${winner.name} ملک ${tile.nameFa} را در مزایده به مبلغ $${auc.currentBid} برد!`,
        "money",
        now
      );
    }
  } else {
    addLog(
      s,
      `No bids — ${tile.nameEn} stays with the Bank.`,
      `بدون پیشنهاد — ${tile.nameFa} در اختیار بانک ماند.`,
      "info",
      now
    );
  }
  // Auctions have their own clock. Only charge time before the auction.
  const pausedAt = Math.max(s.turnStartedAt, auc.endsAt - AUCTION_MS);
  s.turnStartedAt += Math.max(0, now - pausedAt);
  s.auction = null;
  if (now >= s.turnStartedAt + TURN_MS) advanceTurn(s, now);
}

function rollPair(rng: () => number): [number, number] {
  const d1 = Math.floor(rng() * 6) + 1;
  const d2 = Math.floor(rng() * 6) + 1;
  return [d1, d2];
}

function executeRoll(s: MonopolyState, player: MonopolyPlayer, now: number, rng: () => number) {
  const [d1, d2] = rollPair(rng);
  const sum = d1 + d2;
  const isDouble = d1 === d2;
  s.lastDice = [d1, d2];
  s.rollCount = (s.rollCount ?? 0) + 1;
  s.lastMove = { playerId: player.id, from: player.position, steps: 0, ts: now };

  if (player.inJail) {
    if (isDouble) {
      player.inJail = false;
      player.jailTurns = 0;
      s.doublesCount = 0;
      s.hasRolled = true;
      addLog(
        s,
        `${player.name} rolled doubles [${d1}+${d2}] and escaped Jail!`,
        `${player.name} جفت آورد [${d1}+${d2}] و از زندان آزاد شد!`,
        "money",
        now
      );
      s.lastMove.steps = sum;
      player.position = (player.position + sum) % 40;
      resolveLanding(s, player, sum, now, rng);
    } else {
      player.jailTurns += 1;
      s.hasRolled = true;
      if (player.jailTurns >= 3) {
        player.inJail = false;
        player.jailTurns = 0;
        addLog(
          s,
          `${player.name} rolled [${d1}+${d2}] (3rd try) — must pay $${JAIL_FINE} bail.`,
          `${player.name} آورد [${d1}+${d2}] (تلاش سوم) — باید $${JAIL_FINE} وثیقه بدهد.`,
          "danger",
          now
        );
        chargePlayer(s, player, JAIL_FINE, null, "Jail bail", "وثیقه زندان", now);
        if (s.debt) {
          s.debt.pendingJailMove = sum;
          return;
        }
        s.lastMove.steps = sum;
        player.position = (player.position + sum) % 40;
        resolveLanding(s, player, sum, now, rng);
      } else {
        addLog(
          s,
          `${player.name} rolled [${d1}+${d2}] — stays in Jail (${player.jailTurns}/3).`,
          `${player.name} آورد [${d1}+${d2}] — در زندان می‌ماند (${player.jailTurns}/3).`,
          "info",
          now
        );
      }
    }
    return;
  }

  if (isDouble) {
    s.doublesCount += 1;
    if (s.doublesCount >= 3) {
      addLog(
        s,
        `${player.name} rolled 3 doubles in a row [${d1}+${d2}] — speeding!`,
        `${player.name} سه بار پشت‌سرهم جفت آورد [${d1}+${d2}] — جریمه سرعت!`,
        "danger",
        now
      );
      sendToJail(s, player, now);
      return;
    }
    s.hasRolled = false; // gets extra roll after resolving
  } else {
    s.doublesCount = 0;
    s.hasRolled = true;
  }

  s.lastMove.steps = sum;
  const oldPos = player.position;
  player.position = (player.position + sum) % 40;
  const passedGo = player.position < oldPos;
  if (passedGo) {
    player.cash += GO_SALARY;
  }

  const tile = BOARD_TILES[player.position];
  addLog(
    s,
    `${player.name} rolled [${d1}+${d2}] → ${tile.nameEn}${isDouble ? " (Doubles!)" : ""}${passedGo ? ` (+$${GO_SALARY})` : ""}.`,
    `${player.name} آورد [${d1}+${d2}] ← ${tile.nameFa}${isDouble ? " (جفت!)" : ""}${passedGo ? ` (+$${GO_SALARY})` : ""}.`,
    passedGo ? "money" : "info",
    now
  );

  resolveLanding(s, player, sum, now, rng);
}

function raiseFunds(s: MonopolyState, current: MonopolyPlayer, now: number, rng: () => number): MonopolyState {
  // Prefer mortgages to selling buildings.
  const toMortgage = BOARD_TILES.find((t) => {
    const pr = s.properties[t.id];
    return pr?.ownerId === current.id && !pr.mortgaged && pr.houses === 0 && (!t.group || !groupHasAnyBuildings(s, t.group));
  });
  if (toMortgage && toMortgage.mortgage) {
    s.properties[toMortgage.id].mortgaged = true;
    current.cash += toMortgage.mortgage;
    settleDebt(s, current, now, rng);
    return s;
  }
  const improved = BOARD_TILES.find((tile) => {
    const prop = s.properties[tile.id];
    return tile.group && prop?.ownerId === current.id && prop.houses > 0 &&
      (prop.houses < 5 || s.bankHouses >= 4) &&
      GROUP_TILES[tile.group].every((id) => s.properties[id].houses <= prop.houses);
  });
  if (improved) {
    return applyMonopolyCommand(s, { action: "sell_building", tileId: improved.id }, current, { now, rng });
  }
  liquidatePlayer(s, current, s.debt?.creditorId ?? null, now);
  return s;
}

function isTradeWindow(s: MonopolyState, id: string, now: number): boolean {
  const turnTime = s.trade?.createdAt ?? now;
  return s.phase === "playing" && turnTime < s.turnStartedAt + TURN_MS && getCurrentPlayer(s)?.id === id &&
    s.hasRolled && s.pendingBuyTileId === null && !s.debt && !s.auction;
}

// A preview can be incomplete. It never reserves assets or starts a response clock.
export function canPreviewTrade(s: MonopolyState, actor: string, terms: TradeTerms, now: number, movingId?: number): boolean {
  const current = getCurrentPlayer(s);
  if (!current || !isTradeWindow(s, current.id, now)) return false;
  const t = s.trade;
  if (t ? t.toId !== actor || t.fromId !== terms.toId || now >= t.endsAt : current.id !== actor) return false;
  const from = s.players.find(p => p.id === actor && !p.bankrupt && !p.isBot);
  const to = s.players.find(p => p.id === terms.toId && !p.bankrupt && p.id !== actor);
  if (!from || !to || terms.offerJailCards > from.jailFreeCards || terms.requestJailCards > to.jailFreeCards) return false;
  const owns = (id: number, userId: string) => {
    const tile = BOARD_TILES[id];
    return s.properties[id]?.ownerId === userId && !!tile && (!tile.group || !groupHasAnyBuildings(s, tile.group));
  };
  const ids = [...terms.offerProps, ...terms.requestProps];
  return new Set(ids).size === ids.length && terms.offerProps.every(id => owns(id, actor)) &&
    terms.requestProps.every(id => owns(id, to.id)) &&
    (movingId === undefined || owns(movingId, actor) || owns(movingId, to.id));
}

function pendingTrade(s: MonopolyState, id: string, now: number): TradeOffer {
  const trade = s.trade, current = getCurrentPlayer(s);
  if (!trade || trade.id !== id || now >= trade.endsAt || !current ||
      (current.id !== trade.fromId && current.id !== trade.toId) || !isTradeWindow(s, current.id, now)) {
    throw new MonopolyError("Trade expired.");
  }
  return trade;
}

function finishTrade(s: MonopolyState, now: number) {
  const trade = s.trade;
  // A delayed poll must not extend the pause beyond the response deadline.
  // Older saved offers have no timestamps and expire without extra time.
  if (trade?.createdAt != null && trade.endsAt != null) {
    s.turnStartedAt += Math.max(0, Math.min(now, trade.endsAt) - trade.createdAt);
  }
  s.trade = null;
}

// Called from the existing session reads and writes, with a revision check
// before persisting. An unchanged reference requires no database write.
export function tickMonopoly(input: MonopolyState, now: number, rng = Math.random): MonopolyState {
  if (input.phase !== "playing") return input;
  if (input.trade) {
    if (now < input.trade.endsAt) return input;
    const state = cloneState(input);
    finishTrade(state, now);
    addLog(state, "Trade declined automatically. No response in time.",
      "مهلت پاسخ تمام شد و پیشنهاد معامله خودکار رد شد.", "info", now);
    // The remaining turn may also have expired while everyone was offline.
    return tickMonopoly(state, now, rng);
  }
  if (input.auction) {
    if (now < input.auction.endsAt) return input;
    const state = cloneState(input);
    finalizeAuction(state, now);
    return state;
  }
  if (now < input.turnStartedAt + TURN_MS) return input;
  let s = cloneState(input);
  const player = s.players[s.turnIndex];
  addLog(s, `Time is up for ${player.name}.`, `وقت ${player.name} تمام شد.`, "info", now);
  // Waiting out the clock must not let a player dodge rent or erase a debt.
  if (!s.hasRolled && !s.debt && s.pendingBuyTileId === null) executeRoll(s, player, now, rng);
  while (s.debt?.playerId === player.id) {
    s = raiseFunds(s, s.players[s.turnIndex], now, rng);
    if (s.phase !== "playing" || s.players[s.turnIndex].id !== player.id) return s;
  }
  if (s.pendingBuyTileId !== null) {
    // Preserve the other players' chance to bid, then advance at settlement.
    return applyMonopolyCommand(s, { action: "decline" }, player, { now, rng });
  }
  advanceTurn(s, now);
  return s;
}

export function applyMonopolyCommand(
  input: MonopolyState,
  command: MonopolyCommand,
  actor: MonopolyActor,
  opts: { now?: number; rng?: () => number; isAdmin?: boolean } = {}
): MonopolyState {
  const now = opts.now ?? Date.now();
  const rng = opts.rng ?? Math.random;
  const s = cloneState(input);
  const canHost = actor.id === s.hostId || Boolean(opts.isAdmin);
  const profile = s.players.find((p) => p.id === actor.id && !p.isBot);
  if (profile && actor.avatarUrl !== undefined) profile.avatarUrl = actor.avatarUrl;

  if (command.action === "reset") {
    if (s.phase !== "finished") throw new MonopolyError("The match has not finished.");
    if (!canHost) throw new MonopolyError("Only the host can reset the table.");
    const host = s.players.find((p) => p.id === s.hostId);
    return initialMonopoly(host ?? actor, now, rng);
  }

  if (command.action === "join") {
    if (s.phase !== "lobby") throw new MonopolyError("Game already started.");
    if (s.players.some((p) => p.id === actor.id)) return s;
    if (s.players.length >= MAX_PLAYERS) throw new MonopolyError("Table is full.");
    const usedPawns = new Set(s.players.map((p) => p.pawn));
    const pawn = command.pawn && !usedPawns.has(command.pawn)
      ? command.pawn
      : PAWN_IDS.find((id) => !usedPawns.has(id)) ?? PAWN_IDS[0];
    const usedColors = new Set(s.players.map((p) => p.color));
    const color = PAWN_COLORS.find((c) => !usedColors.has(c)) ?? PAWN_COLORS[s.players.length % PAWN_COLORS.length];
    s.players.push({
      id: actor.id,
      name: actor.name,
      avatarUrl: actor.avatarUrl ?? null,
      avatarColor: actor.avatarColor ?? color,
      pawn,
      color,
      cash: STARTING_CASH,
      position: 0,
      inJail: false,
      jailTurns: 0,
      jailFreeCards: 0,
      bankrupt: false,
    });
    addLog(s, `${actor.name} joined the table.`, `${actor.name} به میز پیوست.`, "info", now);
    return s;
  }

  if (command.action === "select_pawn") {
    if (s.phase !== "lobby") throw new MonopolyError("Cannot change pawn after starting.");
    const me = s.players.find((p) => p.id === actor.id);
    if (!me) throw new MonopolyError("Join the game first.");
    if (s.players.some((p) => p.id !== actor.id && p.pawn === command.pawn)) {
      throw new MonopolyError("That pawn is already taken.");
    }
    me.pawn = command.pawn;
    return s;
  }

  if (command.action === "add_bot") {
    if (s.phase !== "lobby") throw new MonopolyError("Game already started.");
    if (!canHost) throw new MonopolyError("Only the host can add bots.");
    if (s.players.length >= MAX_PLAYERS) throw new MonopolyError("Table is full.");
    const num = s.nextBotSeq++;
    const usedPawns = new Set(s.players.map((p) => p.pawn));
    const pawn = PAWN_IDS.find((id) => !usedPawns.has(id)) ?? PAWN_IDS[0];
    const usedColors = new Set(s.players.map((p) => p.color));
    const color = PAWN_COLORS.find((c) => !usedColors.has(c)) ?? PAWN_COLORS[s.players.length % PAWN_COLORS.length];
    const botNames = ["Atlas Bot", "Nova Bot", "Metro Bot", "Prime Bot", "Apex Bot", "Luna Bot", "Orbit Bot"];
    const name = botNames[(num - 1) % botNames.length];
    s.players.push({
      id: `bot-${num}`,
      name,
      avatarUrl: null,
      avatarColor: color,
      pawn,
      color,
      isBot: true,
      cash: STARTING_CASH,
      position: 0,
      inJail: false,
      jailTurns: 0,
      jailFreeCards: 0,
      bankrupt: false,
    });
    addLog(s, `${name} joined the table.`, `${name} به میز اضافه شد.`, "info", now);
    return s;
  }

  if (command.action === "remove_bot") {
    if (s.phase !== "lobby") throw new MonopolyError("Game already started.");
    if (!canHost) throw new MonopolyError("Only the host can remove bots.");
    s.players = s.players.filter((p) => !(p.isBot && p.id === command.botId));
    return s;
  }

  if (command.action === "leave") {
    if (!s.players.some((p) => p.id === actor.id)) throw new MonopolyError("You are not playing.");
    if (s.phase !== "playing") {
      s.players = s.players.filter((p) => p.id !== actor.id);
      if (s.hostId === actor.id) {
        const nextHost = getHumanPlayers(s)[0];
        s.hostId = nextHost?.id ?? "";
      }
      addLog(s, `${actor.name} left the lobby.`, `${actor.name} از لابی خارج شد.`, "info", now);
      return s;
    }
    const me = s.players.find((p) => p.id === actor.id && !p.bankrupt);
    if (me) {
      liquidatePlayer(s, me, s.debt?.playerId === me.id ? s.debt.creditorId : null, now);
      if (s.winnerId) s.forfeit = true;
    }
    return s;
  }

  if (command.action === "start") {
    if (s.phase !== "lobby") throw new MonopolyError("Game already started.");
    if (!canHost) throw new MonopolyError("Only the host can start the game.");
    if (s.players.length < 2) throw new MonopolyError("Need at least 2 players (or add a bot).");
    s.phase = "playing";
    s.turnIndex = 0;
    s.turnStartedAt = now;
    addLog(s, "Game started! Roll the dice.", "بازی شروع شد! تاس بیندازید.", "win", now);
    return s;
  }

  if (s.phase !== "playing") throw new MonopolyError("Game is not currently active.");

  const player = s.players.find((p) => p.id === actor.id && !p.bankrupt);
  const current = getCurrentPlayer(s);
  if (!current) throw new MonopolyError("No active player.");

  if (!player) throw new MonopolyError("You are not playing.");
  if (s.auction && now >= s.auction.endsAt) {
    finalizeAuction(s, now);
    return s;
  }
  if (s.auction && !["bot_step", "bid", "auction_pass"].includes(command.action)) {
    throw new MonopolyError("Finish the auction first.");
  }

  // Allow any seated player to drive a bot turn so matches never stall.
  if (command.action === "bot_step") {
    if (s.auction) {
      const eligible = getActivePlayers(s).filter(
        (p) => p.isBot && !s.auction!.passedIds.includes(p.id) && s.auction!.highBidderId !== p.id
      );
      if (!eligible.length) throw new MonopolyError("Waiting for human bids.");
      const bot = eligible[0];
      const tile = BOARD_TILES[s.auction.tileId];
      const maxBid = Math.min(bot.cash - 100, Math.round((tile.price ?? 100) * 0.95));
      if (s.auction.currentBid + 10 <= maxBid) {
        s.auction.currentBid += 10;
        s.auction.highBidderId = bot.id;
        addLog(s, `${bot.name} bid $${s.auction.currentBid}.`, `${bot.name} پیشنهاد $${s.auction.currentBid} داد.`, "info", now);
      } else {
        s.auction.passedIds.push(bot.id);
        addLog(s, `${bot.name} passed the auction.`, `${bot.name} از مزایده گذشت.`, "info", now);
      }
      const remaining = getActivePlayers(s).filter(
        (p) => !s.auction!.passedIds.includes(p.id) && p.id !== s.auction!.highBidderId
      );
      if (remaining.length === 0) finalizeAuction(s, now);
      return s;
    }
    if (!current.isBot) throw new MonopolyError("Current player is not a bot.");
    if (s.debt && s.debt.playerId === current.id) {
      return raiseFunds(s, current, now, rng);
    }
    if (s.pendingBuyTileId !== null) {
      const tile = BOARD_TILES[s.pendingBuyTileId];
      if (tile.price && current.cash >= tile.price + 120) {
        current.cash -= tile.price;
        s.properties[tile.id] = { ownerId: current.id, houses: 0, mortgaged: false };
        s.pendingBuyTileId = null;
        addLog(s, `${current.name} bought ${tile.nameEn} for $${tile.price}.`, `${current.name} ملک ${tile.nameFa} را به قیمت $${tile.price} خرید.`, "money", now);
      } else {
        s.auction = {
          tileId: tile.id,
          currentBid: 0,
          highBidderId: null,
          passedIds: [],
          startedBy: current.id,
          endsAt: now + AUCTION_MS,
        };
        s.pendingBuyTileId = null;
        addLog(s, `${tile.nameEn} went to auction!`, `${tile.nameFa} به مزایده رفت!`, "info", now);
      }
      return s;
    }
    if (!s.hasRolled) {
      if (current.inJail && current.jailFreeCards > 0) {
        current.jailFreeCards -= 1;
        returnJailCard(s);
        current.inJail = false;
        current.jailTurns = 0;
      } else if (current.inJail && current.cash >= 250) {
        current.cash -= JAIL_FINE;
        current.inJail = false;
        current.jailTurns = 0;
      }
      executeRoll(s, current, now, rng);
      return s;
    }
    // Simple bot house build if wealthy
    for (const g of Object.keys(GROUP_TILES) as ColorGroup[]) {
      if (hasFullGroup(s, current.id, g) && !groupHasAnyMortgage(s, g)) {
        const minH = Math.min(...GROUP_TILES[g].map((id) => s.properties[id]?.houses ?? 0));
        const target = GROUP_TILES[g].find((id) => (s.properties[id]?.houses ?? 0) === minH);
        const tile = target !== undefined ? BOARD_TILES[target] : undefined;
        const available = minH === 4 ? s.bankHotels : s.bankHouses;
        if (tile?.houseCost && minH < 5 && available > 0 && current.cash >= tile.houseCost + 300) {
          return applyMonopolyCommand(s, { action: "build", tileId: tile.id }, current, opts);
        }
      }
    }
    advanceTurn(s, now);
    return s;
  }

  // Auction commands (open to any active player)
  if (command.action === "bid") {
    if (!s.auction) throw new MonopolyError("No active auction.");
    if (s.auction.passedIds.includes(player.id)) throw new MonopolyError("You already passed.");
    const amount = Math.floor(command.amount);
    if (!Number.isFinite(amount) || amount <= s.auction.currentBid) {
      throw new MonopolyError(`Bid must exceed $${s.auction.currentBid}.`);
    }
    if (amount > player.cash) throw new MonopolyError("Not enough cash.");
    s.auction.currentBid = amount;
    s.auction.highBidderId = player.id;
    addLog(s, `${player.name} bid $${amount}.`, `${player.name} پیشنهاد $${amount} داد.`, "info", now);
    const remaining = getActivePlayers(s).filter(
      (p) => !s.auction!.passedIds.includes(p.id) && p.id !== s.auction!.highBidderId
    );
    if (remaining.length === 0) finalizeAuction(s, now);
    return s;
  }

  if (command.action === "auction_pass") {
    if (!s.auction) throw new MonopolyError("No active auction.");
    if (s.auction.highBidderId === player.id || s.auction.passedIds.includes(player.id)) {
      throw new MonopolyError("You cannot pass now.");
    }
    s.auction.passedIds.push(player.id);
    const remaining = getActivePlayers(s).filter(
      (p) => !s.auction!.passedIds.includes(p.id) && p.id !== s.auction!.highBidderId
    );
    if (remaining.length === 0) finalizeAuction(s, now);
    return s;
  }

  // Trade acceptance/rejection (open to target or sender)
  if (command.action === "accept_trade") {
    const tr = pendingTrade(s, command.tradeId, now);
    if (tr.toId !== actor.id) throw new MonopolyError("Not your trade to accept.");
    const from = s.players.find((p) => p.id === tr.fromId && !p.bankrupt);
    const to = s.players.find((p) => p.id === tr.toId && !p.bankrupt);
    if (!from || !to) throw new MonopolyError("Player unavailable.");
    if (from.cash < tr.offerCash || to.cash < tr.requestCash) throw new MonopolyError("Insufficient cash for trade.");
    if (from.jailFreeCards < tr.offerJailCards || to.jailFreeCards < tr.requestJailCards) throw new MonopolyError("Insufficient Jail Free cards.");
    for (const tid of tr.offerProps) {
      const tile = BOARD_TILES[tid];
      if (s.properties[tid]?.ownerId !== from.id || (tile.group && groupHasAnyBuildings(s, tile.group))) {
        throw new MonopolyError("Invalid offered property.");
      }
    }
    for (const tid of tr.requestProps) {
      const tile = BOARD_TILES[tid];
      if (s.properties[tid]?.ownerId !== to.id || (tile.group && groupHasAnyBuildings(s, tile.group))) {
        throw new MonopolyError("Invalid requested property.");
      }
    }
    from.cash = from.cash - tr.offerCash + tr.requestCash;
    to.cash = to.cash - tr.requestCash + tr.offerCash;
    from.jailFreeCards = from.jailFreeCards - tr.offerJailCards + tr.requestJailCards;
    to.jailFreeCards = to.jailFreeCards - tr.requestJailCards + tr.offerJailCards;
    for (const tid of tr.offerProps) s.properties[tid].ownerId = to.id;
    for (const tid of tr.requestProps) s.properties[tid].ownerId = from.id;
    finishTrade(s, now);
    settleDebt(s, from, now, rng);
    settleDebt(s, to, now, rng);
    addLog(s, `${to.name} accepted ${from.name}'s trade!`, `${to.name} معامله ${from.name} را قبول کرد!`, "money", now);
    return s;
  }

  if (command.action === "decline_trade") {
    const tr = pendingTrade(s, command.tradeId, now);
    if (tr.toId !== actor.id && tr.fromId !== actor.id) throw new MonopolyError("Not part of this trade.");
    finishTrade(s, now);
    addLog(s, `${actor.name} closed the trade offer.`, `${actor.name} پیشنهاد معامله را بست.`, "info", now);
    return s;
  }

  // Asset management (allowed on your turn, or anytime you are in debt)
  const canManageAssets = current.id === player.id || s.debt?.playerId === player.id;
  if (s.trade && ["build", "sell_building", "mortgage", "unmortgage"].includes(command.action)) {
    throw new MonopolyError("Cancel the open trade before changing your assets.");
  }

  if (command.action === "propose_trade" || command.action === "counter_trade") {
    const counter = command.action === "counter_trade";
    if (counter) {
      const previous = pendingTrade(s, command.tradeId, now);
      if (previous.toId !== player.id || previous.fromId !== command.toId) {
        throw new MonopolyError("Only the recipient can counter back to the sender.");
      }
    } else {
      if (!isTradeWindow(s, player.id, now)) throw new MonopolyError("Trade only before ending your turn.");
      if (s.trade) throw new MonopolyError("Another offer is open.");
    }
    const to = s.players.find((p) => p.id === command.toId && !p.bankrupt && p.id !== player.id);
    if (!to) throw new MonopolyError("Invalid trade partner.");
    if (to.isBot) {
      const buying = command.requestProps.length === 1 && !command.requestCash && (command.offerCash > 0 || command.offerProps.length > 0);
      const selling = command.offerProps.length === 1 && !command.offerCash && (command.requestCash > 0 || command.requestProps.length > 0);
      if ((!buying && !selling) || command.requestJailCards || command.offerJailCards) {
        throw new MonopolyError("Bots only buy or sell one property for cash or properties.");
      }
    }
    if (!command.offerProps.length && !command.requestProps.length && !command.offerCash &&
        !command.requestCash && !command.offerJailCards && !command.requestJailCards) {
      throw new MonopolyError("Choose something to trade.");
    }
    if (command.offerJailCards > player.jailFreeCards || command.requestJailCards > to.jailFreeCards) {
      throw new MonopolyError("Insufficient Jail Free cards.");
    }
    const offerCash = Math.max(0, Math.floor(command.offerCash));
    const requestCash = Math.max(0, Math.floor(command.requestCash));
    if (offerCash > player.cash) throw new MonopolyError("Not enough cash.");
    if (requestCash > to.cash) throw new MonopolyError("Partner doesn't have that cash.");
    for (const tid of command.offerProps) {
      const tile = BOARD_TILES[tid];
      if (!tile || s.properties[tid]?.ownerId !== player.id) throw new MonopolyError("You don't own that property.");
      if (tile.group && groupHasAnyBuildings(s, tile.group)) throw new MonopolyError("Sell buildings before trading.");
    }
    for (const tid of command.requestProps) {
      const tile = BOARD_TILES[tid];
      if (!tile || s.properties[tid]?.ownerId !== to.id) throw new MonopolyError("Partner doesn't own that property.");
      if (tile.group && groupHasAnyBuildings(s, tile.group)) throw new MonopolyError("Cannot trade improved group.");
    }
    // Credit the elapsed pause before starting the new response window.
    if (counter) finishTrade(s, now);
    s.trade = {
      id: `tr-${now}-${Math.random().toString(36).slice(2, 6)}`,
      counter,
      createdAt: now,
      endsAt: now + TRADE_MS,
      fromId: player.id,
      toId: to.id,
      offerCash,
      offerProps: [...new Set(command.offerProps)],
      offerJailCards: Math.max(0, Math.min(player.jailFreeCards, Math.floor(command.offerJailCards))),
      requestCash,
      requestProps: [...new Set(command.requestProps)],
      requestJailCards: Math.max(0, Math.min(to.jailFreeCards, Math.floor(command.requestJailCards))),
    };
    if (counter) {
      addLog(s, `${player.name} sent a counteroffer to ${to.name}.`, `${player.name} به ${to.name} پیشنهاد متقابل داد.`, "info", now);
    } else {
      addLog(s, `${player.name} sent a trade offer to ${to.name}.`, `${player.name} به ${to.name} پیشنهاد معامله داد.`, "info", now);
    }
    if (to.isBot) {
      const value = (id: number) => {
        const tile = BOARD_TILES[id];
        return (tile.price ?? 0) - (s.properties[id].mortgaged ? Math.ceil((tile.mortgage ?? 0) * 11 / 10) : 0);
      };
      const offered = s.trade.offerProps.reduce((sum, id) => sum + value(id), offerCash);
      const requested = s.trade.requestProps.reduce((sum, id) => sum + value(id), requestCash);
      const minimum = Math.ceil(requested * 1.25);
      if (offered < minimum) {
        finishTrade(s, now);
        if (requestCash || command.requestProps.length > 1) {
          const maximum = Math.floor(offered * .8);
          addLog(s, `${to.name} declined. Maximum total payment: $${maximum}.`, `${to.name} رد کرد. حداکثر ارزش پول و کارت‌ها $${maximum} است.`, "info", now);
        } else {
          addLog(s, `${to.name} declined. Minimum offer: $${minimum}.`, `${to.name} رد کرد. حداقل پیشنهاد $${minimum} است.`, "info", now);
        }
        return s;
      }
      return applyMonopolyCommand(s, { action: "accept_trade", tradeId: s.trade.id }, to, { now, rng });
    }
    return s;
  }

  if (command.action === "build") {
    if (!canManageAssets) throw new MonopolyError("Not your turn.");
    const tile = BOARD_TILES[command.tileId];
    const prop = tile ? s.properties[tile.id] : undefined;
    if (!tile || tile.kind !== "street" || !tile.group || !tile.houseCost || prop?.ownerId !== player.id) {
      throw new MonopolyError("Cannot build here.");
    }
    if (!hasFullGroup(s, player.id, tile.group)) throw new MonopolyError("Own the full color set first.");
    if (groupHasAnyMortgage(s, tile.group)) throw new MonopolyError("Unmortgage all properties in this set first.");
    const minH = Math.min(...GROUP_TILES[tile.group].map((id) => s.properties[id]?.houses ?? 0));
    if (prop.houses >= 5) throw new MonopolyError("Already has a hotel.");
    if (prop.houses > minH) throw new MonopolyError("Must build evenly across this color set.");
    if (prop.houses === 4) {
      if (s.bankHotels <= 0) throw new MonopolyError("Bank has no hotels left.");
      if (player.cash < tile.houseCost) throw new MonopolyError("Not enough cash.");
      player.cash -= tile.houseCost;
      prop.houses = 5;
      s.bankHotels -= 1;
      s.bankHouses += 4;
      addLog(s, `${player.name} upgraded ${tile.nameEn} to a Hotel!`, `${player.name} در ${tile.nameFa} هتل ساخت!`, "money", now);
    } else {
      if (s.bankHouses <= 0) throw new MonopolyError("Bank has no houses left.");
      if (player.cash < tile.houseCost) throw new MonopolyError("Not enough cash.");
      player.cash -= tile.houseCost;
      prop.houses += 1;
      s.bankHouses -= 1;
      addLog(s, `${player.name} built house #${prop.houses} on ${tile.nameEn}.`, `${player.name} خانه #${prop.houses} در ${tile.nameFa} ساخت.`, "money", now);
    }
    return s;
  }

  if (command.action === "sell_building") {
    if (!canManageAssets) throw new MonopolyError("Not your turn.");
    const tile = BOARD_TILES[command.tileId];
    const prop = tile ? s.properties[tile.id] : undefined;
    if (!tile || !tile.group || !tile.houseCost || prop?.ownerId !== player.id || prop.houses <= 0) {
      throw new MonopolyError("No building to sell.");
    }
    const maxH = Math.max(...GROUP_TILES[tile.group].map((id) => s.properties[id]?.houses ?? 0));
    if (prop.houses < maxH) throw new MonopolyError("Must sell evenly across this color set.");
    const refund = Math.floor(tile.houseCost / 2);
    if (prop.houses === 5) {
      if (s.bankHouses < 4) throw new MonopolyError("The bank needs four houses first.");
      prop.houses = 4;
      s.bankHotels += 1;
      s.bankHouses = Math.max(0, s.bankHouses - 4);
    } else {
      prop.houses -= 1;
      s.bankHouses += 1;
    }
    player.cash += refund;
    addLog(s, `${player.name} sold a building on ${tile.nameEn} (+$${refund}).`, `${player.name} ساختمانی در ${tile.nameFa} فروخت (+$${refund}).`, "money", now);
    settleDebt(s, player, now, rng);
    return s;
  }

  if (command.action === "mortgage") {
    if (!canManageAssets) throw new MonopolyError("Not your turn.");
    const tile = BOARD_TILES[command.tileId];
    const prop = tile ? s.properties[tile.id] : undefined;
    if (!tile || !tile.mortgage || prop?.ownerId !== player.id || prop.mortgaged) {
      throw new MonopolyError("Cannot mortgage this property.");
    }
    if (tile.group && groupHasAnyBuildings(s, tile.group)) {
      throw new MonopolyError("Sell all buildings in this color set first.");
    }
    prop.mortgaged = true;
    player.cash += tile.mortgage;
    addLog(s, `${player.name} mortgaged ${tile.nameEn} (+$${tile.mortgage}).`, `${player.name} ملک ${tile.nameFa} را رهن گذاشت (+$${tile.mortgage}).`, "money", now);
    settleDebt(s, player, now, rng);
    return s;
  }

  if (command.action === "unmortgage") {
    if (!canManageAssets) throw new MonopolyError("Not your turn.");
    const tile = BOARD_TILES[command.tileId];
    const prop = tile ? s.properties[tile.id] : undefined;
    if (!tile || !tile.mortgage || prop?.ownerId !== player.id || !prop.mortgaged) {
      throw new MonopolyError("Property is not mortgaged.");
    }
    const cost = Math.ceil(tile.mortgage * 11 / 10);
    if (player.cash < cost) throw new MonopolyError(`Need $${cost} to unmortgage.`);
    player.cash -= cost;
    prop.mortgaged = false;
    addLog(s, `${player.name} unmortgaged ${tile.nameEn} (-$${cost}).`, `${player.name} ملک ${tile.nameFa} را آزاد کرد (-$${cost}).`, "money", now);
    return s;
  }

  if (command.action === "bankrupt") {
    if (s.debt?.playerId !== player.id && current.id !== player.id) {
      throw new MonopolyError("Cannot declare bankruptcy right now.");
    }
    liquidatePlayer(s, player, s.debt?.playerId === player.id ? s.debt.creditorId : null, now);
    return s;
  }

  // Turn-only actions below
  if (current.id !== player.id) throw new MonopolyError("It is not your turn.");
  if (s.debt) throw new MonopolyError("Pay your debt or declare bankruptcy first.");

  if (s.hasRolled && (command.action === "use_jail_card" || command.action === "pay_jail")) {
    throw new MonopolyError("Wait for your next turn.");
  }
  if (command.action === "pay_jail") {
    if (!player.inJail) throw new MonopolyError("You are not in Jail.");
    if (player.cash < JAIL_FINE) throw new MonopolyError("Not enough cash.");
    player.cash -= JAIL_FINE;
    player.inJail = false;
    player.jailTurns = 0;
    addLog(s, `${player.name} paid $${JAIL_FINE} bail.`, `${player.name} وثیقه $${JAIL_FINE} پرداخت کرد.`, "money", now);
    return s;
  }

  if (command.action === "use_jail_card") {
    if (!player.inJail || player.jailFreeCards <= 0) throw new MonopolyError("No Get Out of Jail Free card.");
    player.jailFreeCards -= 1;
    returnJailCard(s);
    player.inJail = false;
    player.jailTurns = 0;
    addLog(s, `${player.name} used a Get Out of Jail Free card!`, `${player.name} از کارت آزادی زندان استفاده کرد!`, "card", now);
    return s;
  }

  if (command.action === "roll") {
    if (s.pendingBuyTileId !== null) throw new MonopolyError("Buy or auction the current property first.");
    if (s.hasRolled) throw new MonopolyError("You already rolled.");
    executeRoll(s, player, now, rng);
    return s;
  }

  if (command.action === "buy") {
    if (s.pendingBuyTileId === null) throw new MonopolyError("No property to buy.");
    const tile = BOARD_TILES[s.pendingBuyTileId];
    if (!tile.price || player.cash < tile.price) throw new MonopolyError("Not enough cash.");
    player.cash -= tile.price;
    s.properties[tile.id] = { ownerId: player.id, houses: 0, mortgaged: false };
    s.pendingBuyTileId = null;
    addLog(s, `${player.name} bought ${tile.nameEn} for $${tile.price}!`, `${player.name} ملک ${tile.nameFa} را به قیمت $${tile.price} خرید!`, "money", now);
    return s;
  }

  if (command.action === "decline") {
    if (s.pendingBuyTileId === null) throw new MonopolyError("No property to auction.");
    const tile = BOARD_TILES[s.pendingBuyTileId];
    s.pendingBuyTileId = null;
    s.auction = {
      tileId: tile.id,
      currentBid: 0,
      highBidderId: null,
      passedIds: [],
      startedBy: player.id,
      endsAt: now + AUCTION_MS,
    };
    addLog(s, `${tile.nameEn} is up for auction!`, `${tile.nameFa} به مزایده گذاشته شد!`, "info", now);
    return s;
  }

  if (command.action === "end_turn") {
    if (s.pendingBuyTileId !== null) throw new MonopolyError("Buy or auction the property first.");
    if (!s.hasRolled) throw new MonopolyError("Roll the dice first.");
    advanceTurn(s, now);
    return s;
  }

  throw new MonopolyError("Unknown command.");
}
