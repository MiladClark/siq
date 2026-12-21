import { createRoot } from "react-dom/client";
import { WorkspaceShell } from "@siq/shared/components/workspace/WorkspaceShell";
import { AuthView } from "@siq/shared/components/auth/AuthView";
import { SuperAdminConsole } from "@siq/shared/components/admin/SuperAdminConsole";
import { loadAppPreferences, applyAppearancePreferences } from "@siq/shared/lib/preferences";
import { Transport } from "./bridge";
const root = createRoot(document.getElementById("root"));
async function workspace() {
  return (await fetch("/api/workspace")).json();
}
async function demo() {
  const r = await fetch("/studio/session", { method: "POST" });
  if (!r.ok) throw Error("Studio session unavailable");
  localStorage.setItem("studio-ready", "1");
}
async function boot() {
  applyAppearancePreferences(loadAppPreferences());
  let data = await workspace();
  if (!data.user && !localStorage.getItem("studio-ready")) {
    await demo();
    data = await workspace();
  }
  if (!data.user) {
    root.render(
      <>
        <AuthView {...data} embedded />
        <button
          className="studio-open"
          onClick={async () => {
            await demo();
            location.assign("/");
          }}
        >
          Open local workspace
        </button>
      </>,
    );
    return;
  }
  if (location.pathname === "/siqadmin") {
    const r = await fetch("/api/siqadmin/overview");
    if (r.ok) {
      root.render(<SuperAdminConsole initialData={await r.json()} />);
      return;
    }
  }
  root.render(
    <>
      <Transport />
      <WorkspaceShell
        initialUser={data.user}
        initialServers={data.servers}
        initialFriends={data.friends}
        initialMembers={data.members}
        initialDmConversations={data.dmConversations}
        initialVoiceOccupancy={data.voiceOccupancy}
        initialVoiceRoomCreatedAt={data.voiceRoomCreatedAt}
        initialCapabilities={data.capabilities}
        onSignedOut={async () => location.reload()}
      />
    </>,
  );
}
boot().catch((err) => {
  console.error(err);
  root.render(
    <div role="alert" style={{ padding: 32, color: "white" }}>
      Unable to open the studio. {err.message}
    </div>,
  );
});
