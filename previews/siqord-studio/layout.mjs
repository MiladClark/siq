import fs from "node:fs";
import path from "node:path";

// Use the original desktop glyphs without the rounded app-icon background.
const icon = fs.readFileSync(
  path.resolve(import.meta.dirname, "../../apps/desktop-native/src-tauri/icons/app-icon.svg"),
  "utf8",
);
const glyphs = Array.from(icon.matchAll(/<path\b[^>]*\sd="([^"]+)"/g), (m) => m[1]);
if (glyphs.length !== 4) throw Error("Desktop SIQ icon paths changed");
const logo =
  '<svg role="img" aria-label="siqord" viewBox="11 33 108 61" fill="currentColor">' +
  glyphs.map((d) => '<path fillRule="evenodd" d="' + d + '"/>').join("") +
  "</svg>";
// Studio-only JSX layout. Keep the upstream events, conditions, dialogs and state machines.
function swap(code, anchor, replacement) {
  if (!code.includes(anchor)) throw Error("Studio layout anchor changed: " + anchor);
  return code.replace(anchor, replacement);
}
const studioLayout = {
  name: "studio-layout",
  setup(build) {
    // Browser microphone tests use the shared web processor and its actual telemetry.
    build.onResolve({ filter: /^@\/lib\/voice-controls$/ }, (args) => {
      if (args.importer.endsWith("LiveMicWaveform.tsx"))
        return { path: path.resolve(import.meta.dirname, "../../apps/web/src/lib/voice-controls.ts") };
    });
    build.onLoad(
      {
        filter:
          /(WorkspaceShell|VoiceStage|SoundboardPanel|SoundboardAddModal|ServerRail|NotificationCenter|FriendsHubView|TextChannelView)\.tsx$/,
      },
      ({ path }) => {
        let s = fs.readFileSync(path, "utf8").replace(/\r\n/g, "\n");
        // Keep the original unread conditions, including read/clear events.
        if (path.endsWith("ServerRail.tsx")) {
          s = swap(s, "`${homeBadgeCount} unread`", '"New activity"');
          s = swap(
            s,
            '<span key={homeBadgeCount} className="siq-rail-badge tabular-nums">\n            {homeBadgeCount > 9 ? "9+" : homeBadgeCount}\n          </span>',
            '<span className="studioUnread studioRailDot" role="img" aria-label="New activity" />',
          );
          s = swap(
            s,
            'className="siq-workspace-tab-dot"',
            'className="studioUnread studioRailDot" role="img"',
          );
        }
        if (path.endsWith("NotificationCenter.tsx")) {
          s = swap(
            s,
            "aria-label={`${unreadCount} unread notifications`}",
            'aria-label="Unread notifications"',
          );
          s = swap(
            s,
            'className="rounded-full bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-rose-300 ring-1 ring-inset ring-rose-500/30"',
            'className="studioUnread" role="img" aria-label="Unread notifications"',
          );
          s = swap(s, "\n                    {unreadCount}\n", "\n");
        }
        if (path.endsWith("FriendsHubView.tsx"))
          s = swap(s, "Pending — {visiblePending.length}", "Pending");
        if (path.endsWith("TextChannelView.tsx")) {
          s = swap(
            s,
            '{unseenBelowCount} new {unseenBelowCount === 1 ? "message" : "messages"}',
            '<span className="studioUnread" aria-hidden="true" /><span className="sr-only">Jump to new messages</span>',
          );
        }
        if (path.endsWith("WorkspaceShell.tsx")) {
          s = s.replace(
            /<span className="(ml-auto|relative z-10) rounded-full bg-rose-500 [^"]+">\s*\{incomingRequestsCount\}\s*<\/span>/g,
            '<span className="$1 studioUnread" role="img" aria-label="New friend requests" />',
          );
          if (s.includes("{incomingRequestsCount}")) throw Error("Studio friend badge changed");
          s = s.replaceAll(
            'size-1.5 shrink-0 rounded-full bg-zinc-100" />',
            'studioUnread" role="img" aria-label="Unread messages" />',
          );
          s = s.replaceAll("{renderHeaderSmartSearch()}", "").replaceAll("{renderNotificationBell()}", "");
          s = swap(
            s,
            "{/* Mobile Backdrop */}",
            `{!isStageMaximized && <header className="studioTop">
    <div className="studioLogo">${logo}</div>
    {renderHeaderSmartSearch()}
    <div className="studioTools">
     <button className="siq-icon-btn" title="Find people" aria-label="Find people" onClick={()=>openSmartSearch('people')}><UserPlus size={18}/></button>
     {renderNotificationBell()}
    </div>
   </header>}
   {/* Mobile Backdrop */}`,
          );
          s = swap(
            s,
            '<Search aria-hidden="true" className="size-4" />\n        </button>\n        {searchPanel}',
            `<Search aria-hidden="true" className="size-4" /><span>Search conversations</span><kbd>Ctrl K</kbd>
        </button>
        {searchPanel}`,
          );
        }
        if (path.endsWith("VoiceStage.tsx")) {
          s = 'import QuickAudio from "studio-audio";\n' + s;
          s = swap(
            s,
            '<FloatingDock className="siq-voice-stage-dock">',
            '<FloatingDock className="siq-voice-stage-dock"><div className="studioSplit">',
          );
          s = swap(
            s,
            "<DockItem\n            label={isDeafened ?",
            "<QuickAudio settings={onOpenVoiceSettings}/></div><DockItem\n            label={isDeafened ?",
          );
          s = swap(
            s,
            "ref={stageRootRef}",
            'ref={stageRootRef} data-studio-stage={isCinemaLayout?"cinema":"call"}',
          );
          s = swap(
            s,
            "className={`relative isolate flex min-h-[180px]",
            'data-studio-tile={p.identity} style={{"--speaker":fresh.avatarColor}} className={`relative isolate flex min-h-[180px]',
          );
          s = swap(
            s,
            "className={`flex h-10 shrink-0 items-center gap-2 rounded-full py-1 pl-1 pr-3",
            'data-studio-strip={p.identity} style={{"--speaker":fresh.avatarColor}} className={`flex h-10 shrink-0 items-center gap-2 rounded-full py-1 pl-1 pr-3',
          );
        }
        if (path.endsWith("SoundboardPanel.tsx")) {
          s = swap(s, 'key="soundboard-panel"', 'key="soundboard-panel" data-studio-board=""');
          s = swap(
            s,
            'key={sound.id}\n        type="button"\n        onClick={() => triggerPad',
            'key={sound.id} data-studio-pad=""\n        type="button"\n        onClick={() => triggerPad',
          );
        }
        if (path.endsWith("SoundboardAddModal.tsx"))
          s = swap(s, 'key="soundboard-add-dialog"', 'key="soundboard-add-dialog" data-studio-trim=""');
        return { contents: s, loader: "tsx" };
      },
    );
  },
};

export default studioLayout;
