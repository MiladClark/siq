import { createContext } from "react";
import type { VoiceNetworkStats } from "@siq/shared/lib/types";

export const EMPTY_NETWORK_STATS: VoiceNetworkStats = {
  lastPingMs: null,
  avgPingMs: null,
  packetLossPct: null,
  history: [],
  serverHost: "",
  transport: null,
  joinTiming: null,
};

// History changes every two seconds, even on a quiet channel. Keep that update
// local to the connection controls instead of invalidating the whole workspace.
export const VoiceStatsContext = createContext(EMPTY_NETWORK_STATS);
export const ScreenSendContext = createContext<VoiceNetworkStats["screenSend"]>(undefined);
