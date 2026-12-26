import { view } from "./storage";
import { limitInteractions } from "./interactions";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { WorkspaceShell } from "@siq/shared/components/workspace/WorkspaceShell";
import { SettingsModal } from "@siq/shared/components/workspace/SettingsModal";
import { ServerSettingsModal } from "@siq/shared/components/workspace/ServerSettingsModal";
import { ScreenShareModal } from "@siq/shared/components/voice/ScreenShareModal";
import { SystemNotifyProvider } from "@siq/shared/components/ui/NotificationCenter";
import { ConfirmProvider } from "@siq/shared/components/ui/ConfirmDialog";
import { ContextMenuProvider } from "@siq/shared/components/ui/ContextMenu";
import { MusicPanel } from "@siq/shared/components/music/ChannelMusic";
import { useChannelMusic } from "../../../packages/shared/src/components/music/useChannelMusic";
import { ALL_PERMISSIONS_TRUE } from "@siq/shared/lib/permissions";
import { patchAppPreferences, loadAppPreferences, applyAppearancePreferences, DEFAULT_APP_PREFERENCES } from "@siq/shared/lib/preferences";
import { VoiceProvider } from "./voice";
import { user, users, server, rooms, started } from "./fixtures";

function Music({ close }: { close: () => void }) {
  const music = useChannelMusic(server.channels[3], false);
  return <MusicPanel open music={music} join={() => {}} close={close} userId={user.id} />;
}

function Preview() {
  const [prefs, setPrefs] = useState(loadAppPreferences);
  useEffect(() => {
    if (view !== "voice" && view !== "appearance") return;
    const anchor = view === "voice" ? "Noise Cancellation Engine" : "Color Themes";
    const heading = Array.from(document.querySelectorAll("h3, p")).find(el => el.textContent?.trim() === anchor);
    // Scroll only the modal. scrollIntoView would also move the host landing page.
    for (let panel = heading?.parentElement; heading && panel; panel = panel.parentElement) {
      if (panel.scrollHeight > panel.clientHeight && /auto|scroll/.test(getComputedStyle(panel).overflowY)) {
        panel.scrollTop += heading.getBoundingClientRect().top - panel.getBoundingClientRect().top - (view === "voice" ? 14 : 48);
        break;
      }
    }
  }, []);
  const onClose = () => {};
  if (view === "chat" || view === "lounge") {
    return <WorkspaceShell initialUser={user} initialServers={[server]} initialFriends={[]}
      initialDmConversations={[]} initialMembers={users} initialVoiceOccupancy={rooms}
      initialVoiceRoomCreatedAt={started} initialCapabilities={{ livekitReady: true, blobReady: false }} />;
  }
  return <SystemNotifyProvider value={() => {}}><ConfirmProvider><ContextMenuProvider>
    <VoiceProvider onOccupancyChanged={() => {}}>
      {view === "share" ? <ScreenShareModal open onClose={onClose} /> :
        view === "music" ? <Music close={onClose} /> :
        view === "roles" ? <ServerSettingsModal open initialTab="roles" onClose={onClose} blobReady={false}
          server={server} currentUser={user} members={users} permissions={ALL_PERMISSIONS_TRUE}
          onRefreshServers={async () => {}} onServerDeleted={onClose} /> :
        <SettingsModal open initialTab={view === "profile" || view === "appearance" ? view : "voice"}
          onClose={onClose} blobReady={false} user={user} appPrefs={prefs}
          onUpdatePrefs={patch => setPrefs(patchAppPreferences(patch))}
          onResetPrefs={() => setPrefs(patchAppPreferences(DEFAULT_APP_PREFERENCES))}
          onUserUpdated={next => Object.assign(user, next)} onSignOut={onClose} />}
    </VoiceProvider>
  </ContextMenuProvider></ConfirmProvider></SystemNotifyProvider>;
}

document.body.dataset.view = view;
applyAppearancePreferences(loadAppPreferences());
limitInteractions();
createRoot(document.getElementById("root")!).render(<Preview />);
