import { createContext, useContext, useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { VoiceProvider as Provider, useVoice as useClient } from "@siq/shared/components/voice/VoiceProvider";
import type { ChannelItem } from "@siq/shared/lib/types";
import { user, users } from "./fixtures";

const Context = createContext<ReturnType<typeof useClient> | null>(null);

export function useVoice() {
  const value = useContext(Context);
  if (!value) throw Error("Missing guest voice session");
  return value;
}

// Keep the production controls and preferences, but never connect to a call or capture devices.
function Session({ children }: { children: ReactNode }) {
  const client = useClient();
  const [channel, setChannel] = useState<ChannelItem | null>(null);
  const [muted, mute] = useState(false);
  const [deafened, deafen] = useState(false);
  const participants = useMemo(() => !channel ? [] :
    users.slice(0, channel.slug === "Lounge" ? 4 : 1).map((u, i) => ({
      identity: u.id, name: u.displayName, username: u.username, avatarColor: u.avatarColor, avatarUrl: u.avatarUrl,
      isLocal: u === user, isSpeaking: i === 1, isMuted: i === 0 ? muted || deafened : i === 2,
      isDeafened: i === 0 && deafened, isCameraOn: false, isScreenSharing: false, watchingStreamIdentity: null,
      cameraTrack: null, screenTrack: null, screenAudioTrack: null, micAudioTrack: null,
    })), [channel, muted, deafened]);
  return <Context.Provider value={{
    ...client, participants, activeChannel: channel, isMuted: muted || deafened, isDeafened: deafened,
    connectionHealth: channel ? "connected" : "disconnected",
    connectionState: channel ? "connected" as typeof client.connectionState : client.connectionState,
    joinVoiceChannel: async next => setChannel(next), leaveVoiceChannel: async () => setChannel(null),
    toggleMute: async () => { if (deafened) { deafen(false); mute(false); } else mute(m => !m); },
    toggleDeafen: async () => deafen(d => !d), toggleCamera: async () => {},
    supportsScreenShare: true, startScreenShare: async () => false,
  }}>{children}</Context.Provider>;
}

export function VoiceProvider({ children, ...props }: ComponentProps<typeof Provider>) {
  return <Provider {...props}><Session>{children}</Session></Provider>;
}
