"use client";

import { reuseSnapshot } from "../../lib/snapshot";
import { useMemberModeration } from "./ServerModeration";
import { CosmeticImage } from "../ui/CosmeticImage";

import { useDesktopRelease } from "../../lib/use-desktop-release";

import { MobileInstall, useAppPlatform } from "@siq/shared/components/ui/MobileInstall";
import { pwaVoiceSession } from "@siq/shared/lib/pwa-voice";

import {
  apiFetch,
  ensureSystemNotificationPermission,
  markPresenceOffline,
  onSystemNotificationClick,
  showSystemNotification,
  type SystemNotice,
} from "@/lib/client-api";
import {
  ArrowLeft,
  BellRing,
  ChevronDown,
  Copy,
  Crown,
  Download,
  FolderPlus,
  Gamepad2,
  Hash,
  HeadphoneOff,
  Headphones,
  KeyRound,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  MousePointerClick,
  Music,
  PanelRight,
  Pencil,
  Puzzle,
  Sparkles,
  Phone,
  PhoneOff,
  Play,
  Plus,
  ScreenShare,
  Search,
  Settings,
  Shield,
  SquarePen,
  Trash2,
  User,
  AudioLines,
  UserPlus,
  Users,
  Ban,
  UserX,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { ConnectionState } from "livekit-client";
import { AnimatePresence, motion, MotionConfig, MotionGlobalConfig } from "motion/react";
import { useRouter } from "next/navigation";
import { lazy, Suspense, type ComponentType, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChannelHeaderTools } from "@siq/shared/components/chat/ChannelHeaderTools";
import { TextChannelView } from "@siq/shared/components/chat/TextChannelView";
import {
  type ActiveChatSearchContext,
  type CommandQuickAction,
  type SearchCategory,
} from "@siq/shared/components/dm/FindConversationPanel";
import type { FriendsTab } from "@siq/shared/components/dm/FriendsHubView";
import { IncomingCallPopup } from "@siq/shared/components/dm/IncomingCallPopup";
import { AnimatedIconButton } from "@siq/shared/components/ui/AnimatedIcon";
import { HeaderPanel, type HeaderPanelKind } from "@siq/shared/components/ui/HeaderPanel";
import {
  PhoneIcon,
  UserPlusIcon,
  UsersIcon,
} from "@siq/shared/components/ui/animated-icons";
import { Avatar, resolveDisplayStatus } from "@siq/shared/components/ui/Avatar";
import { MemberList } from "./MemberList";
import { ProfileDock } from "./ProfileDock";
import { NameplateLayer, StyledDisplayName } from "@siq/shared/components/ui/ProfileCosmetics";
import { BarVisualizer } from "@siq/shared/components/ui/BarVisualizer";
import {
  type ContextMenuEntry,
  ContextMenuProvider,
  useContextMenu,
} from "@siq/shared/components/ui/ContextMenu";
import { ConfirmProvider, useConfirm } from "@siq/shared/components/ui/ConfirmDialog";
import {
  NotificationBell,
  NotificationToasts,
  type SystemNotifyPayload,
  SystemNotifyProvider,
} from "@siq/shared/components/ui/NotificationCenter";
import type { ProfilePopoverTarget } from "../ui/UserProfilePopover";
import { ConnectionStatusButton, VoicePing } from "@siq/shared/components/voice/ConnectionStatusPopover";
import { useVoice, VoiceProvider } from "@siq/shared/components/voice/VoiceProvider";
import { ChannelNowPlaying, MusicDock, MusicPanel } from "../music/ChannelMusic";
import { useChannelMusic } from "../music/useChannelMusic";
import { fetchPluginCatalog, installPlugin, requestMemoryTrim, useInstalledPlugins, type PluginCatalogEntry } from "@siq/shared/lib/plugins";
import { useChannelActivities } from "@siq/shared/lib/channel-activities";
import { ActivityIcon, ChannelActivityDock } from "@siq/shared/components/plugins/ChannelActivityDock";
import { RemotePluginHost } from "@siq/shared/components/plugins/RemotePluginHost";
import {
  readGameActivityEnabled,
  useGameActivityScanner,
  writeGameActivityEnabled,
} from "@siq/shared/lib/game-activity";
import { GameActivityBadge } from "@siq/shared/components/plugins/GameActivityBadge";
import { RemoteControlHostOverlay } from "@siq/shared/components/plugins/RemoteControlOverlay";
import { useRcAllowRequests } from "@siq/shared/lib/remote-control";
import { StreamHoverPreview } from "../voice/StreamPreviewPopover";
import { ServerRail, type RailPluginAction } from "@siq/shared/components/workspace/ServerRail";
import type { ServerSettingsTab } from "@siq/shared/components/workspace/ServerSettingsModal";
import type { SettingsTab } from "@siq/shared/components/workspace/SettingsModal";
import { markAppReady } from "@siq/shared/components/ui/SplashScreen";
import { voiceControls } from "@/lib/voice-controls";
import { isHotkeyRecordingActive, matchesHotkey } from "@siq/shared/lib/hotkeys";
import {
  canUserAccessChannel,
  computeEffectivePermissions,
  EMPTY_PERMISSIONS,
  getMemberRolesInServer,
} from "@siq/shared/lib/permissions";
import {
  applyAppearancePreferences,
  type AppPreferences,
  DEFAULT_APP_PREFERENCES,
  loadAppPreferences,
  patchAppPreferences,
  PREFS_UPDATED_EVENT,
} from "@siq/shared/lib/preferences";
import {
  playSound,
  preloadSounds,
  startIncomingRingtone,
  startOutgoingRingtone,
  stopIncomingRingtone,
  stopOutgoingRingtone,
} from "@siq/shared/lib/sounds";
import { evictSoundboardClip } from "@siq/shared/lib/soundboard-audio";
import type {
  CategoryItem,
  ChannelItem,
  DmConversationItem,
  FriendItem,
  IncomingCallItem,
  IncomingPokeItem,
  NotificationItem,
  PrivateUser,
  PublicUser,
  ServerDetail,
  SoundboardSoundItem,
  VoiceOccupancyMap,
  VoiceParticipantSummary,
  VoiceRoomCreatedAtMap,
} from "@siq/shared/lib/types";

// These panels are not needed for text chat. Keep each suspense boundary local
// so the workspace and any ongoing call stay mounted on first use.
function deferView<P extends object>(load: () => Promise<ComponentType<P>>) {
  const View = lazy(async () => ({ default: await load() }));
  return function DeferredView(props: P) {
    return <Suspense fallback={null}><View {...props} /></Suspense>;
  };
}

function deferPanel<P extends object>(load: () => Promise<ComponentType<P>>, isOpen: (props: P) => boolean) {
  const View = deferView(load);
  return function DeferredDialog(props: P) {
    // Allow each dialog's own AnimatePresence and close effects to finish before
    // dropping drafts, thumbnails and subscriptions. Cancel on a quick reopen.
    const open = isOpen(props);
    const [mounted, setMounted] = useState(open);
    useEffect(() => {
      if (open) {
        setMounted(true);
      } else if (mounted) {
        const id = window.setTimeout(() => setMounted(false), 450);
        return () => window.clearTimeout(id);
      }
    }, [open, mounted]);
    return open || mounted ? <View {...props} /> : null;
  };
}

function deferDialog<P extends { open: boolean }>(load: () => Promise<ComponentType<P>>) {
  return deferPanel(load, props => props.open);
}

const UserProfilePopover = deferPanel(
  () => import("../ui/UserProfilePopover").then(m => m.UserProfilePopover),
  props => props.target !== null
);
const FindConversationPanel = deferDialog(() => import("@siq/shared/components/dm/FindConversationPanel").then(m => m.FindConversationPanel));
const ServerInvites = deferDialog(() => import("@siq/shared/components/workspace/ServerInvites").then(m => m.ServerInvites));
const FloatingScreenShareMini = deferView(() => import("@siq/shared/components/voice/FloatingScreenShareMini").then(m => m.FloatingScreenShareMini));
const DmConversationView = deferView(() => import("@siq/shared/components/dm/DmConversationView").then(m => m.DmConversationView));
const StatusPickerPopover = deferView(() => import("@siq/shared/components/workspace/StatusPickerPopover").then(m => m.StatusPickerPopover));
const SoundboardPanel = deferDialog(() => import("@siq/shared/components/voice/SoundboardPanel").then(m => m.SoundboardPanel));
const SoundboardHoverBar = deferView(() => import("@siq/shared/components/voice/SoundboardPanel").then(m => m.SoundboardHoverBar));
const SettingsModal = deferDialog(() => import("@siq/shared/components/workspace/SettingsModal").then(m => m.SettingsModal));
const ServerSettingsModal = deferDialog(() => import("@siq/shared/components/workspace/ServerSettingsModal").then(m => m.ServerSettingsModal));
const ServerCreateJoinModal = deferDialog(() => import("@siq/shared/components/workspace/ServerCreateJoinModal").then(m => m.ServerCreateJoinModal));
const ChannelModal = deferDialog(() => import("@siq/shared/components/workspace/ChannelModal").then(m => m.ChannelModal));
const CategoryModal = deferDialog(() => import("@siq/shared/components/workspace/CategoryModal").then(m => m.CategoryModal));
const SoundboardAddModal = deferDialog(() => import("@siq/shared/components/voice/SoundboardAddModal").then(m => m.SoundboardAddModal));
const ScreenShareModal = deferDialog(() => import("@siq/shared/components/voice/ScreenShareModal").then(m => m.ScreenShareModal));
const VoiceStage = deferView(() => import("@siq/shared/components/voice/VoiceStage").then(m => m.VoiceStage));
const PluginsHubView = deferView(() => import("@siq/shared/components/plugins/PluginsHubView").then(m => m.PluginsHubView));
const FriendsHubView = deferView(() => import("@siq/shared/components/dm/FriendsHubView").then(m => m.FriendsHubView));
const ActiveNowRail = deferView(() => import("@siq/shared/components/dm/ActiveNowRail").then(m => m.ActiveNowRail));

interface WorkspaceShellProps {
  onSignedOut?: () => Promise<void>;
  desktopChrome?: { controls: ReactNode; settings: ReactNode };
  desktopDownloadHref?: string;
  initialUser: PrivateUser;
  initialServers: ServerDetail[];
  initialFriends: FriendItem[];
  initialDmConversations: DmConversationItem[];
  initialMembers: PublicUser[];
  initialVoiceOccupancy: VoiceOccupancyMap;
  initialVoiceRoomCreatedAt: VoiceRoomCreatedAtMap;
  initialCapabilities: {
    livekitReady: boolean;
    livekitCloud?: boolean;
    blobReady: boolean;
  };
}

const ONLINE_WINDOW_MS = 120 * 1000;

function formatVoiceTimer(elapsedMs: number): string {
  const totalSec = Math.max(0, Math.floor(elapsedMs / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0
    ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}`
    : `${pad(mins)}:${pad(secs)}`;
}

/** Isolated 1s timer leaf so WorkspaceShell never re-renders every second during voice calls */
function VoiceElapsedTimer({ startedAtMs }: { startedAtMs: number }) {
  const [now, setNow] = useState<number>(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startedAtMs]);
  return <>{formatVoiceTimer(now - startedAtMs)}</>;
}

function isMemberOnline(
  member: PublicUser,
  currentUserId: string,
  nowMs: number
): boolean {
  if (member.presenceStatus === "invisible") return false;
  if (member.id === currentUserId) return true;
  return nowMs - new Date(member.lastSeenAt).getTime() < ONLINE_WINDOW_MS;
}

function pickInitialChannelId(server: ServerDetail | undefined, userId: string): string {
  if (!server) return "";
  const assigned = server.memberRoleIds[userId] ?? [];
  const perms = computeEffectivePermissions({
    userId,
    ownerId: server.ownerId,
    serverRoles: server.roles,
    assignedRoleIds: assigned,
  });
  const accessible = server.channels.filter((ch) =>
    canUserAccessChannel({ channel: ch, permissions: perms, assignedRoleIds: assigned })
  );
  return (
    accessible.find((c) => c.type === "text")?.id ??
    accessible[0]?.id ??
    ""
  );
}

function WorkspaceInner({
  initialUser,
  initialServers,
  initialFriends,
  initialDmConversations,
  initialMembers,
  initialVoiceOccupancy,
  initialVoiceRoomCreatedAt,
  initialCapabilities,
  onSignedOut,
  desktopChrome,
  desktopDownloadHref,
  onPresenceRef,
  onNotifyRef,
}: WorkspaceShellProps & {
  onPresenceRef: React.MutableRefObject<() => void>;
  onNotifyRef: React.MutableRefObject<(payload: SystemNotifyPayload) => void>;
}) {
  const router = useRouter();
  const voice = useVoice();
  const { openMenu } = useContextMenu();
  const confirm = useConfirm();
  const moderateMember = useMemberModeration();

  const [user, setUser] = useState<PrivateUser>(initialUser);
  const [servers, setServers] = useState<ServerDetail[]>(initialServers);
  const [friends, setFriends] = useState<FriendItem[]>(initialFriends);
  const [dmConversations, setDmConversations] =
    useState<DmConversationItem[]>(initialDmConversations);
  const [members, setMembers] = useState<PublicUser[]>(initialMembers);
  const [voiceOccupancy, setVoiceOccupancy] =
    useState<VoiceOccupancyMap>(initialVoiceOccupancy);
  const [voiceRoomCreatedAt, setVoiceRoomCreatedAt] = useState<VoiceRoomCreatedAtMap>(
    initialVoiceRoomCreatedAt
  );
  const [capabilities, setCapabilities] = useState(initialCapabilities);
  const setKrispHint = voice.setKrispHint;
  useEffect(() => {
    setKrispHint(Boolean(capabilities.livekitCloud));
  }, [capabilities.livekitCloud, setKrispHint]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [incomingCalls, setIncomingCalls] = useState<IncomingCallItem[]>([]);
  const [callActionBusy, setCallActionBusy] = useState(false);
  const dismissedCallKeysRef = useRef<Set<string>>(new Set());
  const [appPrefs, setAppPrefs] = useState<AppPreferences>(DEFAULT_APP_PREFERENCES);

  const appPrefsRef = useRef(appPrefs);
  appPrefsRef.current = appPrefs;

  useEffect(() => {
    const loaded = loadAppPreferences();
    setAppPrefs(loaded);
    applyAppearancePreferences(loaded);

    const onPrefsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<AppPreferences>).detail;
      if (detail) {
        setAppPrefs(detail);
      } else {
        setAppPrefs(loadAppPreferences());
      }
    };
    window.addEventListener(PREFS_UPDATED_EVENT, onPrefsUpdated);
    return () => window.removeEventListener(PREFS_UPDATED_EVENT, onPrefsUpdated);
  }, []);

  const updateAppPrefs = useCallback((patch: Partial<AppPreferences>) => {
    const next = patchAppPreferences(patch);
    setAppPrefs(next);
  }, []);
  const [reconnectDismissed, setReconnectDismissed] = useState(false);

  // Navigation state: Home (Friends / DMs), Server, or Plugins Hub
  const [viewMode, setViewMode] = useState<"home" | "server" | "plugins">(
    initialServers.length > 0 ? "server" : "home"
  );
  const prevViewModeRef = useRef<"home" | "server">(
    initialServers.length > 0 ? "server" : "home"
  );
  const [activeServerId, setActiveServerId] = useState<string | null>(
    initialServers[0]?.id ?? null
  );
  const [selectedChannelId, setSelectedChannelId] = useState<string>(() =>
    pickInitialChannelId(initialServers[0], initialUser.id)
  );
  const [homeView, setHomeView] = useState<"friends" | "dm">("friends");
  const [friendsTab, setFriendsTab] = useState<FriendsTab>("online");
  const [activeDmId, setActiveDmId] = useState<string | null>(null);
  const [showDmProfileSidebar, setShowDmProfileSidebar] = useState(true);
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});

  // Refs for presence/notification deduplication
  const navStateRef = useRef({
    viewMode,
    selectedChannelId,
    homeView,
    activeDmId,
  });
  navStateRef.current = { viewMode, selectedChannelId, homeView, activeDmId };

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [toasts, setToasts] = useState<NotificationItem[]>([]);
  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const recentSystemAlertRef = useRef<{ key: string; at: number } | null>(null);
  const presenceStatusRef = useRef(user.presenceStatus);
  presenceStatusRef.current = user.presenceStatus;
  const friendsRef = useRef(friends);
  friendsRef.current = friends;
  /** OS notification click routes -> the message they were raised for */
  const osNoticeItemsRef = useRef<Map<string, NotificationItem>>(new Map());

  /** Raises an OS notification (Windows toast / browser) while siqord is in the background. */
  const notifyOs = useCallback((notice: SystemNotice) => {
    if (!appPrefsRef.current.systemNotifications || presenceStatusRef.current === "dnd") return;
    if (typeof document === "undefined") return;
    if (document.visibilityState === "visible" && document.hasFocus()) return;
    showSystemNotification(notice);
  }, []);
  const readWatermarkRef = useRef<Map<string, number>>(new Map());
  const lastNotifyCheckRef = useRef<string>(new Date().toISOString());
  const serverSnapshotVersion = useRef(0);
  const memberSnapshotVersion = useRef(0);
  const pendingVoiceMoveRef = useRef<
    Map<
      string,
      {
        userId: string;
        targetSlug: string | null;
        leftSlug: string | null;
        until: number;
        seed?: VoiceParticipantSummary;
      }
    >
  >(new Map());

  // Popovers & Modals
  const [profilePopover, setProfilePopover] = useState<ProfilePopoverTarget | null>(null);
  const [statusPickerOpen, setStatusPickerOpen] = useState(false);
  const [serverDropdownOpen, setServerDropdownOpen] = useState(false);
  const serverDropdownRef = useRef<HTMLDivElement | null>(null);

  const [jumpTarget, setJumpTarget] = useState<{ messageId: string; nonce: number } | null>(
    null
  );
  const [unpinnedEvent, setUnpinnedEvent] = useState<{
    messageId: string;
    nonce: number;
  } | null>(null);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteServer, setInviteServer] = useState<{ id: string; name: string } | null>(
    null
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("account");
  const [screenShareModalOpen, setScreenShareModalOpen] = useState(false);
  const [soundboardOpen, setSoundboardOpen] = useState(false);
  const [soundboardHoverOpen, setSoundboardHoverOpen] = useState(false);
  const [soundboardAddOpen, setSoundboardAddOpen] = useState(false);
  const [soundboardEditing, setSoundboardEditing] = useState<SoundboardSoundItem | null>(null);
  const [soundboardSounds, setSoundboardSounds] = useState<SoundboardSoundItem[]>([]);
  const soundboardBtnRef = useRef<HTMLButtonElement | null>(null);
  const soundboardHoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soundboardLeaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soundboardSoundsRef = useRef<SoundboardSoundItem[]>([]);
  soundboardSoundsRef.current = soundboardSounds;
  const [draggingVoiceUser, setDraggingVoiceUser] = useState<{
    identity: string;
    name: string;
    avatarColor: string;
    avatarUrl: string | null;
    fromChannelId: string;
    fromChannelSlug: string;
    x: number;
    y: number;
  } | null>(null);
  const [dropVoiceChannelId, setDropVoiceChannelId] = useState<string | null>(null);
  const suppressNextVoiceUserClickRef = useRef(false);
  const voiceDragCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => {
    voiceDragCleanupRef.current?.();
  }, []);
  const [isStageMaximized, setIsStageMaximized] = useState(false);
  const [channelModalOpen, setChannelModalOpen] = useState(false);
  const [channelModalType, setChannelModalType] = useState<"text" | "voice">("text");
  const [channelModalCategoryId, setChannelModalCategoryId] = useState<string | null>(null);
  const [editingChannel, setEditingChannel] = useState<ChannelItem | null>(null);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryItem | null>(null);
  const [serverCreateJoinOpen, setServerCreateJoinOpen] = useState(false);
  const [serverSettingsOpen, setServerSettingsOpen] = useState(false);
  const [serverSettingsTab, setServerSettingsTab] =
    useState<ServerSettingsTab>("overview");
  const [headerPanel, setHeaderPanel] = useState<HeaderPanelKind | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const [findConvCategory, setFindConvCategory] = useState<SearchCategory>("all");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const platform = useAppPlatform();
  const [mobileMembersOpen, setMobileMembersOpen] = useState(false);
  const [pluginCatalog, setPluginCatalog] = useState<PluginCatalogEntry[]>([]);
  const { installed: installedPlugins, isInstalled: isPluginInstalled } = useInstalledPlugins(pluginCatalog);
  const isSiqotifyInstalled = isPluginInstalled("siqotify");
  const isGameActivityInstalled = isPluginInstalled("game-activity");
  const isRemoteControlInstalled = isPluginInstalled("remote-control");
  const isCosmeticsInstalled = isPluginInstalled("cosmetics-pack");
  const [rcAllowRequests, setRcAllowRequests] = useRcAllowRequests();
  const [activeRemoteSession, setActiveRemoteSession] = useState<{
    pluginId: string;
    channelId: string;
    channelName: string;
    serverId: string;
  } | null>(null);
  const [activityMembers, setActivityMembers] = useState(false);
  const { activities: channelActivities, refresh: refreshActivities } = useChannelActivities();
  useEffect(() => {
    if (activeRemoteSession && !isPluginInstalled(activeRemoteSession.pluginId)) setActiveRemoteSession(null);
  }, [activeRemoteSession, isPluginInstalled]);
  const pluginCatalogById = useMemo(
    () => new Map(pluginCatalog.map((entry) => [entry.id, entry])),
    [pluginCatalog]
  );
  useEffect(() => {
    const load = () => void fetchPluginCatalog().then(setPluginCatalog).catch(() => {});
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, []);
  const [gameActivityEnabled, setGameActivityEnabled] = useState(true);
  useEffect(() => {
    setGameActivityEnabled(readGameActivityEnabled());
  }, []);
  const handleGameActivityChange = useCallback(
    (activity: PublicUser["gameActivity"]) => {
      setUser((prev) => ({ ...prev, gameActivity: activity ?? null }));
      setMembers((prev) =>
        prev.map((m) => (m.id === user.id ? { ...m, gameActivity: activity ?? null } : m))
      );
    },
    [user.id]
  );
  useGameActivityScanner(isGameActivityInstalled && gameActivityEnabled, handleGameActivityChange);
  const [installingSiqotify, setInstallingSiqotify] = useState(false);
  const [dismissedMusicBannerSlug, setDismissedMusicBannerSlug] = useState<string | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const [callPreviews, setCallPreviews] = useState(true);
  const [callNotice, setCallNotice] = useState<NotificationItem | null>(null);
  const [musicOpen, setMusicOpen] = useState(false);
  const [musicPreview, setMusicPreview] = useState<ChannelItem>();
  const musicTrigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (viewMode !== "server" || isStageMaximized || !isSiqotifyInstalled) setMusicOpen(false);
  }, [viewMode, isStageMaximized, isSiqotifyInstalled]);
  // A temporary LiveKit reconnect is still the same room. Clearing it selects Solo.
  const inMusicRoom =
    voice.connectionState === ConnectionState.Connected ||
    voice.connectionState === ConnectionState.Reconnecting ||
    voice.connectionState === ConnectionState.SignalReconnecting;
  const music = useChannelMusic(
    isSiqotifyInstalled && inMusicRoom && voice.activeChannel?.serverId
      ? voice.activeChannel
      : null,
    voice.isDeafened,
    voice.selectedAudioOutput,
    isSiqotifyInstalled
  );
  const { setSummaries, setMode: setMusicMode } = music;
  // Wait for the requested voice connection, including when installing from the banner.
  useEffect(() => {
    if (!musicOpen || !musicPreview || musicPreview.id !== music.channel?.id) return;
    setMusicMode("channel");
    setMusicPreview(undefined);
  }, [musicOpen, musicPreview, music.channel?.id, setMusicMode]);
  const closeMusic = useCallback(() => {
    setMusicOpen(false);
    musicTrigger.current?.focus();
  }, []);
  const lastPlayback = useRef<string | undefined>(undefined);
  useEffect(() => {
    const session = music.state;
    if (!session) { lastPlayback.current = undefined; return; }
    if (!session.current && lastPlayback.current === session.room && musicOpen && !musicPreview) {
      closeMusic();
    }
    lastPlayback.current = session.current ? session.room : undefined;
  }, [music.state, musicOpen, musicPreview, closeMusic]);
  function openMusic(channel?: ChannelItem) {
    if (!isSiqotifyInstalled) return;
    setChatId(null);
    musicTrigger.current = document.activeElement as HTMLElement;
    // Select the widget's session before opening, without porting a personal track.
    if (channel && channel.id === music.channel?.id) setMusicMode("channel");
    setMusicPreview(channel);
    setMobileMembersOpen(false);
    setMobileMenuOpen(false);
    setMusicOpen(true);
  }

  useEffect(() => {
    if (!mobileMenuOpen && !mobileMembersOpen) return;
    function closeDrawers(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        setMobileMenuOpen(false);
        setMobileMembersOpen(false);
      }
    }
    document.addEventListener("keydown", closeDrawers);
    return () => document.removeEventListener("keydown", closeDrawers);
  }, [mobileMenuOpen, mobileMembersOpen]);

  const openSmartSearch = useCallback((initialCategory: SearchCategory = "all") => {
    setFindConvCategory(initialCategory);
    setHeaderPanel("search");
  }, []);

  const closeHeaderPanel = useCallback(() => setHeaderPanel(null), []);

  const focusHeaderTrigger = useCallback((panel: HeaderPanelKind) => {
    workspaceRef.current
      ?.querySelector<HTMLButtonElement>(`[data-header-trigger="${panel}"]`)
      ?.focus({ preventScroll: true });
  }, []);

  const toggleHeaderPanel = useCallback((panel: HeaderPanelKind) => {
    if (panel === "search") setFindConvCategory("all");
    setHeaderPanel((current) => (current === panel ? null : panel));
  }, []);

  // Derived active server, permissions & accessible channels
  const activeServer = useMemo(
    () => servers.find((s) => s.id === activeServerId) ?? servers[0] ?? null,
    [servers, activeServerId]
  );

  const myAssignedRoleIds = useMemo(
    () => (activeServer ? (activeServer.memberRoleIds[user.id] ?? []) : []),
    [activeServer, user.id]
  );

  const myServerPermissions = useMemo(() => {
    if (!activeServer) return EMPTY_PERMISSIONS;
    return computeEffectivePermissions({
      userId: user.id,
      ownerId: activeServer.ownerId,
      serverRoles: activeServer.roles,
      assignedRoleIds: myAssignedRoleIds,
    });
  }, [activeServer, myAssignedRoleIds, user.id]);

  const accessibleServerChannels = useMemo(() => {
    if (!activeServer) return [];
    return activeServer.channels.filter((ch) =>
      canUserAccessChannel({
        channel: ch,
        permissions: myServerPermissions,
        assignedRoleIds: myAssignedRoleIds,
      })
    );
  }, [activeServer, myServerPermissions, myAssignedRoleIds]);

  const allVoiceChannels = useMemo(
    () =>
      servers.flatMap((s) =>
        s.channels
          .filter((c) => c.type === "voice")
          .map((channel) => ({ server: s, channel }))
      ),
    [servers]
  );

  const activeChannel = useMemo(
    () =>
      accessibleServerChannels.find((c) => c.id === selectedChannelId) ??
      accessibleServerChannels[0] ??
      null,
    [accessibleServerChannels, selectedChannelId]
  );

  const activeDm = useMemo(
    () => dmConversations.find((d) => d.id === activeDmId) ?? null,
    [dmConversations, activeDmId]
  );

  const onlineMemberIds = useMemo(() => {
    const set = new Set<string>();
    for (const m of members) {
      if (isMemberOnline(m, user.id, nowMs)) set.add(m.id);
    }
    return set;
  }, [members, user.id, nowMs]);

  const activeServerMembers = useMemo(() => {
    if (!activeServer) return members;
    const idSet = new Set(activeServer.memberIds);
    return members.filter((m) => idSet.has(m.id));
  }, [activeServer, members]);

  const channelMentionMembers = useMemo(() => {
    if (!activeServer || !activeChannel) return [];
    if (!activeChannel.isPrivate) return activeServerMembers;
    return activeServerMembers.filter((member) => {
      const assignedRoleIds = activeServer.memberRoleIds[member.id] ?? [];
      const permissions = computeEffectivePermissions({
        userId: member.id,
        ownerId: activeServer.ownerId,
        serverRoles: activeServer.roles,
        assignedRoleIds,
      });
      return canUserAccessChannel({ channel: activeChannel, permissions, assignedRoleIds });
    });
  }, [activeChannel, activeServer, activeServerMembers]);

  const onlineServerMembers = useMemo(
    () => activeServerMembers.filter((m) => onlineMemberIds.has(m.id)),
    [activeServerMembers, onlineMemberIds]
  );

  const offlineServerMembers = useMemo(
    () => activeServerMembers.filter((m) => !onlineMemberIds.has(m.id)),
    [activeServerMembers, onlineMemberIds]
  );

  const isVoiceConnected =
    voice.activeChannel !== null &&
    voice.connectionState !== ConnectionState.Disconnected;

  const isViewingActiveVoiceStage = Boolean(
    isVoiceConnected &&
      voice.activeChannel &&
      ((viewMode === "server" &&
        activeChannel?.type === "voice" &&
        activeChannel.id === voice.activeChannel.id) ||
        (viewMode === "home" &&
          homeView === "dm" &&
          activeDm &&
          voice.activeChannel.slug === `dm-${activeDm.id}`))
  );

  const { setWatchTargetIdentity } = voice;
  useEffect(() => {
    if (
      !isVoiceConnected ||
      isViewingActiveVoiceStage ||
      !voice.watchTargetIdentity ||
      voice.isUpdatingScreenShare
    ) {
      return;
    }
    const watched = voice.watchTargetIdentity;
    const stillLive = voice.participants.some(
      (p) => p.identity === watched && p.isScreenSharing
    );
    if (!stillLive) {
      setWatchTargetIdentity(null);
    }
  }, [
    isViewingActiveVoiceStage,
    isVoiceConnected,
    voice.isUpdatingScreenShare,
    voice.participants,
    setWatchTargetIdentity,
    voice.watchTargetIdentity,
  ]);

  const floatingMiniSharer = useMemo(() => {
    if (!isVoiceConnected || isViewingActiveVoiceStage) return null;
    if (voice.watchTargetIdentity) {
      const watched = voice.participants.find(
        (p) => p.identity === voice.watchTargetIdentity && p.isScreenSharing
      );
      if (watched) return watched;
    }
    return null;
  }, [
    isViewingActiveVoiceStage,
    isVoiceConnected,
    voice.participants,
    voice.watchTargetIdentity,
  ]);

  // Close server dropdown on outside click
  useEffect(() => {
    if (!serverDropdownOpen) return;
    function onDown(e: MouseEvent) {
      if (
        serverDropdownRef.current &&
        !serverDropdownRef.current.contains(e.target as Node)
      ) {
        setServerDropdownOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setServerDropdownOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [serverDropdownOpen]);

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (event.repeat) return;
        toggleHeaderPanel("search");
        if (headerPanel === "search") focusHeaderTrigger("search");
      } else if (event.key === "Escape" && headerPanel) {
        event.preventDefault();
        closeHeaderPanel();
        focusHeaderTrigger(headerPanel);
      }
    }

    function closeOnOutsidePress(event: PointerEvent) {
      if (!headerPanel || !(event.target instanceof Element)) return;
      const related = `[data-header-trigger="${headerPanel}"], [data-header-panel="${headerPanel}"]`;
      if (!event.target.closest(related)) closeHeaderPanel();
    }

    document.addEventListener("keydown", handleKey);
    if (headerPanel) document.addEventListener("pointerdown", closeOnOutsidePress);
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("pointerdown", closeOnOutsidePress);
    };
  }, [headerPanel, closeHeaderPanel, focusHeaderTrigger, toggleHeaderPanel]);

  function openSettings(tab: SettingsTab = "account") {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }

  function openServerInvites(srv?: ServerDetail | null) {
    const target = srv ?? activeServer;
    setInviteServer(target ? { id: target.id, name: target.name } : null);
    setInviteOpen(true);
  }

  /** Apply incoming LiveKit occupancy cleanly while preserving optimistic local & moderator voice moves */
  const applyVoiceOccupancy = useCallback(
    (incoming: VoiceOccupancyMap | null | undefined) => {
      if (!incoming) return;

      const now = Date.now();
      const pending = pendingVoiceMoveRef.current;
      for (const [uid, move] of pending.entries()) {
        if (now >= move.until) {
          pending.delete(uid);
        } else if (
          move.targetSlug &&
          (incoming[move.targetSlug] ?? []).some((o) => o.identity === uid)
        ) {
          // Real server snapshot already reflects them in the target channel!
          pending.delete(uid);
        }
      }

      if (pending.size > 0) {
        const patched: VoiceOccupancyMap = {};
        for (const [slug, list] of Object.entries(incoming)) {
          patched[slug] = [...list];
        }
        for (const move of pending.values()) {
          for (const slug of Object.keys(patched)) {
            if (slug !== move.targetSlug) {
              patched[slug] = patched[slug].filter((o) => o.identity !== move.userId);
            }
          }
          if (move.targetSlug) {
            const targetList = patched[move.targetSlug] ?? [];
            if (!targetList.some((o) => o.identity === move.userId)) {
              const fallbackSeed: VoiceParticipantSummary =
                move.seed ??
                (move.userId === user.id
                  ? {
                      identity: user.id,
                      name: user.displayName,
                      username: user.username,
                      avatarColor: user.avatarColor,
                      avatarUrl: user.avatarUrl,
                      isScreenSharing: voice.isScreenSharing,
                    }
                  : {
                      identity: move.userId,
                      name: "Member",
                      avatarColor: "#60a5fa",
                      avatarUrl: null,
                      isScreenSharing: false,
                    });
              patched[move.targetSlug] = [...targetList, fallbackSeed];
            }
          }
        }
        setVoiceOccupancy(prev => reuseSnapshot(prev, patched));
        return;
      }

      setVoiceOccupancy(prev => reuseSnapshot(prev, incoming));
    },
    [
      user.avatarColor,
      user.avatarUrl,
      user.displayName,
      user.id,
      user.username,
      voice.isScreenSharing,
    ]
  );

  /** Called by TextChannelView (for both channels and DMs) when messages render visibly */
  const handleMessagesSeen = useCallback(
    (feedId: string, messageIds: string[], latestCreatedAt?: string) => {
      for (const id of messageIds) {
        seenNotificationIdsRef.current.add(id);
      }
      if (latestCreatedAt) {
        const ms = new Date(latestCreatedAt).getTime();
        if (!Number.isNaN(ms)) {
          const prev = readWatermarkRef.current.get(feedId) ?? 0;
          if (ms > prev) readWatermarkRef.current.set(feedId, ms);
        }
      }
      setNotifications((prev) => {
        let changed = false;
        const next = prev.map((n) => {
          const matches =
            n.channelId === feedId ||
            n.dmConversationId === feedId ||
            messageIds.includes(n.id);
          if (!n.read && !n.mentioned && matches) {
            changed = true;
            return { ...n, read: true };
          }
          return n;
        });
        return changed ? next : prev;
      });
      setToasts((prev) =>
        filterStable(prev,
          (t) =>
            t.mentioned || (
              t.channelId !== feedId &&
              t.dmConversationId !== feedId &&
              !messageIds.includes(t.id)
            )
        )
      );
    },
    []
  );

  const syncPresence = useCallback(async () => {
    const serverVersion = serverSnapshotVersion.current;
    const memberVersion = memberSnapshotVersion.current;
    try {
      const since = lastNotifyCheckRef.current;
      const res = await apiFetch(`/api/presence?since=${encodeURIComponent(since)}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.members && memberVersion === memberSnapshotVersion.current) {
        setMembers(prev => reuseSnapshot(prev, data.members));
      }
      if (data.servers && serverVersion === serverSnapshotVersion.current) {
        setServers(prev => reuseSnapshot(prev, data.servers));
      }
      if (data.friends) {
        announceFriendChangesRef.current?.(friendsRef.current, data.friends);
        setFriends(prev => reuseSnapshot(prev, data.friends));
      }
      if (data.dmConversations) setDmConversations(prev => reuseSnapshot(prev, data.dmConversations));
      if (data.voiceOccupancy) applyVoiceOccupancy(data.voiceOccupancy);
      if (data.voiceRoomCreatedAt) setVoiceRoomCreatedAt(prev => reuseSnapshot(prev, data.voiceRoomCreatedAt));
      if (Array.isArray(data.incomingCalls)) setIncomingCalls(prev => reuseSnapshot(prev, data.incomingCalls));
      if (data.capabilities) setCapabilities(prev => reuseSnapshot(prev, data.capabilities));
      if (data.serverTime) {
        lastNotifyCheckRef.current = data.serverTime;
      }
      // An unchanged roster only needs a new render when someone ages offline.
      const now = Date.now();
      setNowMs(previous => {
        const roster: PublicUser[] | undefined = data.members;
        if (!roster || roster.some(m => isMemberOnline(m, user.id, previous) !== isMemberOnline(m, user.id, now))) {
          return now;
        }
        return previous;
      });

      const incomingPokes: IncomingPokeItem[] = Array.isArray(data.incomingPokes)
        ? data.incomingPokes
        : [];
      if (incomingPokes.length > 0) {
        for (const poke of incomingPokes) {
          if (seenPokeIdsRef.current.has(poke.id)) continue;
          seenPokeIdsRef.current.add(poke.id);
          if (seenPokeIdsRef.current.size > 100) {
            const first = seenPokeIdsRef.current.values().next().value;
            if (first) seenPokeIdsRef.current.delete(first);
          }
          if (appPrefsRef.current.allowPokes === false) continue;
          if (presenceStatusRef.current !== "dnd") {
            playSound("poke");
          }
          const where = poke.channelName ? ` from ${poke.channelName}` : "";
          const item: NotificationItem = {
            id: `poke-${poke.id}`,
            kind: "info",
            channelId: poke.channelId ?? "",
            serverId: poke.serverId,
            channelName: poke.channelName ?? "Poke",
            authorId: poke.fromUserId,
            authorDisplayName: `${poke.fromDisplayName} poked you!`,
            authorAvatarColor: poke.fromAvatarColor,
            authorAvatarUrl: poke.fromAvatarUrl,
            content: `${poke.fromDisplayName} (@${poke.fromUsername}) poked you${where}`,
            hasAttachments: false,
            createdAt: poke.createdAt,
            read: false,
          };
          setNotifications((prev) => [item, ...prev].slice(0, 30));
          setToasts((prev) => [...prev, item].slice(-4));
          notifyOs({
            title: `${poke.fromDisplayName} poked you!`,
            body: `Hey! ${poke.fromDisplayName} wants your attention${where}.`,
            tag: `poke-${poke.fromUserId}`,
          });
        }
      }

      const incoming: NotificationItem[] = data.recentNotifications ?? [];
      if (incoming.length > 0) {
        const nav = navStateRef.current;
        const fresh = incoming.filter((n) => {
          const seenKey = n.mentioned ? `mention:${n.id}` : n.id;
          if (seenNotificationIdsRef.current.has(seenKey)) return false;
          seenNotificationIdsRef.current.add(seenKey);
          if (!n.dmConversationId && n.channelId === nav.selectedChannelId &&
              nav.viewMode === "server" && presenceStatusRef.current !== "dnd" && !n.mentioned) {
            setCallNotice(n);
          }
          if (n.mentioned) return true;

          const feedKey = n.dmConversationId || n.channelId;
          const readWatermark = readWatermarkRef.current.get(feedKey) ?? 0;
          const msgMs = new Date(n.createdAt).getTime();
          if (!Number.isNaN(msgMs) && msgMs <= readWatermark) {
            return false;
          }

          if (document.visibilityState === "visible") {
            if (
              n.dmConversationId &&
              nav.viewMode === "home" &&
              nav.homeView === "dm" &&
              nav.activeDmId === n.dmConversationId
            ) {
              return false;
            }
            if (
              !n.dmConversationId &&
              nav.viewMode === "server" &&
              n.channelId === nav.selectedChannelId
            ) {
              return false;
            }
          }
          return true;
        });

        if (fresh.length > 0) {
          if (presenceStatusRef.current !== "dnd") playSound("notification");
          for (const n of fresh.slice(-3)) {
            const route = `msg:${n.id}`;
            osNoticeItemsRef.current.set(route, n);
            const where = n.dmConversationId ? "" : ` · #${n.channelName}`;
            notifyOs({
              title: n.mentioned
                ? `${n.authorDisplayName} mentioned you${where}`
                : `${n.authorDisplayName}${where}`,
              body: n.content.trim() || (n.hasAttachments ? "Sent an attachment" : "New message"),
              tag: n.dmConversationId || n.channelId,
              route,
            });
          }
          if (osNoticeItemsRef.current.size > 60) {
            const keys = [...osNoticeItemsRef.current.keys()];
            for (const k of keys.slice(0, keys.length - 60)) osNoticeItemsRef.current.delete(k);
          }
          setNotifications((prev) => [...[...fresh].reverse(), ...prev].slice(0, 30));
          if (appPrefsRef.current.toastsEnabled) {
            setToasts((prev) => [...prev, ...fresh].slice(-4));
          }
        }
      }
    } catch {
      // ignore transient heartbeat failure
    }
  }, [applyVoiceOccupancy, notifyOs, user.id]);

  const refreshServersNow = useCallback(async (updatedServers?: ServerDetail[]) => {
    const version = ++serverSnapshotVersion.current;
    if (updatedServers) {
      setServers(updatedServers);
      return;
    }
    try {
      const res = await apiFetch("/api/servers", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data.servers && version === serverSnapshotVersion.current) {
          setServers(prev => reuseSnapshot(prev, data.servers));
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const incomingActionRef = useRef<(call: IncomingCallItem, answer: boolean) => void>(() => {});
  const occupancyFailCountRef = useRef(0);
  const syncVoiceOccupancyOnly = useCallback(async () => {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    try {
      const signal =
        typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
          ? AbortSignal.timeout(6000)
          : undefined;
      const res = await apiFetch("/api/voice/occupancy", { cache: "no-store", signal });
      if (!res.ok) {
        if (res.status >= 500 || res.status === 0) {
          occupancyFailCountRef.current += 1;
        }
        return;
      }
      occupancyFailCountRef.current = 0;
      const data = await res.json();
      applyVoiceOccupancy(data.voiceOccupancy);
      if (data.music) setSummaries(prev => reuseSnapshot(prev, data.music));
      if (data.voiceRoomCreatedAt) setVoiceRoomCreatedAt(prev => reuseSnapshot(prev, data.voiceRoomCreatedAt));
      if (Array.isArray(data.incomingCalls)) {
        setIncomingCalls(prev => reuseSnapshot(prev, data.incomingCalls));
        const action = document.visibilityState === "visible" && window.SiqAndroid?.takeIncomingAction();
        if (action) {
          const [kind, id, started] = action.split(":");
          const call = data.incomingCalls.find((item: IncomingCallItem) =>
            item.dmConversationId === id && String(item.startedAtMs) === started
          );
          if (call && !dismissedCallKeysRef.current.has(id + ":" + started)) {
            incomingActionRef.current(call, kind === "answer");
          }
        }
      }
    } catch {
      occupancyFailCountRef.current += 1;
      // 3 consecutive failures (~9s unreachable server / dead internet without OS offline event)
      if (occupancyFailCountRef.current >= 3) {
        window.dispatchEvent(
          new CustomEvent("siq:voice-force-disconnect", {
            detail: { reason: "Voice disconnected — server unreachable." },
          })
        );
        // Remove self immediately from stale local occupancy snapshot
        setVoiceOccupancy((prev) => {
          let changed = false;
          const next: VoiceOccupancyMap = {};
          for (const [slug, list] of Object.entries(prev)) {
            const filtered = list.filter((o) => o.identity !== user.id);
            if (filtered.length !== list.length) changed = true;
            next[slug] = filtered;
          }
          return changed ? next : prev;
        });
      }
    }
  }, [applyVoiceOccupancy, user.id, setSummaries]);

  const pushSystemNotification = useCallback((payload: SystemNotifyPayload) => {
    const cleanMsg = payload.message.trim();
    if (!cleanMsg) return;

    const dedupKey = `${payload.kind}:${payload.title}:${cleanMsg}`;
    const now = Date.now();
    if (
      recentSystemAlertRef.current &&
      recentSystemAlertRef.current.key === dedupKey &&
      now - recentSystemAlertRef.current.at < 1500
    ) {
      return;
    }
    recentSystemAlertRef.current = { key: dedupKey, at: now };

    const item: NotificationItem = {
      id: `sys-${now}-${Math.random().toString(36).slice(2, 7)}`,
      kind: payload.kind,
      channelId: "",
      channelName: payload.source ?? "System",
      authorId: "system",
      authorDisplayName: payload.title,
      authorAvatarColor:
        payload.kind === "error"
          ? "#F43F5E"
          : payload.kind === "warning"
            ? "#F59E0B"
            : payload.kind === "info"
              ? "#0EA5E9"
              : "#10B981",
      authorAvatarUrl: null,
      content: cleanMsg,
      hasAttachments: false,
      createdAt: new Date(now).toISOString(),
      read: false,
    };

    // Problems (and anything flagged) land in the inbox; routine confirmations ("Saved", "Copied") stay toasts
    if (payload.inbox || payload.kind === "error" || payload.kind === "warning") {
      setNotifications((prev) => [item, ...prev].slice(0, 30));
    }
    if (appPrefsRef.current.toastsEnabled || payload.kind === "error") {
      setToasts((prev) => [...prev, item].slice(-4));
    }
    const wantsSound = payload.sound ?? payload.source !== "Clipboard";
    if (wantsSound && presenceStatusRef.current !== "dnd") {
      playSound(payload.kind);
    }
    if (payload.os) {
      notifyOs({ title: payload.title, body: cleanMsg, tag: payload.os, route: payload.os });
    }
  }, [notifyOs]);

  const openRemotePlugin = useCallback(
    async (
      pluginId: string,
      target?: { serverId: string }
    ) => {
      const entry = pluginCatalogById.get(pluginId);
      const runtime = entry?.runtime ?? installedPlugins.find((p) => p.id === pluginId)?.runtime;
      const resolvedServerId = target?.serverId ?? (runtime?.requiresVoiceChannel ? voice.activeChannel?.serverId : activeServer?.id);
      if (activeRemoteSession?.serverId === resolvedServerId && activeRemoteSession?.pluginId === pluginId) return;
      const server = servers.find(s => s.id === resolvedServerId);
      const fallback = runtime?.requiresVoiceChannel ? voice.activeChannel : server?.id === activeServer?.id ? activeChannel : undefined;
      const resolvedChannelId = fallback?.id ?? pickInitialChannelId(server, user.id);
      const resolvedChannelName = fallback?.name ?? server?.channels.find(c => c.id === resolvedChannelId)?.name ?? "";
      if (runtime?.requiresVoiceChannel && (!voice.activeChannel || resolvedChannelId !== voice.activeChannel.id)) {
        pushSystemNotification({ kind: "warning", title: entry?.name || pluginId, message: "Join the voice channel first." });
        return;
      }
      if (!resolvedServerId || !server) {
        pushSystemNotification({
          kind: "warning",
          title: entry?.name || pluginId,
          message: "Join a server first to start this game.",
        });
        return;
      }
      if (!isPluginInstalled(pluginId)) {
        try {
          await installPlugin(pluginId);
        } catch (err) {
          pushSystemNotification({
            kind: "error",
            title: "Plugin Install Failed",
            message: err instanceof Error ? err.message : "Could not install plugin.",
          });
          return;
        }
      }
      setViewMode("server");
      setActiveServerId(resolvedServerId);
      if (resolvedChannelId) setSelectedChannelId(resolvedChannelId);
      setMobileMenuOpen(false);
      setMobileMembersOpen(false);
      setIsStageMaximized(false);
      setActivityMembers(false);
      setChatId(null);
      setMusicOpen(false);
      setActiveRemoteSession({
        pluginId,
        channelId: resolvedChannelId ?? "",
        channelName: resolvedChannelName,
        serverId: resolvedServerId,
      });
    },
    [
      activeChannel,
      activeServer,
      activeRemoteSession,
      servers,
      user.id,
      installedPlugins,
      isPluginInstalled,
      pluginCatalogById,
      pushSystemNotification,
      voice.activeChannel,
    ]
  );

  // Friend requests and accepted requests, spotted between presence polls
  const announceFriendChangesRef = useRef<((prev: FriendItem[], next: FriendItem[]) => void) | null>(null);
  announceFriendChangesRef.current = (prev, next) => {
    const before = new Map(prev.map((f) => [f.friendshipId, f.direction]));
    for (const f of next) {
      const was = before.get(f.friendshipId);
      const name = f.user.displayName || f.user.username;
      if (f.direction === "incoming" && was !== "incoming") {
        pushSystemNotification({
          kind: "info",
          title: "Friend request",
          message: `${name} (@${f.user.username}) wants to be friends.`,
          source: "Friends",
          inbox: true,
          os: "friends:pending",
        });
      } else if (f.direction === "friend" && was === "outgoing") {
        pushSystemNotification({
          kind: "success",
          title: "Request accepted",
          message: `${name} accepted your friend request.`,
          source: "Friends",
          inbox: true,
          os: "friends:online",
        });
      }
    }
  };

  onNotifyRef.current = pushSystemNotification;
  onPresenceRef.current = () => {
    void syncVoiceOccupancyOnly();
    void syncPresence();
  };

  const seenPokeIdsRef = useRef<Set<string>>(new Set());

  const handlePokeMember = useCallback(
    async (targetId: string, targetName: string) => {
      if (targetId === user.id) return;
      try {
        const res = await apiFetch("/api/poke", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetUserId: targetId,
            serverId: activeServer?.id,
            channelId: voice.activeChannel?.id ?? null,
            channelName: voice.activeChannel?.name ?? null,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          pushSystemNotification({
            kind: "warning",
            title: "Poke",
            message: data.error ?? `Could not poke ${targetName}.`,
            source: "Poke",
          });
          return;
        }
        playSound("copy");
        pushSystemNotification({
          kind: "success",
          title: "Poked!",
          message: `You poked ${targetName}.`,
          source: "Poke",
          sound: false,
        });
      } catch {
        pushSystemNotification({
          kind: "error",
          title: "Poke Failed",
          message: `Could not reach the server to poke ${targetName}.`,
          source: "Poke",
        });
      }
    },
    [activeServer?.id, pushSystemNotification, user.id, voice.activeChannel?.id, voice.activeChannel?.name]
  );

  // Fast 3s live voice occupancy & incoming call refresh
  useEffect(() => {
    const refresh = () => void syncVoiceOccupancyOnly();
    if (window.SiqAndroid) {
      refresh();
      document.addEventListener("visibilitychange", refresh);
    }
    const timer = setInterval(refresh, 3000);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [syncVoiceOccupancyOnly]);

  // Active incoming DM call (not already joined and not dismissed)
  const activeIncomingCall = useMemo(() => {
    return (
      incomingCalls.find((call) => {
        if (
          voice.activeChannel?.slug === call.roomName &&
          voice.connectionState !== ConnectionState.Disconnected
        ) {
          return false;
        }
        const key = `${call.dmConversationId}:${call.startedAtMs}`;
        return !dismissedCallKeysRef.current.has(key);
      }) ?? null
    );
  }, [incomingCalls, voice.activeChannel?.slug, voice.connectionState]);

  // An incoming call also raises an OS notification once while siqord is in the background
  const announcedCallKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeIncomingCall) {
      announcedCallKeyRef.current = null;
      return;
    }
    const key = `${activeIncomingCall.dmConversationId}:${activeIncomingCall.startedAtMs}`;
    if (announcedCallKeyRef.current === key) return;
    announcedCallKeyRef.current = key;
    const caller = activeIncomingCall.caller.displayName || activeIncomingCall.caller.username;
    notifyOs({
      title: `${caller} is calling`,
      body: activeIncomingCall.withVideo ? "Incoming video call" : "Incoming voice call",
      tag: `call:${activeIncomingCall.dmConversationId}`,
      route: "call",
    });
  }, [activeIncomingCall, notifyOs]);

  // Play gentle looping ringtone while an incoming call popup is visible (muted in DND)
  useEffect(() => {
    if (activeIncomingCall && user.presenceStatus !== "dnd") {
      startIncomingRingtone();
    } else {
      stopIncomingRingtone();
    }
    return () => {
      stopIncomingRingtone();
    };
  }, [activeIncomingCall, user.presenceStatus]);

  const desktopRelease = useDesktopRelease(Boolean(desktopDownloadHref) && platform === "desktop");

  // set right after handleJoinVoiceChannel / handleLeaveVoiceChannel are declared (further down)
  const handleJoinVoiceChannelRef = useRef<((channel: ChannelItem) => void) | null>(null);
  const handleLeaveVoiceChannelRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    function onMoved(event: Event) {
      const detail = (event as CustomEvent<{
        channelId: string;
        serverId: string | null;
        channelName: string;
        byDisplayName: string;
      }>).detail;
      if (!detail?.channelId) return;
      const server = servers.find((s) => s.id === detail.serverId) ??
        servers.find((s) => s.channels.some((c) => c.id === detail.channelId));
      const target = server?.channels.find((c) => c.id === detail.channelId);
      if (!server || !target || target.type !== "voice") return;
      selectChannel(target.id, server.id);
      handleJoinVoiceChannelRef.current?.(target);
      pushSystemNotification({
        kind: "info",
        title: `Moved to ${target.name}`,
        message: detail.byDisplayName ? `${detail.byDisplayName} moved you.` : "A moderator moved you.",
        os: "voice",
      });
    }
    window.addEventListener("siq:voice-move", onMoved);

    function onOptimisticMove(event: Event) {
      const detail = (event as CustomEvent<{
        targetIdentity: string;
        fromSlug: string;
        targetChannelId: string;
      }>).detail;
      if (!detail?.targetIdentity || !detail?.targetChannelId) return;
      const targetChannel = servers
        .flatMap((s) => s.channels)
        .find((c) => c.id === detail.targetChannelId && c.type === "voice");
      if (!targetChannel) return;

      const member = members.find((m) => m.id === detail.targetIdentity);
      const fromPart = voice.participants.find((p) => p.identity === detail.targetIdentity);
      const seed: VoiceParticipantSummary = {
        identity: detail.targetIdentity,
        name: member?.displayName ?? fromPart?.name ?? "Member",
        username: member?.username ?? fromPart?.username,
        avatarColor: member?.avatarColor ?? fromPart?.avatarColor ?? "#60a5fa",
        avatarUrl: member ? member.avatarUrl : (fromPart?.avatarUrl ?? null),
        isMuted: fromPart?.isMuted,
        isDeafened: fromPart?.isDeafened,
        isScreenSharing: false,
      };

      pendingVoiceMoveRef.current.set(detail.targetIdentity, {
        userId: detail.targetIdentity,
        targetSlug: targetChannel.slug,
        leftSlug: detail.fromSlug,
        until: Date.now() + 3500,
        seed,
      });

      setVoiceOccupancy((prev) => {
        const next: VoiceOccupancyMap = {};
        for (const [slug, list] of Object.entries(prev)) {
          next[slug] = list.filter((o) => o.identity !== detail.targetIdentity);
        }
        const existingTarget = next[targetChannel.slug] ?? [];
        next[targetChannel.slug] = [...existingTarget, seed];
        return next;
      });
    }
    window.addEventListener("siq:voice-move-optimistic", onOptimisticMove);

    function onSelfLeft(event: Event) {
      const leftSlug = (event as CustomEvent<{ slug?: string | null }>).detail?.slug ?? null;
      pendingVoiceMoveRef.current.set(user.id, {
        userId: user.id,
        targetSlug: null,
        leftSlug,
        until: Date.now() + 3000,
      });
      setVoiceOccupancy((prev) => {
        let changed = false;
        const next: VoiceOccupancyMap = {};
        for (const [slug, list] of Object.entries(prev)) {
          const filtered = list.filter((o) => o.identity !== user.id);
          if (filtered.length !== list.length) changed = true;
          next[slug] = filtered;
        }
        return changed ? next : prev;
      });
    }
    window.addEventListener("siq:voice-self-left", onSelfLeft);

    return () => {
      window.removeEventListener("siq:voice-move", onMoved);
      window.removeEventListener("siq:voice-move-optimistic", onOptimisticMove);
      window.removeEventListener("siq:voice-self-left", onSelfLeft);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [servers, members]);

  // Sync custom global hotkeys to Windows desktop client & listen for hotkey-driven UI actions
  useEffect(() => {
    if (!voiceControls?.syncHotkeys) return;
    void voiceControls.syncHotkeys(appPrefs.hotkeys);
  }, [appPrefs.hotkeys]);

  // Strictly scope Soundboard to the voice channel's own server (no cross-server library)
  const soundboardServerId = voice.activeChannel
    ? (voice.activeChannel.serverId ?? null)
    : activeServerId;
  const soundboardServer = useMemo(
    () => (soundboardServerId ? (servers.find((s) => s.id === soundboardServerId) ?? null) : null),
    [servers, soundboardServerId]
  );

  // Fetch sounds ONLY for the current server
  const refreshSoundboard = useCallback(
    async (signal?: AbortSignal) => {
      if (!soundboardServerId) {
        setSoundboardSounds([]);
        return;
      }
      try {
        const res = await apiFetch(
          `/api/servers/${encodeURIComponent(soundboardServerId)}/soundboard`,
          { cache: "no-store", signal }
        );
        if (!res.ok || signal?.aborted) return;
        const data = (await res.json()) as { sounds?: SoundboardSoundItem[] };
        if (!signal?.aborted && Array.isArray(data.sounds)) {
          setSoundboardSounds(data.sounds);
        }
      } catch {
        // ignore abort or transient offline errors
      }
    },
    [soundboardServerId]
  );

  useEffect(() => {
    const controller = new AbortController();
    setSoundboardSounds([]);
    void refreshSoundboard(controller.signal);
    return () => controller.abort();
  }, [refreshSoundboard]);

  useEffect(() => {
    if (!soundboardOpen) return;
    const controller = new AbortController();
    void refreshSoundboard(controller.signal);
    return () => controller.abort();
  }, [soundboardOpen, refreshSoundboard]);

  useEffect(() => {
    if (!voice.activeChannel || voice.connectionState === ConnectionState.Disconnected) {
      setSoundboardHoverOpen(false);
      setSoundboardOpen(false);
      setSoundboardAddOpen(false);
      setSoundboardEditing(null);
    }
  }, [voice.activeChannel, voice.connectionState]);

  useEffect(() => {
    return () => {
      if (soundboardHoverTimerRef.current) clearTimeout(soundboardHoverTimerRef.current);
      if (soundboardLeaveTimerRef.current) clearTimeout(soundboardLeaveTimerRef.current);
    };
  }, []);

  const handleSetSoundboardHotkey = useCallback(
    (soundId: string, combo: string) => {
      const latest = loadAppPreferences();
      const sameServerIds = new Set(soundboardSoundsRef.current.map((s) => s.id));
      const nextMap: Record<string, string> = {};
      for (const [k, v] of Object.entries(latest.soundboardHotkeys)) {
        if (k === soundId) continue;
        // Only prevent combo collisions within the same server
        if (combo && sameServerIds.has(k) && v.toLowerCase() === combo.toLowerCase()) continue;
        nextMap[k] = v;
      }
      if (combo) nextMap[soundId] = combo;
      updateAppPrefs({ soundboardHotkeys: nextMap });
    },
    [updateAppPrefs]
  );

  const handleDeleteSoundboard = useCallback(
    async (sound: SoundboardSoundItem) => {
      const res = await apiFetch(
        `/api/servers/${encodeURIComponent(sound.serverId)}/soundboard/${encodeURIComponent(sound.id)}`,
        { method: "DELETE" }
      );
      if (!res.ok) return;
      evictSoundboardClip(sound.url);
      setSoundboardSounds((prev) => prev.filter((s) => s.id !== sound.id));
      if (appPrefs.soundboardHotkeys[sound.id]) {
        handleSetSoundboardHotkey(sound.id, "");
      }
    },
    [appPrefs.soundboardHotkeys, handleSetSoundboardHotkey]
  );

  const handlePlaySoundboard = useCallback(
    (sound: SoundboardSoundItem, localOnly = false) => {
      void voice.playSoundboardSound(sound, {
        localOnly,
        currentUser: { id: user.id, displayName: user.displayName },
      });
    },
    [voice, user.id, user.displayName]
  );

  const openSoundboardDockContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const entries: ContextMenuEntry[] = [
        { type: "header", id: "dock-sb-hdr", label: "Soundboard (Only You)" },
        {
          type: "item",
          id: "dock-sb-mute",
          label: appPrefs.soundboardMuted ? "Unmute Soundboard" : "Mute Soundboard",
          icon: appPrefs.soundboardMuted ? <Volume2 /> : <VolumeX />,
          onSelect: () => updateAppPrefs({ soundboardMuted: !appPrefs.soundboardMuted }),
        },
        {
          type: "slider",
          id: "dock-sb-vol",
          label: "Volume",
          value: appPrefs.soundboardMuted ? 0 : appPrefs.soundboardVolume / 100,
          min: 0,
          max: 1,
          step: 0.05,
          onChange: (val) => {
            const pct = Math.round(val * 100);
            updateAppPrefs({ soundboardVolume: pct, soundboardMuted: pct === 0 });
          },
        },
        { type: "divider", id: "dock-sb-div" },
        {
          type: "item",
          id: "dock-sb-open",
          label: "Open Soundboard",
          icon: <Music />,
          onSelect: () => {
            setMobileMenuOpen(false);
            setSoundboardHoverOpen(false);
            setSoundboardOpen(true);
          },
        },
        {
          type: "item",
          id: "dock-sb-add",
          label: "Add Sound",
          disabled: !soundboardServer,
          icon: <Plus />,
          onSelect: () => {
            if (!soundboardServer) return;
            setMobileMenuOpen(false);
            setSoundboardHoverOpen(false);
            setSoundboardOpen(true);
            setSoundboardEditing(null);
            setSoundboardAddOpen(true);
          },
        },
      ];
      openMenu(e, entries);
    },
    [
      appPrefs.soundboardMuted,
      appPrefs.soundboardVolume,
      updateAppPrefs,
      openMenu,
      soundboardServer,
    ]
  );

  // Sync ONLY current server's Soundboard global hotkeys to desktop Rust
  const scopedSoundboardHotkeys = useMemo(() => {
    if (!soundboardServerId || soundboardSounds.length === 0) return {};
    const allowedIds = new Set(soundboardSounds.map((s) => s.id));
    const scoped: Record<string, string> = {};
    for (const [soundId, combo] of Object.entries(appPrefs.soundboardHotkeys)) {
      if (combo && allowedIds.has(soundId)) scoped[soundId] = combo;
    }
    return scoped;
  }, [soundboardServerId, soundboardSounds, appPrefs.soundboardHotkeys]);

  useEffect(() => {
    if (!voiceControls?.syncSoundboardHotkeys) return;
    void voiceControls.syncSoundboardHotkeys(scopedSoundboardHotkeys);
  }, [scopedSoundboardHotkeys]);

  useEffect(() => {
    if (!voiceControls?.subscribeSoundboardHotkey) return;
    let dispose: (() => void) | null = null;
    let cancelled = false;
    void voiceControls
      .subscribeSoundboardHotkey((soundId) => {
        if (!voice.activeChannel || voice.connectionState === ConnectionState.Disconnected) return;
        const sound = soundboardSoundsRef.current.find((s) => s.id === soundId);
        if (!sound) return;
        void voice.playSoundboardSound(sound, {
          currentUser: { id: user.id, displayName: user.displayName },
        });
      })
      .then((fn) => {
        if (cancelled) fn();
        else dispose = fn;
      });
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [voice, user.id, user.displayName]);

  useEffect(() => {
    const onHotkeyScreenShare = () => {
      if (!voice.activeChannel || voice.connectionState === ConnectionState.Disconnected) return;
      void voiceControls?.revealWindow?.();
      setScreenShareModalOpen(true);
    };
    const onHotkeyDisconnect = () => {
      if (!voice.activeChannel || voice.connectionState === ConnectionState.Disconnected) return;
      handleLeaveVoiceChannelRef.current?.();
    };
    window.addEventListener("siq:hotkey-screen-share", onHotkeyScreenShare);
    window.addEventListener("siq:hotkey-disconnect", onHotkeyDisconnect);
    return () => {
      window.removeEventListener("siq:hotkey-screen-share", onHotkeyScreenShare);
      window.removeEventListener("siq:hotkey-disconnect", onHotkeyDisconnect);
    };
  }, [voice.activeChannel, voice.connectionState]);

  // In-window customizable hotkeys for Web / PWA (desktop uses system-wide global shortcuts)
  useEffect(() => {
    if (voiceControls?.syncHotkeys) return;
    function onKeyDown(e: KeyboardEvent) {
      if (isHotkeyRecordingActive() || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!voice.activeChannel || voice.connectionState === ConnectionState.Disconnected) {
        return;
      }
      const hk = appPrefs.hotkeys;
      if (matchesHotkey(e, hk.toggleMute)) {
        e.preventDefault();
        void voice.toggleMute();
      } else if (matchesHotkey(e, hk.toggleDeafen)) {
        e.preventDefault();
        void voice.toggleDeafen();
      } else if (matchesHotkey(e, hk.toggleCamera)) {
        e.preventDefault();
        void voice.toggleCamera();
      } else if (matchesHotkey(e, hk.toggleScreenShare)) {
        e.preventDefault();
        if (voice.isScreenSharing) {
          void voice.stopScreenShare();
        } else {
          setScreenShareModalOpen(true);
        }
      } else if (matchesHotkey(e, hk.disconnectVoice)) {
        e.preventDefault();
        handleLeaveVoiceChannelRef.current?.();
      } else {
        for (const [soundId, combo] of Object.entries(appPrefs.soundboardHotkeys)) {
          if (combo && matchesHotkey(e, combo)) {
            const sound = soundboardSoundsRef.current.find((s) => s.id === soundId);
            if (sound) {
              e.preventDefault();
              void voice.playSoundboardSound(sound, {
                currentUser: { id: user.id, displayName: user.displayName },
              });
            }
            break;
          }
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [appPrefs.hotkeys, appPrefs.soundboardHotkeys, voice, user.id, user.displayName]);

  useEffect(() => {
    preloadSounds();
    // the workspace has its data and has rendered: the start-up screen can lift
    markAppReady();
  }, []);

  // Outgoing direct call: ring back while you wait alone, for up to 45 s
  const dmCallWaiting =
    voice.connectionState === ConnectionState.Connected &&
    Boolean(voice.activeChannel?.slug.startsWith("dm-")) &&
    voice.participants.filter((p) => !p.isLocal).length === 0;
  useEffect(() => {
    if (!dmCallWaiting) {
      stopOutgoingRingtone();
      return;
    }
    startOutgoingRingtone();
    const timeout = setTimeout(stopOutgoingRingtone, 45_000);
    return () => {
      clearTimeout(timeout);
      stopOutgoingRingtone();
    };
  }, [dmCallWaiting]);

  // Mark active view read when returning focus to browser tab
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState === "visible") {
        const nav = navStateRef.current;
        const activeFeedId =
          nav.viewMode === "home" && nav.homeView === "dm"
            ? nav.activeDmId
            : nav.viewMode === "server"
              ? nav.selectedChannelId
              : null;
        if (activeFeedId) {
          setNotifications((prev) =>
            prev.map((n) =>
              n.channelId === activeFeedId || n.dmConversationId === activeFeedId
                ? { ...n, read: true }
                : n
            )
          );
          setToasts((prev) =>
            filterStable(prev,
              (t) => t.channelId !== activeFeedId && t.dmConversationId !== activeFeedId
            )
          );
        }
        void syncVoiceOccupancyOnly();
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [syncVoiceOccupancyOnly]);

  // Always-online Web Worker heartbeat
  useEffect(() => {
    let worker: Worker | null = null;
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;

    try {
      const blob = new Blob(
        [`setInterval(() => postMessage("tick"), 7000);`],
        { type: "application/javascript" }
      );
      const workerUrl = URL.createObjectURL(blob);
      worker = new Worker(workerUrl);
      worker.onmessage = () => {
        void syncPresence();
      };
      URL.revokeObjectURL(workerUrl);
    } catch {
      fallbackTimer = setInterval(() => {
        void syncPresence();
      }, 7000);
    }

    function handlePageHide() {
      try {
        markPresenceOffline();
      } catch {
        // ignore
      }
    }
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      worker?.terminate();
      if (fallbackTimer) clearInterval(fallbackTimer);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [syncPresence]);

  // Navigation helpers
  function selectServer(serverId: string, specificChannelId?: string, keepDrawerOpen = false) {
    const targetSrv = servers.find((s) => s.id === serverId);
    setViewMode("server");
    setActiveServerId(serverId);
    setServerDropdownOpen(false);
    if (!keepDrawerOpen) {
      setMobileMenuOpen(false);
    }
    const nextChId =
      specificChannelId ?? pickInitialChannelId(targetSrv, user.id);
    setSelectedChannelId(nextChId);
    if (nextChId) {
      setNotifications((prev) =>
        prev.map((n) => (n.channelId === nextChId ? { ...n, read: true } : n))
      );
      setToasts((prev) => filterStable(prev, (t) => t.channelId !== nextChId));
    }
  }

  function selectChannel(channelId: string, serverId?: string) {
    if (serverId) {
      setActiveServerId(serverId);
    } else {
      const ownerSrv = servers.find((s) =>
        s.channels.some((c) => c.id === channelId)
      );
      if (ownerSrv) setActiveServerId(ownerSrv.id);
    }
    setViewMode("server");
    setSelectedChannelId(channelId);
    setMobileMenuOpen(false);
    setNotifications((prev) =>
      prev.map((n) => (n.channelId === channelId ? { ...n, read: true } : n))
    );
    setToasts((prev) => filterStable(prev, (t) => t.channelId !== channelId));
  }

  function selectHomeFriends(tab?: FriendsTab, keepDrawerOpen = false) {
    setViewMode("home");
    setHomeView("friends");
    if (tab) setFriendsTab(tab);
    if (!keepDrawerOpen) {
      setMobileMenuOpen(false);
    }
  }

  function selectDmConversation(dmId: string) {
    setViewMode("home");
    setHomeView("dm");
    setActiveDmId(dmId);
    setMobileMenuOpen(false);
    setNotifications((prev) =>
      prev.map((n) => (n.dmConversationId === dmId ? { ...n, read: true } : n))
    );
    setToasts((prev) => filterStable(prev, (t) => t.dmConversationId !== dmId));
  }

  function handleOpenNotification(item: NotificationItem) {
    if (item.dmConversationId) {
      selectDmConversation(item.dmConversationId);
    } else if (item.channelId) {
      selectChannel(item.channelId, item.serverId ?? undefined);
    }
    if (item.mentioned) {
      setJumpTarget({ messageId: item.id, nonce: Date.now() });
    }
  }

  // Clicking an OS notification brings the window forward (native side) and opens what it was about
  const osNoticeClickRef = useRef<(route: string) => void>(() => {});
  osNoticeClickRef.current = (route) => {
    if (route.startsWith("msg:")) {
      const item = osNoticeItemsRef.current.get(route);
      if (item) handleOpenNotification(item);
    } else if (route === "friends:pending") {
      selectHomeFriends("pending");
    } else if (route === "friends:online") {
      selectHomeFriends("online");
    }
  };
  useEffect(() => onSystemNotificationClick((route) => osNoticeClickRef.current(route)), []);

  useEffect(() => {
    window.SiqAndroid?.monitorCalls(
      appPrefs.androidCallAlerts && appPrefs.systemNotifications && user.presenceStatus !== "dnd"
    );
  }, [appPrefs.androidCallAlerts, appPrefs.systemNotifications, user.presenceStatus]);

  // On phones, ask from Join instead of disrupting unrelated taps (including Install).
  useEffect(() => {
    pwaVoiceSession.setNotifications(appPrefs.systemNotifications);
    if (!appPrefs.systemNotifications || platform !== "desktop") return;
    const ask = () => void ensureSystemNotificationPermission();
    window.addEventListener("pointerdown", ask, { once: true });
    return () => window.removeEventListener("pointerdown", ask);
  }, [appPrefs.systemNotifications, platform]);

  async function ensureDmConversation(
    targetUserId: string
  ): Promise<DmConversationItem | null> {
    // You can't message yourself
    if (targetUserId === user.id) return null;
    const existing = dmConversations.find((c) => c.peer.id === targetUserId);
    if (existing) return existing;

    try {
      const res = await apiFetch("/api/dms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId }),
      });
      const data = await res.json();
      if (!res.ok || !data.conversation) {
        pushSystemNotification({
          kind: "error",
          title: "Direct Message",
          message: data.error ?? "Could not start conversation.",
          source: "Direct Messages",
        });
        return null;
      }
      const created: DmConversationItem = data.conversation;
      setDmConversations((prev) => [
        created,
        ...prev.filter((c) => c.id !== created.id),
      ]);
      return created;
    } catch {
      pushSystemNotification({
        kind: "error",
        title: "Direct Message",
        message: "Network error opening direct message.",
        source: "Direct Messages",
      });
      return null;
    }
  }

  async function handleDeleteDm(conv: DmConversationItem) {
    const ok = await confirm({
      title: `Delete your conversation with ${conv.peer.displayName}?`,
      message: "It disappears from your list and its history is hidden for you. They keep their copy, and a new message starts it again.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await apiFetch(`/api/dms/${conv.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      setDmConversations((prev) => prev.filter((c) => c.id !== conv.id));
      if (activeDmId === conv.id) selectHomeFriends();
    } catch {
      pushSystemNotification({ kind: "error", title: "Couldn't delete the conversation", message: "Check your connection and try again." });
    }
  }

  async function handleStartDm(targetUserId: string) {
    if (targetUserId === user.id) return;
    const conv = await ensureDmConversation(targetUserId);
    if (conv) {
      selectDmConversation(conv.id);
    }
  }

  async function handleQuickMessage(targetUserId: string, text: string) {
    const conv = await ensureDmConversation(targetUserId);
    if (!conv) return;
    const res = await apiFetch(`/api/dms/${conv.id}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: text }),
    });
    if (res.ok) {
      selectDmConversation(conv.id);
      void syncPresence();
    } else {
      const data = await res.json().catch(() => ({}));
      pushSystemNotification({
        kind: "error",
        title: "Direct Message",
        message: data.error ?? "Failed to send message.",
        source: "Direct Messages",
      });
    }
  }

  /** Optimistic smooth voice channel join across any server */
  const handleJoinVoiceChannel = useCallback(
    (targetChannel: ChannelItem, watchIdentity?: string | null) => {
      const prevChannel = voice.activeChannel;
      const seedOccupants = (voiceOccupancy[targetChannel.slug] ?? []).filter(
        (o) => o.identity !== user.id
      );

      pendingVoiceMoveRef.current.set(user.id, {
        userId: user.id,
        targetSlug: targetChannel.slug,
        leftSlug:
          prevChannel && prevChannel.slug !== targetChannel.slug
            ? prevChannel.slug
            : null,
        until: Date.now() + 2600,
        seed: {
          identity: user.id,
          name: user.displayName,
          username: user.username,
          avatarColor: user.avatarColor,
          avatarUrl: user.avatarUrl,
          isScreenSharing: false,
        },
      });

      setVoiceOccupancy((prev) => {
        const next: VoiceOccupancyMap = {};
        for (const [slug, list] of Object.entries(prev)) {
          next[slug] = list.filter((o) => o.identity !== user.id);
        }

        if (prevChannel && prevChannel.slug !== targetChannel.slug) {
          next[prevChannel.slug] = voice.participants
            .filter((p) => p.identity !== user.id)
            .map((p) => ({
              identity: p.identity,
              name: p.name,
              username: p.username,
              avatarColor: p.avatarColor,
              avatarUrl: p.avatarUrl,
              isScreenSharing: p.isScreenSharing,
            }));
        }

        const targetExisting = next[targetChannel.slug] ?? [];
        next[targetChannel.slug] = [
          ...targetExisting,
          {
            identity: user.id,
            name: user.displayName,
            username: user.username,
            avatarColor: user.avatarColor,
            avatarUrl: user.avatarUrl,
            isScreenSharing: false,
          },
        ];

        return next;
      });

      setReconnectDismissed(false);
      patchAppPreferences({
        lastVoiceChannel: {
          id: targetChannel.id,
          name: targetChannel.name,
          slug: targetChannel.slug,
          serverId: targetChannel.serverId ?? null,
          dmConversationId: null,
        },
      });

      void voice.joinVoiceChannel(targetChannel, {
        watchIdentity,
        seedOccupants,
        currentUser: user,
      });
    },
    [user, voice, voiceOccupancy]
  );
  handleJoinVoiceChannelRef.current = handleJoinVoiceChannel;

  async function handleStartDmCall(targetUserId: string, withVideo: boolean) {
    pwaVoiceSession.requestControls();
    const conv = await ensureDmConversation(targetUserId);
    if (!conv) return;
    selectDmConversation(conv.id);

    const dmRoomSlug = `dm-${conv.id}`;
    // Already in this call: the video button turns the camera on instead of doing nothing
    if (voice.activeChannel?.slug === dmRoomSlug && isVoiceConnected) {
      if (withVideo && !voice.isCameraOn) await voice.toggleCamera();
      return;
    }
    const syntheticVoice: ChannelItem = {
      id: conv.id,
      name: conv.peer.displayName,
      slug: dmRoomSlug,
      type: "voice",
      description: "Direct Call",
      position: 0,
    };

    const seedOccupants = (voiceOccupancy[dmRoomSlug] ?? []).filter(
      (o) => o.identity !== user.id
    );

    setReconnectDismissed(false);
    patchAppPreferences({
      lastVoiceChannel: {
        id: conv.id,
        name: conv.peer.displayName,
        slug: dmRoomSlug,
        serverId: null,
        dmConversationId: conv.id,
      },
    });

    void voice.joinVoiceChannel(syntheticVoice, {
      dmConversationId: conv.id,
      startWithVideo: withVideo,
      seedOccupants,
      currentUser: user,
    });
  }

  function handleAcceptIncomingCall(call: IncomingCallItem, withVideo: boolean) {
    stopIncomingRingtone();
    const callKey = `${call.dmConversationId}:${call.startedAtMs}`;
    dismissedCallKeysRef.current.add(callKey);
    setIncomingCalls((prev) =>
      prev.filter((c) => `${c.dmConversationId}:${c.startedAtMs}` !== callKey)
    );

    // Ensure conversation is immediately present in local DM list so chat opens right away
    setDmConversations((prev) => {
      if (prev.some((c) => c.id === call.dmConversationId)) return prev;
      const nowIso = new Date().toISOString();
      return [
        {
          id: call.dmConversationId,
          peer: call.caller,
          lastMessageAt: nowIso,
          lastMessagePreview: null,
          lastMessageAuthorId: null,
          createdAt: nowIso,
        },
        ...prev,
      ];
    });

    selectDmConversation(call.dmConversationId);

    const syntheticVoice: ChannelItem = {
      id: call.dmConversationId,
      name: call.caller.displayName,
      slug: call.roomName,
      type: "voice",
      description: "Direct Call",
      position: 0,
    };

    const seedOccupants = (voiceOccupancy[call.roomName] ?? []).filter(
      (o) => o.identity !== user.id
    );

    void voice.joinVoiceChannel(syntheticVoice, {
      dmConversationId: call.dmConversationId,
      startWithVideo: withVideo,
      seedOccupants,
      currentUser: user,
    });
  }

  async function handleRejectIncomingCall(call: IncomingCallItem) {
    stopIncomingRingtone();
    const callKey = `${call.dmConversationId}:${call.startedAtMs}`;
    dismissedCallKeysRef.current.add(callKey);
    setIncomingCalls((prev) =>
      prev.filter((c) => `${c.dmConversationId}:${c.startedAtMs}` !== callKey)
    );
    setCallActionBusy(true);
    try {
      await apiFetch(`/api/dms/${call.dmConversationId}/call-decline`, {
        method: "POST",
      });
    } catch {
      // ignore network error; already dismissed locally
    } finally {
      setCallActionBusy(false);
    }
  }

  incomingActionRef.current = (call, answer) => {
    if (answer) handleAcceptIncomingCall(call, false);
    else void handleRejectIncomingCall(call);
  };

  const handleLeaveVoiceChannel = useCallback(() => {
    const prevChannel = voice.activeChannel;
    if (prevChannel) {
      pendingVoiceMoveRef.current.set(user.id, {
        userId: user.id,
        targetSlug: null,
        leftSlug: prevChannel.slug,
        until: Date.now() + 2600,
      });

      setVoiceOccupancy((prev) => {
        const next: VoiceOccupancyMap = {};
        for (const [slug, list] of Object.entries(prev)) {
          next[slug] = list.filter((o) => o.identity !== user.id);
        }
        next[prevChannel.slug] = voice.participants
          .filter((p) => p.identity !== user.id)
          .map((p) => ({
            identity: p.identity,
            name: p.name,
            username: p.username,
            avatarColor: p.avatarColor,
            avatarUrl: p.avatarUrl,
            isScreenSharing: p.isScreenSharing,
          }));
        return next;
      });
    }

    void voice.leaveVoiceChannel();
  }, [user.id, voice]);
  handleLeaveVoiceChannelRef.current = handleLeaveVoiceChannel;

  async function handleSignOut() {
    if (isVoiceConnected) {
      await voice.leaveVoiceChannel();
    }
    try {
      markPresenceOffline();
    } catch {
      // ignore
    }
    if (onSignedOut) {
      try {
        await onSignedOut();
      } catch {
        onNotifyRef.current({ kind: "error", title: "Sign-out failed", message: "Could not clear the saved session." });
      }
      return;
    }
    await apiFetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  function handleUserUpdated(updated: PrivateUser) {
    memberSnapshotVersion.current += 1;
    setUser(updated);
    setMembers((prev) =>
      prev.map((m) =>
        m.id === updated.id
          ? {
              ...m,
              displayName: updated.displayName,
              avatarColor: updated.avatarColor,
              avatarUrl: updated.avatarUrl,
              bannerUrl: updated.bannerUrl,
              bio: updated.bio,
              profileStyle: updated.profileStyle ?? null,
              presenceStatus: updated.presenceStatus,
              customActivity: updated.customActivity,
            }
          : m
      )
    );
  }

  // Channel & Category CRUD
  function openCreateChannel(type: "text" | "voice", categoryId: string | null = null) {
    setEditingChannel(null);
    setChannelModalType(type);
    setChannelModalCategoryId(categoryId);
    setChannelModalOpen(true);
  }

  function openEditChannel(ch: ChannelItem) {
    setEditingChannel(ch);
    setChannelModalType(ch.type);
    setChannelModalCategoryId(ch.categoryId ?? null);
    setChannelModalOpen(true);
  }

  function handleChannelSaved(saved: ChannelItem, isEdit: boolean) {
    setServers((prev) =>
      prev.map((srv) => {
        if (srv.id !== (saved.serverId ?? activeServer?.id)) return srv;
        const nextChannels = isEdit
          ? srv.channels.map((c) => (c.id === saved.id ? saved : c))
          : [...srv.channels, saved];
        return { ...srv, channels: nextChannels };
      })
    );
    if (!isEdit) {
      selectChannel(saved.id, saved.serverId ?? activeServer?.id);
    }
  }

  async function handleDeleteChannel(ch: ChannelItem) {
    const confirmed = await confirm({
      title: `Delete #${ch.name}?`,
      message: "The channel and its messages are removed for everyone. This can't be undone.",
      confirmLabel: "Delete channel",
      danger: true,
    });
    if (!confirmed) return;

    const res = await apiFetch(`/api/channels/${ch.id}`, { method: "DELETE" }).catch(() => null);
    if (!res || !res.ok) {
      pushSystemNotification({
        kind: "error",
        title: "Couldn't delete channel",
        message: res ? `The server refused (${res.status}).` : "Check your connection and try again.",
        source: "Channels",
      });
      return;
    }
    {
      if (voice.activeChannel?.id === ch.id) {
        await voice.leaveVoiceChannel();
      }
      setServers((prev) =>
        prev.map((srv) => ({
          ...srv,
          channels: srv.channels.filter((c) => c.id !== ch.id),
        }))
      );
      if (selectedChannelId === ch.id) {
        const remaining = accessibleServerChannels.filter((c) => c.id !== ch.id);
        setSelectedChannelId(remaining[0]?.id ?? "");
      }
    }
  }

  function handleCategorySaved(saved: CategoryItem, isEdit: boolean) {
    setServers((prev) =>
      prev.map((srv) => {
        if (srv.id !== saved.serverId) return srv;
        const nextCats = isEdit
          ? srv.categories.map((c) => (c.id === saved.id ? saved : c))
          : [...srv.categories, saved];
        return { ...srv, categories: nextCats };
      })
    );
  }

  async function handleDeleteCategory(cat: CategoryItem) {
    if (!activeServer) return;
    const confirmed = await confirm({
      title: `Delete category "${cat.name}"?`,
      message: "Channels inside it stay, they just move out of the category.",
      confirmLabel: "Delete category",
      danger: true,
    });
    if (!confirmed) return;

    const res = await apiFetch(
      `/api/servers/${activeServer.id}/categories/${cat.id}`,
      { method: "DELETE" }
    ).catch(() => null);
    if (!res || !res.ok) {
      pushSystemNotification({
        kind: "error",
        title: "Couldn't delete category",
        message: res ? `The server refused (${res.status}).` : "Check your connection and try again.",
        source: "Channels",
      });
      return;
    }
    {
      setServers((prev) =>
        prev.map((srv) =>
          srv.id !== activeServer.id
            ? srv
            : {
                ...srv,
                categories: srv.categories.filter((c) => c.id !== cat.id),
                channels: srv.channels.map((ch) =>
                  ch.categoryId === cat.id ? { ...ch, categoryId: null } : ch
                ),
              }
        )
      );
    }
  }

  async function handleLeaveServer(srv: ServerDetail) {
    const confirmed = await confirm({
      title: `Leave ${srv.name}?`,
      message: "You'll need a new invite to come back.",
      confirmLabel: "Leave server",
      danger: true,
    });
    if (!confirmed) return;
    const res = await apiFetch(`/api/servers/${srv.id}/leave`, { method: "POST" }).catch(() => null);
    if (!res) {
      pushSystemNotification({
        kind: "error",
        title: "Couldn't leave server",
        message: "Check your connection and try again.",
        source: "Servers",
      });
      return;
    }
    if (res.ok) {
      const remaining = servers.filter((s) => s.id !== srv.id);
      setServers(remaining);
      if (activeServerId === srv.id) {
        if (remaining.length > 0) {
          selectServer(remaining[0].id);
        } else {
          setActiveServerId(null);
          selectHomeFriends("online");
        }
      }
      pushSystemNotification({
        kind: "info",
        title: "Left Server",
        message: `You left ${srv.name}.`,
        source: "Servers",
      });
    } else {
      const data = await res.json().catch(() => ({}));
      pushSystemNotification({
        kind: "error",
        title: "Leave Server",
        message: data.error ?? "Could not leave server.",
        source: srv.name,
      });
    }
  }

  function handleServerDeleted(deletedId: string) {
    const remaining = servers.filter((s) => s.id !== deletedId);
    setServers(remaining);
    if (activeServerId === deletedId) {
      if (remaining.length > 0) {
        selectServer(remaining[0].id);
      } else {
        setActiveServerId(null);
        selectHomeFriends("online");
      }
    }
    pushSystemNotification({
      kind: "info",
      title: "Server Deleted",
      message: "The server has been removed.",
      source: "Servers",
    });
  }

  // Friend & Role actions from Profile Popover
  async function handleQuickAddFriend(username: string) {
    const res = await apiFetch("/api/friends", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      pushSystemNotification({
        kind: "success",
        title: data.autoAccepted ? "Friend Added" : "Request Sent",
        message: data.autoAccepted
          ? `You are now friends with @${username}.`
          : `Friend request sent to @${username}.`,
        source: "Friends",
      });
      setProfilePopover((prev) =>
        prev && prev.username === username
          ? {
              ...prev,
              friendshipStatus: data.autoAccepted ? "friend" : "outgoing",
            }
          : prev
      );
      void syncPresence();
    } else {
      pushSystemNotification({
        kind: "error",
        title: "Friend Request",
        message: data.error ?? "Could not send request.",
        source: "Friends",
      });
    }
  }

  async function handleQuickAcceptFriend(friendshipId: string) {
    const res = await apiFetch(`/api/friends/${friendshipId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "accept" }),
    });
    if (res.ok) {
      setProfilePopover((prev) =>
        prev && prev.friendshipId === friendshipId
          ? { ...prev, friendshipStatus: "friend" }
          : prev
      );
      void syncPresence();
    }
  }

  async function handleToggleUserRoleFromPopover(targetUserId: string, roleId: string) {
    if (activeServer?.ownerId !== user.id) return;
    const currentIds = activeServer.memberRoleIds[targetUserId] ?? [];
    const nextIds = currentIds.includes(roleId)
      ? currentIds.filter((id) => id !== roleId)
      : [...currentIds, roleId];

    const res = await apiFetch(
      `/api/servers/${activeServer.id}/members/${targetUserId}/roles`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roleIds: nextIds }),
      }
    );
    if (res.ok) {
      setServers((prev) =>
        prev.map((s) =>
          s.id !== activeServer.id
            ? s
            : {
                ...s,
                memberRoleIds: {
                  ...s.memberRoleIds,
                  [targetUserId]: nextIds,
                },
              }
        )
      );
      const updatedRoleObjs = activeServer.roles
        .filter((r) => !r.isDefault && nextIds.includes(r.id))
        .sort((a, b) => b.position - a.position);
      setProfilePopover((prev) =>
        prev && prev.id === targetUserId
          ? { ...prev, serverRoles: updatedRoleObjs }
          : prev
      );
    }
  }

  /** Locate which voice channel (across all servers) a user is currently in */
  function findMemberVoiceInfo(memberId: string): {
    server: ServerDetail | null;
    channel: ChannelItem | null;
    isScreenSharing: boolean;
  } {
    if (voice.activeChannel && !voice.activeChannel.slug.startsWith("dm-")) {
      const liveP = voice.participants.find((p) => p.identity === memberId);
      if (liveP) {
        const srv =
          servers.find((s) =>
            s.channels.some((c) => c.id === voice.activeChannel?.id)
          ) ?? null;
        return {
          server: srv,
          channel: voice.activeChannel,
          isScreenSharing: liveP.isScreenSharing,
        };
      }
    }
    for (const { server, channel } of allVoiceChannels) {
      const occ = (voiceOccupancy[channel.slug] ?? []).find(
        (o) => o.identity === memberId
      );
      if (occ) {
        return {
          server,
          channel,
          isScreenSharing: Boolean(occ.isScreenSharing),
        };
      }
    }
    return { server: null, channel: null, isScreenSharing: false };
  }

  async function handleWatchUserStream(
    targetUserId: string,
    explicitChannelId?: string | null,
    explicitServerId?: string | null
  ) {
    const info = findMemberVoiceInfo(targetUserId);
    const found = explicitChannelId
      ? allVoiceChannels.find((x) => x.channel.id === explicitChannelId)
      : null;
    const targetChannel = found?.channel ?? info.channel;
    const targetServerId = explicitServerId ?? found?.server.id ?? info.server?.id;

    if (!targetChannel) return;

    if (voice.activeChannel?.id === targetChannel.id && isVoiceConnected) {
      selectChannel(targetChannel.id, targetServerId);
      voice.setWatchTargetIdentity(targetUserId);
      return;
    }
    // Watching means joining that voice channel: never silently pull someone out of a call
    if (isVoiceConnected && voice.activeChannel) {
      const ok = await confirm({
        title: `Leave ${voice.activeChannel.name} to watch?`,
        message: `Watching joins ${targetChannel.name}, so you'll leave your current voice channel.`,
        confirmLabel: "Join & watch",
      });
      if (!ok) return;
    }
    selectChannel(targetChannel.id, targetServerId);
    handleJoinVoiceChannel(targetChannel, targetUserId);
  }

  function openEnrichedProfilePopover(rawTarget: ProfilePopoverTarget) {
    const matchedMember = members.find((m) => m.id === rawTarget.id);
    const voiceInfo = findMemberVoiceInfo(rawTarget.id);
    const isSelf = rawTarget.id === user.id;
    const isRecentlyActive = matchedMember
      ? isSelf || Date.now() - new Date(matchedMember.lastSeenAt).getTime() < ONLINE_WINDOW_MS
      : Boolean(rawTarget.online ?? true);
    const displayStatus = resolveDisplayStatus(
      isRecentlyActive,
      isSelf ? user.presenceStatus : matchedMember?.presenceStatus
    );

    const voicePeers = voiceInfo.channel
      ? (voice.activeChannel?.id === voiceInfo.channel.id
          ? voice.participants.map((p) => {
              const pm = members.find((item) => item.id === p.identity);
              return {
                identity: p.identity,
                name: pm?.displayName ?? p.name,
                avatarColor: pm?.avatarColor ?? p.avatarColor,
                avatarUrl: pm ? pm.avatarUrl : p.avatarUrl,
              };
            })
          : (voiceOccupancy[voiceInfo.channel.slug] ?? []).map((o) => {
              const pm = members.find((item) => item.id === o.identity);
              return {
                identity: o.identity,
                name: pm?.displayName ?? o.name,
                avatarColor: pm?.avatarColor ?? o.avatarColor,
                avatarUrl: pm ? pm.avatarUrl : (o.avatarUrl ?? null),
              };
            }))
      : undefined;

    const friendEntry = friends.find((f) => f.user.id === rawTarget.id);
    const friendshipStatus =
      friendEntry?.direction === "friend"
        ? "friend"
        : friendEntry?.direction === "incoming"
          ? "incoming"
          : friendEntry?.direction === "outgoing"
            ? "outgoing"
            : "none";

    const srvRoles =
      viewMode === "server" && activeServer
        ? getMemberRolesInServer(activeServer, rawTarget.id)
        : undefined;
    const canManageRolesHere =
      viewMode === "server" &&
      activeServer?.ownerId === user.id;

    // Clicking the same person again closes their card (toggle, like Discord)
    if (profilePopover?.id === rawTarget.id) {
      setProfilePopover(null);
      return;
    }
    setProfilePopover({
      ...rawTarget,
      displayName: matchedMember?.displayName ?? rawTarget.displayName,
      username: matchedMember?.username ?? rawTarget.username,
      avatarColor: matchedMember?.avatarColor ?? rawTarget.avatarColor,
      avatarUrl: matchedMember ? matchedMember.avatarUrl : rawTarget.avatarUrl,
      bannerUrl: isCosmeticsInstalled
        ? matchedMember
          ? matchedMember.bannerUrl
          : rawTarget.bannerUrl
        : null,
      bio: matchedMember ? matchedMember.bio : rawTarget.bio,
      profileStyle: isCosmeticsInstalled
        ? isSelf
          ? (user.profileStyle ?? null)
          : matchedMember
            ? (matchedMember.profileStyle ?? null)
            : (rawTarget.profileStyle ?? null)
        : null,
      customActivity: isSelf
        ? user.customActivity
        : matchedMember
          ? matchedMember.customActivity
          : rawTarget.customActivity,
      gameActivity: isSelf
        ? (user.gameActivity ?? null)
        : matchedMember
          ? (matchedMember.gameActivity ?? null)
          : (rawTarget.gameActivity ?? null),
      createdAt: matchedMember?.createdAt ?? rawTarget.createdAt ?? null,
      role: matchedMember?.role ?? rawTarget.role,
      isServerOwner:
        viewMode === "server" && Boolean(activeServer && activeServer.ownerId === rawTarget.id),
      online: displayStatus !== "offline",
      status: displayStatus,
      serverTag: viewMode === "server" ? (activeServer?.tag ?? null) : null,
      serverRoles: srvRoles,
      availableRoles: viewMode === "server" ? activeServer?.roles : undefined,
      canManageRoles: canManageRolesHere,
      friendshipStatus,
      friendshipId: friendEntry?.friendshipId ?? null,
      inVoiceChannelName: voiceInfo.channel?.name ?? rawTarget.inVoiceChannelName ?? null,
      voiceChannelId: voiceInfo.channel?.id ?? rawTarget.voiceChannelId ?? null,
      voicePeers,
      isScreenSharing: voiceInfo.isScreenSharing || Boolean(rawTarget.isScreenSharing),
    });
  }

  function openUserCard(
    e: React.MouseEvent<HTMLElement>,
    person: {
      id: string;
      displayName: string;
      username?: string;
      avatarColor: string;
      avatarUrl?: string | null;
      bannerUrl?: string | null;
      role?: "admin" | "member";
      online?: boolean;
    }
  ) {
    const rect = e.currentTarget.getBoundingClientRect();
    openEnrichedProfilePopover({
      id: person.id,
      displayName: person.displayName,
      username: person.username,
      avatarColor: person.avatarColor,
      avatarUrl: person.avatarUrl,
      bannerUrl: person.bannerUrl,
      role: person.role,
      online: person.online,
      anchorRect: {
        top: rect.top,
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      },
    });
  }

  function handleUserContextMenu(
    e: React.MouseEvent<HTMLElement>,
    person: {
      id: string;
      displayName: string;
      username?: string;
      avatarColor: string;
      avatarUrl?: string | null;
      role?: "admin" | "member";
    },
    options?: {
      voiceRoomSlug?: string | null;
      allowVolumeControl?: boolean;
    }
  ) {
    const isSelf = person.id === user.id;
    const voiceInfo = findMemberVoiceInfo(person.id);
    const roomSlug = options?.voiceRoomSlug ?? voiceInfo.channel?.slug ?? null;
    const allowVolumeControl = Boolean(options?.allowVolumeControl);
    const currentVol = voice.userVolumes[person.id] ?? 1;
    const isLocallyMuted = currentVol === 0;
    const rect = e.currentTarget.getBoundingClientRect();
    const matchedMember = members.find((m) => m.id === person.id);

    const canMute =
      person.id !== activeServer?.ownerId &&
      myServerPermissions.muteMembers;
    const canKick =
      person.id !== activeServer?.ownerId &&
      myServerPermissions.kickMembers;

    const entries: ContextMenuEntry[] = [
      {
        type: "header",
        id: "u-hdr",
        label: matchedMember?.displayName ?? person.displayName,
      },
    ];

    if (voiceInfo.isScreenSharing) {
      entries.push({
        type: "item",
        id: "u-watch-live",
        label: "Watch stream",
        icon: <Play className="h-3.5 w-3.5 text-emerald-400" />,
        onSelect: () =>
          handleWatchUserStream(person.id, voiceInfo.channel?.id, voiceInfo.server?.id),
      });
    }

    entries.push({
      type: "item",
      id: "u-profile",
      label: "View Profile",
      icon: <User className="h-3.5 w-3.5" />,
      onSelect: () => {
        openEnrichedProfilePopover({
          id: person.id,
          displayName: person.displayName,
          username: person.username,
          avatarColor: person.avatarColor,
          avatarUrl: person.avatarUrl,
          role: person.role,
          anchorRect: {
            top: rect.top,
            left: rect.left,
            right: rect.right,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          },
        });
      },
    });

    if (!isSelf) {
      entries.push({
        type: "item",
        id: "u-dm",
        label: "Message",
        icon: <MessageSquare className="h-3.5 w-3.5" />,
        onSelect: () => void handleStartDm(person.id),
      });
    }

    const uname = person.username ?? matchedMember?.username;
    if (!isSelf) {
      entries.push({
        type: "item",
        id: "u-poke",
        label: `Poke ${person.displayName}`,
        icon: <BellRing className="h-3.5 w-3.5 text-emerald-400" />,
        onSelect: () => void handlePokeMember(person.id, person.displayName),
      });
    }

    if (uname) {
      entries.push({
        type: "item",
        id: "u-copy",
        label: "Copy username",
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => {
          void navigator.clipboard.writeText(`@${uname}`).then(
            () => {
              playSound("copy");
              pushSystemNotification({ kind: "success", title: "Copied", message: `@${uname}`, source: "Clipboard" });
            },
            () => pushSystemNotification({ kind: "error", title: "Couldn't copy", message: "Clipboard access was blocked.", source: "Clipboard" })
          );
        },
      });
    }

    if (!isSelf && allowVolumeControl) {
      entries.push(
        { type: "divider", id: "u-d1" },
        {
          type: "slider",
          id: "u-vol",
          label: "User Volume",
          value: currentVol,
          onChange: (v) => voice.setUserVolume(person.id, v),
        },
        {
          type: "item",
          id: "u-local-mute",
          label: isLocallyMuted ? "Unmute for me" : "Mute for me",
          icon: isLocallyMuted ? (
            <Volume2 className="h-3.5 w-3.5" />
          ) : (
            <VolumeX className="h-3.5 w-3.5" />
          ),
          onSelect: () => voice.toggleLocalMuteUser(person.id),
        }
      );
    }

    if (!isSelf && roomSlug && (canMute || canKick)) {
      entries.push({ type: "divider", id: "u-d-admin" });
      if (canMute) {
        entries.push({
          type: "item",
          id: "u-server-mute",
          label: "Mute their mic",
          icon: <MicOff className="h-3.5 w-3.5" />,
          onSelect: () => void voice.serverMuteParticipant(person.id, roomSlug),
        });
      }
      if (canKick) {
        entries.push({
          type: "item",
          id: "u-kick",
          label: "Disconnect from voice",
          icon: <UserX className="h-3.5 w-3.5" />,
          danger: true,
          onSelect: () => {
            void (async () => {
              const ok = await confirm({
                title: `Disconnect ${person.displayName} from voice?`,
                message: "They can rejoin the channel afterwards.",
                confirmLabel: "Disconnect",
                danger: true,
              });
              if (ok) await voice.kickParticipant(person.id, roomSlug);
            })();
          },
        });
      }
    }

    if (!isSelf && viewMode === "server" && activeServer && activeServer.ownerId !== person.id &&
        activeServer.memberIds.includes(person.id) && (canKick || myServerPermissions.banMembers)) {
      entries.push({ type: "divider", id: "u-server-moderation" });
      if (canKick) entries.push({
        type: "item", id: "u-server-kick", label: "Kick from server", danger: true,
        icon: <UserX size={14} />,
        onSelect: () => void moderateMember(activeServer, person, "kick", refreshServersNow),
      });
      if (myServerPermissions.banMembers) entries.push({
        type: "item", id: "u-server-ban", label: "Ban from server", danger: true,
        icon: <Ban size={14} />,
        onSelect: () => void moderateMember(activeServer, person, "ban", refreshServersNow),
      });
    }
    const canMove = (isSelf || person.id !== activeServer?.ownerId) && myServerPermissions.moveMembers;
    const fromChannel = voiceInfo.channel;
    if (canMove && roomSlug && fromChannel) {
      const targets = accessibleServerChannels.filter(
        (c) => c.type === "voice" && c.id !== fromChannel.id
      );
      if (targets.length > 0) {
        entries.push(
          { type: "divider", id: "u-d-move" },
          { type: "header", id: "u-h-move", label: isSelf ? "Move yourself to" : "Move to" }
        );
        for (const target of targets) {
          entries.push({
            type: "item",
            id: `u-move-${target.id}`,
            label: target.name,
            icon: <Volume2 className="size-4" />,
            onSelect: () => {
              if (isSelf) { selectChannel(target.id); handleJoinVoiceChannel(target); }
              else void voice.moveParticipant(person.id, target.id, roomSlug);
            },
          });
        }
      }
    }

    openMenu(e, entries);
  }

  function handleChannelContextMenu(
    e: React.MouseEvent<HTMLElement>,
    channel: ChannelItem
  ) {
    const canManage =
      myServerPermissions.manageChannels ||
      channel.createdById === user.id;

    const entries: ContextMenuEntry[] = [
      {
        type: "header",
        id: "ch-hdr",
        label: channel.type === "text" ? `#${channel.name}` : channel.name,
      },
      channel.type === "voice"
        ? {
            type: "item",
            id: "ch-join",
            label: "Join Voice",
            icon: <Headphones className="h-3.5 w-3.5" />,
            onSelect: () => {
              selectChannel(channel.id);
              handleJoinVoiceChannel(channel);
            },
          }
        : {
            type: "item",
            id: "ch-open",
            label: "Open Channel",
            icon: <Hash className="h-3.5 w-3.5" />,
            onSelect: () => selectChannel(channel.id),
          },
      {
        type: "item",
        id: "ch-copy",
        label: "Copy channel name",
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => {
          void navigator.clipboard.writeText(channel.name).then(
            () => {
              playSound("copy");
              pushSystemNotification({ kind: "success", title: "Copied", message: `#${channel.name}`, source: "Clipboard" });
            },
            () => pushSystemNotification({ kind: "error", title: "Couldn't copy", message: "Clipboard access was blocked.", source: "Clipboard" })
          );
        },
      },
    ];

    if (canManage) {
      entries.push(
        { type: "divider", id: "ch-d1" },
        {
          type: "item",
          id: "ch-edit",
          label: "Edit Channel",
          icon: <Pencil className="h-3.5 w-3.5" />,
          onSelect: () => openEditChannel(channel),
        },
        {
          type: "item",
          id: "ch-delete",
          label: "Delete Channel",
          icon: <Trash2 className="h-3.5 w-3.5" />,
          danger: true,
          onSelect: () => void handleDeleteChannel(channel),
        }
      );
    }

    openMenu(e, entries);
  }

  function handleCategoryContextMenu(
    e: React.MouseEvent<HTMLElement>,
    cat: CategoryItem
  ) {
    const canManage =
      myServerPermissions.manageChannels;
    if (!canManage) return;

    const defaultType = /voice|صدا/i.test(cat.name) ? "voice" : "text";
    openMenu(e, [
      { type: "header", id: "cat-hdr", label: cat.name },
      {
        type: "item",
        id: "cat-add-ch",
        label: "Create Channel Here",
        icon: <Plus className="h-3.5 w-3.5" />,
        onSelect: () => openCreateChannel(defaultType, cat.id),
      },
      {
        type: "item",
        id: "cat-rename",
        label: "Rename Category",
        icon: <Pencil className="h-3.5 w-3.5" />,
        onSelect: () => {
          setEditingCategory(cat);
          setCategoryModalOpen(true);
        },
      },
      { type: "divider", id: "cat-d1" },
      {
        type: "item",
        id: "cat-del",
        label: "Delete Category",
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        onSelect: () => void handleDeleteCategory(cat),
      },
    ]);
  }

  function handleServerRailContextMenu(
    e: React.MouseEvent<HTMLElement>,
    srv: ServerDetail
  ) {
    const assigned = srv.memberRoleIds[user.id] ?? [];
    const perms = computeEffectivePermissions({
      userId: user.id,
      ownerId: srv.ownerId,
      serverRoles: srv.roles,
      assignedRoleIds: assigned,
    });
    const isOwner = srv.ownerId === user.id;

    const entries: ContextMenuEntry[] = [
      { type: "header", id: "srv-hdr", label: srv.name },
    ];

    if (perms.manageServer || perms.createInvites) {
      entries.push({
        type: "item",
        id: "srv-inv",
        label: "Invite people",
        icon: <KeyRound className="h-3.5 w-3.5 text-emerald-400" />,
        onSelect: () => openServerInvites(srv),
      });
    }

    entries.push({
      type: "item",
      id: "srv-set",
      label: "Server Settings",
      icon: <Settings className="h-3.5 w-3.5" />,
      onSelect: () => {
        selectServer(srv.id);
        setServerSettingsTab("overview");
        setServerSettingsOpen(true);
      },
    });

    if (!isOwner) {
      entries.push(
        { type: "divider", id: "srv-d1" },
        {
          type: "item",
          id: "srv-leave",
          label: "Leave Server",
          icon: <LogOut className="h-3.5 w-3.5" />,
          danger: true,
          onSelect: () => void handleLeaveServer(srv),
        }
      );
    }

    openMenu(e, entries);
  }

  // Notification badges for ServerRail
  const incomingRequestsCount = friends.filter((f) => f.direction === "incoming").length;
  const unreadDmCount = notifications.filter(
    (n) => !n.read && Boolean(n.dmConversationId)
  ).length;
  const homeBadgeCount = incomingRequestsCount + unreadDmCount;

  const unreadServerIds = useMemo(() => {
    const set = new Set<string>();
    for (const n of notifications) {
      if (!n.read && !n.dmConversationId && n.channelId) {
        if (n.serverId) {
          set.add(n.serverId);
        } else {
          const srv = servers.find((s) =>
            s.channels.some((c) => c.id === n.channelId)
          );
          if (srv) set.add(srv.id);
        }
      }
    }
    return set;
  }, [notifications, servers]);

  const canManageChannels =
    myServerPermissions.manageChannels;
  const canCreateInvites =
    myServerPermissions.manageServer ||
    myServerPermissions.createInvites;
  const isPluginsOpen = viewMode === "plugins";
  const baseViewMode: "home" | "server" = isPluginsOpen ? prevViewModeRef.current : viewMode;
  const channelGames = pluginCatalog.filter((entry) => entry.kind === "game" && entry.runtime?.kind === "remote-iframe");
  const activityVisible = !!activeRemoteSession && baseViewMode === "server" &&
    activeRemoteSession.serverId === activeServer?.id;
  // Moving between channels in this server leaves the same game frame mounted.
  useEffect(() => {
    if (activeRemoteSession && !activityVisible) setActiveRemoteSession(null);
  }, [activeRemoteSession, activityVisible]);
  const voiceChat = baseViewMode === "server" && (activeChannel?.type === "voice" || activityVisible) && !isStageMaximized;
  const chatOpen = voiceChat && chatId === activeChannel?.id && !musicOpen;
  useEffect(() => {
    setChatId(null);
    setCallNotice(null);
  }, [selectedChannelId, activeServerId, viewMode]);
  useEffect(() => {
    if (!callNotice) return;
    if (chatOpen || !callPreviews) { setCallNotice(null); return; }
    const timer = window.setTimeout(() => setCallNotice(null), 5200);
    return () => window.clearTimeout(timer);
  }, [callNotice, chatOpen, callPreviews]);
  const toggleChat = () => {
    if (!activeChannel || !voiceChat) return;
    closeHeaderPanel();
    if (musicOpen) closeMusic();
    setMobileMembersOpen(false);
    setChatId(chatOpen ? null : activeChannel.id);
  };
  const showMembersRail =
    baseViewMode === "server" && (activityVisible ? activityMembers : appPrefs.showMembersSidebar) && !isStageMaximized && !chatOpen;
  useEffect(() => {
    if (!showMembersRail) setMobileMembersOpen(false);
  }, [showMembersRail]);

  // Reset full-app stage maximize if voice disconnects or user navigates to a regular text/friends page
  const canKeepStageMaximized =
    isVoiceConnected &&
    ((viewMode === "server" && activeChannel?.type === "voice") ||
      (viewMode === "home" && homeView === "dm" && Boolean(activeDm)));

  useEffect(() => {
    if (isStageMaximized && !canKeepStageMaximized) {
      setIsStageMaximized(false);
    }
  }, [canKeepStageMaximized, isStageMaximized]);

  useEffect(() => {
    if (!isStageMaximized) return;
    function handleEscRestore(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (document.fullscreenElement) return;
      if (
        settingsOpen ||
        screenShareModalOpen ||
        serverSettingsOpen ||
        serverCreateJoinOpen ||
        inviteOpen ||
        channelModalOpen ||
        categoryModalOpen
      ) {
        return;
      }
      setIsStageMaximized(false);
    }
    window.addEventListener("keydown", handleEscRestore);
    return () => window.removeEventListener("keydown", handleEscRestore);
  }, [
    categoryModalOpen,
    channelModalOpen,
    inviteOpen,
    isStageMaximized,
    screenShareModalOpen,
    serverCreateJoinOpen,
    serverSettingsOpen,
    settingsOpen,
  ]);

  function startVoiceOccupantDrag(
    e: React.PointerEvent<HTMLElement>,
    channel: ChannelItem,
    occ: {
      identity: string;
      name: string;
      avatarColor: string;
      avatarUrl: string | null;
    }
  ) {
    const canMoveMembers = myServerPermissions.moveMembers;
    if (e.button !== 0 || (e.pointerType === "touch" && e.currentTarget.hasAttribute("data-stage-action"))) return;
    if ((e.target as HTMLElement).closest('[role="button"]')) return;
    if (occ.identity !== user.id && (!canMoveMembers || occ.identity === activeServer?.ownerId)) return;

    voiceDragCleanupRef.current?.();

    const startX = e.clientX;
    const startY = e.clientY;
    let active = false;
    let currentTargetId: string | null = null;

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.userSelect = "";
      voiceDragCleanupRef.current = null;
    };

    const onMove = (ev: PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
        active = true;
        document.body.style.userSelect = "none";
      }
      setDraggingVoiceUser({
        identity: occ.identity,
        name: occ.name,
        avatarColor: occ.avatarColor,
        avatarUrl: occ.avatarUrl,
        fromChannelId: channel.id,
        fromChannelSlug: channel.slug,
        x: ev.clientX,
        y: ev.clientY,
      });
      const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
      const dropHost = hit?.closest<HTMLElement>("[data-voice-drop-channel-id]");
      const targetId = dropHost?.dataset.voiceDropChannelId ?? null;
      const validTargetId = targetId && targetId !== channel.id ? targetId : null;
      currentTargetId = validTargetId;
      setDropVoiceChannelId(validTargetId);
    };

    const onUp = () => {
      cleanup();
      if (!active) return;
      suppressNextVoiceUserClickRef.current = true;
      window.setTimeout(() => {
        suppressNextVoiceUserClickRef.current = false;
      }, 0);
      setDraggingVoiceUser(null);
      setDropVoiceChannelId(null);

      if (!currentTargetId) return;
      const targetChannel = accessibleServerChannels.find(
        (c) => c.id === currentTargetId && c.type === "voice"
      );
      if (!targetChannel) return;

      if (occ.identity === user.id) {
        selectChannel(targetChannel.id);
        handleJoinVoiceChannel(targetChannel);
      } else if (canMoveMembers) {
        void voice.moveParticipant(occ.identity, targetChannel.id, channel.slug);
      }
    };

    const onCancel = () => {
      cleanup();
      if (active) {
        setDraggingVoiceUser(null);
        setDropVoiceChannelId(null);
      }
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onCancel();
    };

    voiceDragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKeyDown);
  }

  function renderMessages(channel: ChannelItem) {
    return (
      <TextChannelView
        key={channel.id}
        channel={channel}
        currentUser={user}
        members={members}
        mentionMembers={channelMentionMembers}
        blobReady={capabilities.blobReady}
        canSendMessages={myServerPermissions.sendMessages}
        canManageMessages={myServerPermissions.manageMessages}
        density={appPrefs.messageDensity}
        textScale={appPrefs.textScale}
        jumpTarget={jumpTarget}
        unpinnedEvent={unpinnedEvent}
        onOpenUserProfile={openEnrichedProfilePopover}
        onMessagesSeen={handleMessagesSeen}
      />
    );
  }

  // Render helper for a single channel row (Text or Voice)
  function renderChannelItem(channel: ChannelItem) {
    const selected = viewMode === "server" && activeChannel?.id === channel.id;

    if (channel.type === "text") {
      const hasUnread = notifications.some(
        (n) => !n.read && n.channelId === channel.id
      );

      return (
        <li
          key={channel.id}
          onContextMenu={(e) => handleChannelContextMenu(e, channel)}
          className="flex items-center"
        >
          <button
            type="button"
            onClick={() => selectChannel(channel.id)}
            data-selected={selected}
            data-unread={hasUnread && !selected}
            className="siq-nav-item"
          >
            {selected && (
              <motion.span
                layoutId="siq-nav-highlight"
                className="siq-nav-highlight"
                transition={{ type: "spring", stiffness: 520, damping: 42 }}
              />
            )}
            <span className="siq-nav-icon relative">
              <Hash className="size-4" />
              {channel.isPrivate && (
                <Lock className="absolute -right-1 -top-1 h-2.5 w-2.5 text-amber-400" />
              )}
            </span>
            <span dir="auto" className="truncate">
              {channel.name}
            </span>
            {hasUnread && !selected && (
              <span className="ml-auto studioUnread" role="img" aria-label="Unread messages" />
            )}
          </button>
        </li>
      );
    }

    // Voice Channel Row
    const isLiveHere = voice.activeChannel?.id === channel.id && isVoiceConnected;
    const rawOccupants = isLiveHere
      ? voice.participants.map((p) => {
          const occMeta = (voiceOccupancy[channel.slug] ?? []).find(
            (o) => o.identity === p.identity
          );
          return {
            identity: p.identity,
            name: p.name,
            username: p.username,
            avatarColor: p.avatarColor,
            avatarUrl: p.avatarUrl,
            role: p.role,
            isSpeaking: p.isSpeaking,
            isMuted: p.isMuted,
            isDeafened: p.isDeafened,
            isScreenSharing: p.isScreenSharing,
            screenTrack: p.screenTrack,
            joinedAt: occMeta?.joinedAt ?? null,
          };
        })
      : (voiceOccupancy[channel.slug] ?? []).map((o) => ({
          identity: o.identity,
          name: o.name,
          username: o.username,
          avatarColor: o.avatarColor,
          avatarUrl: o.avatarUrl ?? null,
          role: undefined,
          isSpeaking: false,
          isMuted: Boolean(o.isMuted),
          isDeafened: Boolean(o.isDeafened),
          isScreenSharing: Boolean(o.isScreenSharing),
          screenTrack: null,
          joinedAt: o.joinedAt ?? null,
        }));

    const occupants = rawOccupants.map((occ) => {
      const m = members.find((item) => item.id === occ.identity);
      return {
        ...occ,
        name: m?.displayName ?? occ.name,
        username: m?.username ?? occ.username,
        avatarColor: m?.avatarColor ?? occ.avatarColor,
        avatarUrl: m ? m.avatarUrl : occ.avatarUrl,
        role: m?.role ?? occ.role,
        presenceStatus: m?.presenceStatus,
      };
    });

    const roomStartedAt = voiceRoomCreatedAt[channel.slug] ?? null;
    const canMoveMembers =
      myServerPermissions.moveMembers;
    const isDropTarget = dropVoiceChannelId === channel.id;


    return (
      <li
        key={channel.id}
        data-voice-drop-channel-id={channel.id}
        className={`space-y-0.5 rounded-[var(--siq-r-md)] transition-colors ${
          isDropTarget
            ? "bg-emerald-500/[0.12] ring-1 ring-inset ring-emerald-400/45"
            : ""
        }`}
      >
        <div
          onContextMenu={(e) => handleChannelContextMenu(e, channel)}
          className="flex items-center"
        >
          <button
            type="button"
            onClick={() => {
              selectChannel(channel.id);
              if (!isLiveHere) {
                handleJoinVoiceChannel(channel);
              }
            }}
            title={isLiveHere ? channel.name : `Join ${channel.name}`}
            data-selected={selected}
            className="siq-nav-item"
          >
            {selected && (
              <motion.span
                layoutId="siq-nav-highlight"
                className="siq-nav-highlight"
                transition={{ type: "spring", stiffness: 520, damping: 42 }}
              />
            )}
            <span className={`siq-nav-icon relative ${isLiveHere ? "!text-green-400" : ""}`}>
              <Volume2 className="size-4" />
              {channel.isPrivate && (
                <Lock className="absolute -right-1 -top-1 h-2.5 w-2.5 text-amber-400" />
              )}
            </span>
            <span dir="auto" className="truncate">
              {channel.name}
            </span>
            {occupants.length > 0 && (
              <span
                className={`ml-auto text-[11px] font-medium tabular-nums ${
                  roomStartedAt ? "text-green-400/90" : "text-zinc-500"
                }`}
              >
                {roomStartedAt ? (
                  <VoiceElapsedTimer startedAtMs={roomStartedAt} />
                ) : (
                  occupants.length
                )}
              </span>
            )}
          </button>
        </div>

        {occupants.length > 0 && (
          <ul className="relative ml-[26px] space-y-0.5 pb-1 pr-1 pt-0.5">
            {occupants.map((occ) => {
              const canDragOccupant = occ.identity === user.id || (canMoveMembers && occ.identity !== activeServer?.ownerId);
              const isBeingDragged = draggingVoiceUser?.identity === occ.identity;
              return (
              <motion.li
                key={occ.identity}
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
              >
                <button
                  type="button"
                  data-popover-trigger="user-profile"
                  data-stream-preview={isLiveHere && occ.isScreenSharing && occ.identity !== user.id ? occ.identity : undefined}
                  onPointerDown={
                    canDragOccupant ? (e) => startVoiceOccupantDrag(e, channel, occ) : undefined
                  }
                  onClick={(e) => {
                    if (suppressNextVoiceUserClickRef.current) {
                      suppressNextVoiceUserClickRef.current = false;
                      return;
                    }
                    openUserCard(e, {
                      id: occ.identity,
                      displayName: occ.name,
                      username: occ.username,
                      avatarColor: occ.avatarColor,
                      avatarUrl: occ.avatarUrl,
                      role: occ.role,
                      online: true,
                    });
                  }}
                  onContextMenu={(e) =>
                    handleUserContextMenu(
                      e,
                      {
                        id: occ.identity,
                        displayName: occ.name,
                        username: occ.username,
                        avatarColor: occ.avatarColor,
                        avatarUrl: occ.avatarUrl,
                        role: occ.role,
                      },
                      { voiceRoomSlug: channel.slug, allowVolumeControl: true }
                    )
                  }
                  className={`flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-xs transition-colors hover:bg-white/[0.05] ${
                    occ.isSpeaking && !occ.isMuted ? "text-white" : "text-zinc-300"
                  } ${canDragOccupant ? "cursor-grab active:cursor-grabbing" : ""} ${
                    isBeingDragged ? "opacity-40" : ""
                  }`}
                >
                  <Avatar
                    name={occ.name}
                    color={occ.avatarColor}
                    avatarUrl={occ.avatarUrl}
                    size="xs"
                    speaking={occ.isSpeaking}
                    speakingOffsetClassName="ring-offset-[#0E0F12]"
                  />
                  <span dir="auto" className="min-w-0 flex-1 truncate text-xs font-medium">
                    {occ.name}
                  </span>
                  {occ.isSpeaking && !occ.isMuted && (
                    <BarVisualizer state="speaking" barCount={4} size="xs" />
                  )}
                  {occ.isScreenSharing && (
                    <span
                      role="button"
                      tabIndex={0}
                      aria-label={`Watch ${occ.name}'s stream`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (occ.identity === user.id) return;
                        void handleWatchUserStream(occ.identity, channel.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter" && e.key !== " ") return;
                        e.preventDefault();
                        e.stopPropagation();
                        if (occ.identity === user.id) return;
                        void handleWatchUserStream(occ.identity, channel.id);
                      }}
                      title="Watch stream"
                      className="siq-chip siq-chip-live !h-[18px] !px-1.5 !text-[9px] outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                    >
                      <span className="h-1 w-1 rounded-full bg-white" />
                      LIVE
                    </span>
                  )}
                  {occ.isDeafened ? (
                    <HeadphoneOff aria-label="Deafened" className="size-3.5 shrink-0 text-rose-400" />
                  ) : occ.isMuted ? (
                    <MicOff aria-label="Muted" className="size-3.5 shrink-0 text-rose-400" />
                  ) : null}
                </button>
              </motion.li>
              );
            })}
          </ul>
        )}
        {isSiqotifyInstalled && occupants.length > 0 && (
          <ChannelNowPlaying channel={channel} music={music} open={() => openMusic(channel)} />
        )}
      </li>
    );
  }

  // Group server channels by category
  const categoryIdSet = new Set((activeServer?.categories ?? []).map((c) => c.id));
  const uncategorizedChannels = accessibleServerChannels.filter(
    (ch) => !ch.categoryId || !categoryIdSet.has(ch.categoryId)
  );
  const sortedCategories = [...(activeServer?.categories ?? [])].sort(
    (a, b) => a.position - b.position
  );

  // Active DM peer live profile
  const activeDmPeer = activeDm
    ? (members.find((m) => m.id === activeDm.peer.id) ?? activeDm.peer)
    : null;
  // True while we're connected to this DM's own call room
  const inThisDmCall =
    Boolean(activeDm) && isVoiceConnected && voice.activeChannel?.slug === `dm-${activeDm?.id}`;

  // Contextual message search endpoint for the active text channel or DM
  const activeChannelIdForSearch =
    viewMode === "server" && activeChannel?.type === "text"
      ? activeChannel.id
      : null;
  const activeChannelNameForSearch =
    viewMode === "server" && activeChannel?.type === "text"
      ? activeChannel.name
      : null;
  const activeDmIdForSearch =
    viewMode === "home" && homeView === "dm" && activeDm && activeDmPeer
      ? activeDm.id
      : null;
  const activeDmUserForSearch =
    viewMode === "home" && homeView === "dm" && activeDm && activeDmPeer
      ? activeDmPeer.username
      : null;

  const activeChatSearchContext = useMemo<ActiveChatSearchContext | null>(() => {
    if (activeChannelIdForSearch && activeChannelNameForSearch) {
      return {
        label: `#${activeChannelNameForSearch}`,
        apiBasePath: `/api/channels/${activeChannelIdForSearch}/messages`,
      };
    }
    if (activeDmIdForSearch && activeDmUserForSearch) {
      return {
        label: `@${activeDmUserForSearch}`,
        apiBasePath: `/api/dms/${activeDmIdForSearch}/messages`,
      };
    }
    return null;
  }, [
    activeChannelIdForSearch,
    activeChannelNameForSearch,
    activeDmIdForSearch,
    activeDmUserForSearch,
  ]);

  const activeChatPath = activeChatSearchContext?.apiBasePath;
  useEffect(() => {
    setHeaderPanel((current) => (current === "pins" ? null : current));
  }, [activeChatPath]);

  const invitePanelServerId = viewMode === "server" && canCreateInvites ? activeServer?.id : null;
  useEffect(() => {
    setHeaderPanel((current) => (current === "invite" ? null : current));
  }, [invitePanelServerId]);

  const voicePanelAvailable = isVoiceConnected && Boolean(voice.activeChannel);
  useEffect(() => {
    if (!voicePanelAvailable) {
      setHeaderPanel((current) => (current === "voice" ? null : current));
    }
  }, [voicePanelAvailable]);

  function renderDesktopDownload() {
    if (!desktopDownloadHref || platform !== "desktop") return null;
    const version = desktopRelease?.version;
    const sizeBytes = desktopRelease?.sizeBytes;
    const sizeMb = sizeBytes ? Math.round(sizeBytes / 1_048_576) : null;
    const label = version
      ? `Download siqord v${version} Installer for Windows${sizeMb ? ` (${sizeMb} MB)` : ""}`
      : "Download siqord Installer for Windows";

    return (
      <a
        href={desktopDownloadHref}
        download
        aria-label={label}
        title={label}
        className="siq-btn siq-btn-sm siq-btn-ghost !px-2 xl:!px-2.5"
      >
        <Download aria-hidden="true" className="size-4 shrink-0" />
        <span className="hidden whitespace-nowrap xl:inline">Get the app</span>
        {version && (
          <span className="siq-chip !h-5 !px-1.5 font-mono !text-[10.5px] tabular-nums">v{version}</span>
        )}
      </a>
    );
  }

  function closePluginsHub() {
    setViewMode(prevViewModeRef.current);
  }

  function renderHeaderSmartSearch() {
    return (
      <div className="siq-header-slot">
        <button
          type="button"
          onClick={() => toggleHeaderPanel("search")}
          title="Search"
          aria-label="Search"
          aria-expanded={headerPanel === "search"}
          aria-controls={headerPanel === "search" ? "workspace-header-search" : undefined}
          aria-haspopup="dialog"
          aria-keyshortcuts="Control+K Meta+K"
          data-header-trigger="search"
          className="siq-header-trigger siq-icon-btn"
        >
          <Search aria-hidden="true" className="size-4" /><span>Search conversations</span><kbd>Ctrl K</kbd>
        </button>
        {searchPanel}
      </div>
    );
  }

  const reconnectTarget = useMemo(() => {
    if (
      reconnectDismissed ||
      isVoiceConnected ||
      voice.connectionState === ConnectionState.Connecting ||
      voice.connectionState === ConnectionState.Reconnecting
    ) {
      return null;
    }
    const last = appPrefs.lastVoiceChannel;
    if (!last) return null;
    if (last.dmConversationId || last.slug.startsWith("dm-")) {
      const dmId = last.dmConversationId || last.slug.replace(/^dm-/, "");
      const conv = dmConversations.find((c) => c.id === dmId);
      if (!conv) return null;
      return { kind: "dm" as const, conv, label: conv.peer.displayName };
    }
    for (const srv of servers) {
      const ch = srv.channels.find(
        (c) => c.type === "voice" && (c.id === last.id || c.slug === last.slug)
      );
      if (ch) {
        return { kind: "server" as const, server: srv, channel: ch, label: ch.name };
      }
    }
    return null;
  }, [
    appPrefs.lastVoiceChannel,
    dmConversations,
    isVoiceConnected,
    reconnectDismissed,
    servers,
    voice.connectionState,
  ]);

  function handleReconnectLastVoice() {
    if (!reconnectTarget) return;
    if (reconnectTarget.kind === "dm") {
      void handleStartDmCall(reconnectTarget.conv.peer.id, false);
      return;
    }
    setViewMode("server");
    setActiveServerId(reconnectTarget.server.id);
    setSelectedChannelId(reconnectTarget.channel.id);
    handleJoinVoiceChannel(reconnectTarget.channel);
  }

  function renderHeaderReconnect() {
    if (!reconnectTarget) return null;
    const tooltip =
      reconnectTarget.kind === "server"
        ? `Reconnect to ${reconnectTarget.channel.name} (${reconnectTarget.server.name})`
        : `Reconnect call with ${reconnectTarget.label}`;
    return (
      <div className="inline-flex h-8 shrink-0 items-center overflow-hidden rounded-[var(--siq-r-sm)] border border-emerald-500/30 bg-emerald-500/15 text-emerald-300">
        <button
          type="button"
          onClick={handleReconnectLastVoice}
          title={tooltip}
          aria-label={tooltip}
          className="siq-press inline-flex h-full items-center gap-1.5 pl-2.5 pr-2 text-xs font-semibold hover:bg-emerald-500/20"
        >
          <Headphones aria-hidden="true" className="size-3.5 shrink-0" />
          <span>Reconnect</span>
          <span
            dir="auto"
            className="hidden max-w-[100px] truncate text-[11px] font-medium opacity-80 sm:inline"
          >
            · {reconnectTarget.label}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setReconnectDismissed(true)}
          title="Dismiss reconnect"
          aria-label="Dismiss reconnect"
          className="inline-flex h-full items-center justify-center border-l border-emerald-500/20 px-1.5 opacity-70 hover:bg-emerald-500/20 hover:opacity-100"
        >
          <X aria-hidden="true" className="size-3" />
        </button>
      </div>
    );
  }

  function renderNotificationBell() {
    return (
      <NotificationBell
        open={headerPanel === "notifications"}
        onToggle={() => toggleHeaderPanel("notifications")}
        onClose={closeHeaderPanel}
        notifications={notifications}
        onSelectChannel={(id) => selectChannel(id)}
        onSelectNotification={handleOpenNotification}
        onMarkItemRead={(id) =>
          setNotifications((prev) => prev.map((item) =>
            item.id === id ? { ...item, read: true } : item
          ))
        }
        onMarkAllRead={() =>
          setNotifications((prev) => prev.map((item) => ({ ...item, read: true })))
        }
      />
    );
  }

  const searchPanel = (
    <FindConversationPanel
      open={headerPanel === "search"}
      initialCategory={findConvCategory}
      currentUserId={user.id}
      members={members}
      onlineMemberIds={onlineMemberIds}
      servers={servers}
      activeChatContext={activeChatSearchContext}
      quickActions={
        [
          {
            id: "settings-appearance",
            label: "Appearance, Themes & Local Fonts",
            description: "Choose a theme, accent, message density and text size",
            keywords: [
              "theme",
              "color",
              "font",
              "appearance",
              "ui",
              "dark",
              "scale",
              "density",
              "تم",
              "رنگ",
              "فونت",
              "ظاهر",
              "استایل",
            ],
            hint: "Settings",
            icon: "appearance",
            onSelect: () => openSettings("appearance"),
          },
          {
            id: "settings-account",
            label: "Account, Profile & Avatar",
            description: "Edit display name, bio, custom status, avatar & banner",
            keywords: [
              "account",
              "profile",
              "avatar",
              "banner",
              "bio",
              "username",
              "status",
              "پروفایل",
              "اکانت",
              "حساب",
              "آواتار",
            ],
            hint: "Settings",
            icon: "settings",
            onSelect: () => openSettings("account"),
          },
          {
            id: "settings-voice",
            label: "Voice, Audio & Noise Cancellation",
            description: "Microphone, speakers, SIQ AI noise cancellation & push-to-talk",
            keywords: [
              "voice",
              "audio",
              "mic",
              "microphone",
              "speaker",
              "noise",
              "volume",
              "sound",
              "ویس",
              "صدا",
              "میکروفون",
              "نویز",
            ],
            hint: "Settings",
            icon: "voice",
            onSelect: () => openSettings("voice"),
          },
          {
            id: "settings-notifications",
            label: "Notifications & sounds",
            description: "Configure desktop alerts, sound effects & test toast stacking",
            keywords: [
              "notifications",
              "notify",
              "toast",
              "sound",
              "alert",
              "bell",
              "test",
              "نوتیف",
              "نوتیفیکیشن",
              "اعلان",
              "صدای پیام",
            ],
            hint: "Settings",
            icon: "notifications",
            onSelect: () => openSettings("notifications"),
          },
          {
            id: "settings-privacy",
            label: "Privacy, Security & Password",
            description: "Change password, session security & local cache controls",
            keywords: [
              "privacy",
              "security",
              "password",
              "cache",
              "reset",
              "امنیت",
              "رمز",
              "حریم خصوصی",
            ],
            hint: "Settings",
            icon: "privacy",
            onSelect: () => openSettings("privacy"),
          },
          {
            id: "friends-hub",
            label: "Friends & Direct Messages",
            description: "View online friends, pending requests & private chats",
            keywords: ["friends", "dm", "home", "online", "دوستان", "پیام خصوصی", "خانه"],
            hint: "Home",
            icon: "friends",
            onSelect: () => selectHomeFriends("online"),
          },
          {
            id: "add-friend",
            label: "Add a Friend",
            description: "Send a friend request by username",
            keywords: ["add friend", "request", "invite", "افزودن دوست", "دوست جدید"],
            hint: "Friends",
            icon: "add-friend",
            onSelect: () => selectHomeFriends("add"),
          },
          {
            id: "create-join-server",
            label: "Create or Join a Server",
            description: "Start a new server or join with an invite code",
            keywords: ["create server", "join server", "new server", "ساخت سرور", "ورود به سرور"],
            hint: "Server",
            icon: "server",
            onSelect: () => setServerCreateJoinOpen(true),
          },
          ...(activeServer
            ? ([
                {
                  id: "server-settings",
                  label: `Server Settings — ${activeServer.name}`,
                  description: "Edit server name, icon, overview & members",
                  keywords: ["server settings", "manage server", "تنظیمات سرور", activeServer.name],
                  hint: activeServer.name,
                  icon: "settings",
                  onSelect: () => {
                    setServerSettingsTab("overview");
                    setServerSettingsOpen(true);
                  },
                },
                ...(activeServer.ownerId === user.id ? ([{
                  id: "server-roles",
                  label: `Roles & Permissions — ${activeServer.name}`,
                  description: "Configure server roles, colors & access permissions",
                  keywords: ["roles", "permissions", "owner", "نقش", "دسترسی", activeServer.name],
                  hint: activeServer.name,
                  icon: "roles",
                  onSelect: () => {
                    setServerSettingsTab("roles");
                    setServerSettingsOpen(true);
                  },
                }] satisfies CommandQuickAction[]) : []),
                ...(canCreateInvites
                  ? ([
                      {
                        id: "server-invite",
                        label: `Invite people to ${activeServer.name}`,
                        description: "Generate or copy a server invite link",
                        keywords: ["invite", "link", "code", "دعوت", "لینک دعوت"],
                        hint: activeServer.name,
                        icon: "invite",
                        onSelect: () => openServerInvites(activeServer),
                      },
                    ] satisfies CommandQuickAction[])
                  : []),
                ...(canManageChannels
                  ? ([
                      {
                        id: "create-channel",
                        label: `Create Channel in ${activeServer.name}`,
                        description: "Add a new text or voice channel",
                        keywords: ["create channel", "new channel", "text", "voice", "ساخت کانال", "کانال جدید"],
                        hint: activeServer.name,
                        icon: "channel",
                        onSelect: () => openCreateChannel("text", null),
                      },
                      {
                        id: "create-category",
                        label: `Create Category in ${activeServer.name}`,
                        description: "Group server channels under a new category",
                        keywords: ["create category", "new category", "گروه کانال", "دسته‌بندی"],
                        hint: activeServer.name,
                        icon: "category",
                        onSelect: () => {
                          setEditingCategory(null);
                          setCategoryModalOpen(true);
                        },
                      },
                    ] satisfies CommandQuickAction[])
                  : []),
              ] satisfies CommandQuickAction[])
            : []),
          ...(isVoiceConnected
            ? ([
                {
                  id: "voice-toggle-mute",
                  label: voice.isMuted ? "Unmute Microphone" : "Mute Microphone",
                  description: `Active in ${voice.activeChannel?.name ?? "voice"}`,
                  keywords: ["mute", "unmute", "mic", "میوت", "میکروفون"],
                  hint: "Voice",
                  icon: "mic",
                  onSelect: () => void voice.toggleMute(),
                },
                {
                  id: "voice-toggle-deafen",
                  label: voice.isDeafened ? "Undeafen Audio" : "Deafen Audio",
                  description: "Toggle incoming voice sound & microphone",
                  keywords: ["deafen", "undeafen", "audio", "دیفن", "قطع صدا"],
                  hint: "Voice",
                  icon: "voice",
                  onSelect: () => void voice.toggleDeafen(),
                },
                {
                  id: "voice-screen-share",
                  label: voice.isScreenSharing ? "Screen Share Options" : "Share Screen",
                  description: "Configure stream resolution, FPS & audio",
                  keywords: ["screen", "share", "stream", "live", "استریم", "اشتراک صفحه"],
                  hint: "Voice",
                  icon: "voice",
                  onSelect: () => setScreenShareModalOpen(true),
                },
                {
                  id: "voice-leave",
                  label: "Disconnect from Voice",
                  description: `Leave ${voice.activeChannel?.name ?? "current voice room"}`,
                  keywords: ["leave", "disconnect", "hangup", "خروج از ویس", "قطع تماس"],
                  hint: "Voice",
                  icon: "voice",
                  onSelect: () => handleLeaveVoiceChannel(),
                },
              ] satisfies CommandQuickAction[])
            : []),
        ] satisfies CommandQuickAction[]
      }
      onClose={closeHeaderPanel}
      onStartDm={(uid) => void handleStartDm(uid)}
      onSelectServer={(sid) => selectServer(sid)}
      onSelectChannel={(sid, cid) => selectChannel(cid, sid)}
      onJumpToMessage={(messageId) =>
        setJumpTarget({ messageId, nonce: Date.now() })
      }
    />
  );

  // Animated page transitions without remounting heavy views (chat history, live video)
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const headerTitleRef = useRef<HTMLDivElement | null>(null);
  const viewKey =
    baseViewMode === "home"
      ? `home:${homeView}:${homeView === "dm" ? (activeDmId ?? "") : friendsTab}`
      : `server:${activeServer?.id ?? ""}:${activeChannel?.id ?? ""}`;
  const firstViewRef = useRef(true);
  useEffect(() => {
    if (firstViewRef.current) {
      firstViewRef.current = false;
      return;
    }
    if (typeof window === "undefined") return;
    if (
      document.documentElement.dataset.motion === "reduced" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const easing = "cubic-bezier(0.22, 1, 0.36, 1)";
    viewportRef.current?.animate(
      [
        { opacity: 0, transform: "translateY(10px) scale(0.996)", filter: "blur(4px)" },
        { opacity: 1, transform: "none", filter: "blur(0)" },
      ],
      { duration: 340, easing }
    );
    headerTitleRef.current?.animate(
      [
        { opacity: 0, transform: "translateX(-8px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 280, easing }
    );
  }, [viewKey]);

  return (
    <div
      ref={workspaceRef}
      data-stage-maximized={isStageMaximized}
      className="siq-workspace relative flex h-dvh w-full overflow-hidden text-zinc-100 select-none"
    >
      {!isStageMaximized && <header className="studioTop" data-tauri-drag-region={desktopChrome ? "deep" : undefined}>
          <div className="studioLogo"><svg role="img" aria-label="siqord" viewBox="11 33 108 61" fill="currentColor"><path fillRule="evenodd" d="M21 34h28v10H24l-3 3v8h20l8 8v14l-8 10H12V77h25l3-3v-9H20l-8-8V44z"/><path fillRule="evenodd" d="M56 43l12-9v44l-12 9z"/><path fillRule="evenodd" d="M84 34h23l9 10v33l-9 10H84l-9-10V44zm4 11-3 4v23l3 4h15l3-4V49l-3-4z"/><path fillRule="evenodd" d="m102 68 16 16v9h-6L97 76z"/></svg></div>
          {renderHeaderSmartSearch()}
          <div className="studioTools">
           {renderNotificationBell()}
          </div>
         </header>}
      {/* Mobile Backdrop */}
      <AnimatePresence>
        {(mobileMenuOpen || mobileMembersOpen || musicOpen) && !isStageMaximized && (
          <motion.button
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            aria-label="Close sidebar"
            className={`fixed inset-0 z-30 bg-black/65 ${mobileMembersOpen || musicOpen ? "lg:hidden" : "md:hidden"}`}
            onClick={() => {
              if (musicOpen) closeMusic();
              setMobileMenuOpen(false);
              setMobileMembersOpen(false);
            }}
          />
        )}
      </AnimatePresence>

      {/* Workspace edge tabs and the sidebar they connect to */}
      <div
        className={`siq-workspace-navigation shrink-0 ${isStageMaximized ? "hidden" : "flex flex-col"}`}
        id="workspace-navigation"
        data-open={mobileMenuOpen}
      >
        <div className="flex min-h-0 flex-1">
        <ServerRail
          servers={servers}
          activeTab={viewMode}
          activeServerId={activeServer?.id ?? null}
          homeBadgeCount={homeBadgeCount}
          unreadServerIds={unreadServerIds}
          onSelectHome={() => selectHomeFriends(undefined, true)}
          onSelectServer={(id) => selectServer(id, undefined, true)}
          onOpenCreateJoin={() => {
            setMobileMenuOpen(false);
            setServerCreateJoinOpen(true);
          }}
          onOpenPlugins={() => {
            if (viewMode === "plugins") {
              setViewMode(prevViewModeRef.current);
            } else {
              prevViewModeRef.current = viewMode;
              closeHeaderPanel();
              setMusicOpen(false);
              setMobileMembersOpen(false);
              setViewMode("plugins");
            }
            setMobileMenuOpen(false);
          }}
          pluginsCount={installedPlugins.length}
          pluginActions={installedPlugins.map((plugin): RailPluginAction => {
            if (plugin.id === "siqotify") {
              return {
                id: plugin.id,
                label: "Siqotify",
                active: musicOpen && baseViewMode === "server",
                playing: Boolean(music.state?.current && !music.state.paused),
                icon: <span className="sqm-mark" aria-hidden="true" />,
                onSelect: () => {
                  if (baseViewMode !== "server") {
                    const targetServerId = activeServerId ?? servers[0]?.id;
                    if (!targetServerId) return;
                    selectServer(targetServerId, undefined, true);
                    setTimeout(() => openMusic(), 0);
                    return;
                  }
                  if (viewMode === "plugins") {
                    setViewMode("server");
                    openMusic();
                    return;
                  }
                  if (musicOpen) closeMusic();
                  else openMusic();
                },
              };
            }
            if (plugin.id === "game-activity") {
              return {
                id: plugin.id,
                label: gameActivityEnabled ? "Game Activity (On)" : "Game Activity (Off)",
                active: gameActivityEnabled,
                playing: Boolean(gameActivityEnabled && user.gameActivity),
                icon: <Gamepad2 className="h-[18px] w-[18px]" strokeWidth={2.1} />,
                onSelect: () => {
                  const next = !gameActivityEnabled;
                  setGameActivityEnabled(next);
                  writeGameActivityEnabled(next);
                  pushSystemNotification({
                    kind: "info",
                    title: next ? "Game Activity enabled" : "Game Activity hidden",
                    message: next
                      ? "Your active game will appear to others when detected."
                      : "Your current game status is now hidden.",
                  });
                },
              };
            }
            if (plugin.id === "remote-control") {
              return {
                id: plugin.id,
                label: rcAllowRequests ? "Remote Control (On)" : "Remote Control (Off)",
                active: rcAllowRequests,
                icon: <MousePointerClick className="h-[18px] w-[18px]" strokeWidth={2.1} />,
                onSelect: () => {
                  const next = !rcAllowRequests;
                  setRcAllowRequests(next);
                  pushSystemNotification({
                    kind: "info",
                    title: next ? "Remote control enabled" : "Remote control paused",
                    message: next
                      ? "Viewers can send you control requests while you share your screen."
                      : "Incoming remote control requests are automatically declined.",
                  });
                },
              };
            }
            const catalogEntry = pluginCatalogById.get(plugin.id);
            const runtime = catalogEntry?.runtime ?? plugin.runtime;
            if (runtime?.kind === "remote-iframe") {
              const isRunning = channelActivities.some((a) => a.gameId === plugin.id && a.serverId === activeServer?.id);
              return {
                id: plugin.id,
                label: runtime.shortLabel || plugin.name || plugin.id,
                active: activityVisible && activeRemoteSession?.pluginId === plugin.id,
                playing: isRunning,
                icon: <ActivityIcon runtime={runtime} size={24} />,
                onSelect: () => {
                  if (!activityVisible || activeRemoteSession.pluginId !== plugin.id) void openRemotePlugin(plugin.id);
                },
              };
            }
            return {
              id: plugin.id,
              label: plugin.name || plugin.id,
              icon: plugin.id === "cosmetics-pack" ? <Sparkles className="size-4" /> : <Puzzle className="size-4" strokeWidth={2.1} />,
              onSelect: () => {
                if (viewMode !== "plugins") {
                  prevViewModeRef.current = viewMode;
                  closeHeaderPanel();
                  setMusicOpen(false);
                  setMobileMembersOpen(false);
                  setViewMode("plugins");
                }
                setMobileMenuOpen(false);
              },
            };
          })}
          onCloseNavigation={() => setMobileMenuOpen(false)}
          onServerContextMenu={handleServerRailContextMenu}
          windowDrag={Boolean(desktopChrome)}
        />

        {/* Secondary Sidebar (stays mounted at full width underneath Plugins overlay — zero layout reflow) */}
        <aside className="siq-workspace-sidebar flex w-[252px] min-w-0 flex-col md:shrink-0">
          {baseViewMode === "home" ? (
            <>
              {/* Home header: title + new message */}
              <div className="flex h-12 shrink-0 items-center justify-between gap-2 pl-4 pr-2">
                <span className="text-[13px] font-semibold tracking-tight text-zinc-100">Home</span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => openSmartSearch("people")}
                    title="New message"
                    aria-label="New message"
                    className="siq-icon-btn siq-icon-btn-sm"
                  >
                    <SquarePen aria-hidden="true" className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Close sidebar"
                    className="siq-icon-btn siq-icon-btn-sm md:hidden"
                  >
                    <X className="size-4" />
                  </button>
                </div>
              </div>

              {/* Friends Nav + Direct Messages List */}
              <nav
                className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3"
                aria-label="Direct messages"
              >
                <AnimatedIconButton
                  icon={UsersIcon}
                  iconSize={15}
                  iconClassName="siq-nav-icon"
                  onClick={() => selectHomeFriends()}
                  data-selected={homeView === "friends"}
                  className="siq-nav-item w-full !py-2"
                >
                  {homeView === "friends" && (
                    <motion.span
                      layoutId="siq-nav-highlight"
                      className="siq-nav-highlight"
                      transition={{ type: "spring", stiffness: 520, damping: 42 }}
                    />
                  )}
                  <span>Friends</span>
                  {incomingRequestsCount > 0 && (
                    <span className="ml-auto studioUnread" role="img" aria-label="New friend requests" />
                  )}
                </AnimatedIconButton>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <span className="siq-section-label">
                      Direct messages
                    </span>
                  </div>

                  {dmConversations.length === 0 ? (
                    <div className="px-2 pt-1 pb-2">
                      <p className="text-[12px] leading-relaxed text-zinc-500">
                        No conversations yet.
                      </p>
                      <button
                        type="button"
                        onClick={() => openSmartSearch("people")}
                        className="siq-btn siq-btn-sm mt-2.5"
                      >
                        <SquarePen aria-hidden="true" className="size-3.5" />
                        New message
                      </button>
                    </div>
                  ) : (
                    <ul className="space-y-0.5">
                      {dmConversations.map((conv) => {
                        const livePeer =
                          members.find((m) => m.id === conv.peer.id) ?? conv.peer;
                        const isOnline = onlineMemberIds.has(livePeer.id);
                        const status = resolveDisplayStatus(
                          isOnline,
                          livePeer.presenceStatus
                        );
                        const voiceInfo = findMemberVoiceInfo(livePeer.id);
                        const dmCallActive =
                          (voiceOccupancy[`dm-${conv.id}`]?.length ?? 0) > 0;
                        const isSelected =
                          homeView === "dm" && activeDmId === conv.id;
                        const hasUnread = notifications.some(
                          (n) => !n.read && n.dmConversationId === conv.id
                        );

                        return (
                          <li key={conv.id}>
                            <button
                              type="button"
                              onClick={() => selectDmConversation(conv.id)}
                              onContextMenu={(e) =>
                                openMenu(e, [
                                  {
                                    type: "header",
                                    id: "dm-h",
                                    label: livePeer.displayName,
                                  },
                                  {
                                    type: "item",
                                    id: "dm-call",
                                    label: "Start Voice Call",
                                    icon: <Phone className="size-4" />,
                                    onSelect: () =>
                                      void handleStartDmCall(livePeer.id, false),
                                  },
                                  {
                                    type: "item",
                                    id: "dm-video",
                                    label: "Start Video Call",
                                    icon: <Video className="size-4" />,
                                    onSelect: () =>
                                      void handleStartDmCall(livePeer.id, true),
                                  },
                                  {
                                    type: "item",
                                    id: "dm-prof",
                                    label: "View Profile",
                                    icon: <User className="size-4" />,
                                    onSelect: () =>
                                      openUserCard(e, {
                                        id: livePeer.id,
                                        displayName: livePeer.displayName,
                                        username: livePeer.username,
                                        avatarColor: livePeer.avatarColor,
                                        avatarUrl: livePeer.avatarUrl,
                                        role: livePeer.role,
                                        online: isOnline,
                                      }),
                                  },
                                  { type: "divider", id: "dm-div" },
                                  {
                                    type: "item",
                                    id: "dm-delete",
                                    label: "Delete conversation",
                                    icon: <Trash2 className="size-4" />,
                                    danger: true,
                                    onSelect: () => void handleDeleteDm(conv),
                                  },
                                ])
                              }
                              data-selected={isSelected}
                              data-unread={hasUnread && !isSelected}
                              className="siq-nav-item w-full !gap-2.5 !px-2 !py-1.5"
                            >
                              {isSelected && (
                                <motion.span
                                  layoutId="siq-nav-highlight"
                                  className="siq-nav-highlight"
                                  transition={{ type: "spring", stiffness: 520, damping: 42 }}
                                />
                              )}
                              <Avatar
                                name={livePeer.displayName}
                                color={livePeer.avatarColor}
                                avatarUrl={livePeer.avatarUrl}
                                size="sm"
                                status={status}
                                ringClassName="ring-[#0E0F12]"
                              />
                              <div className="min-w-0 flex-1">
                                <p
                                  dir="auto"
                                  className={`truncate text-xs ${
                                    isSelected || hasUnread
                                      ? "font-semibold text-zinc-100"
                                      : "font-medium"
                                  }`}
                                >
                                  {livePeer.displayName}
                                </p>
                                <p className="flex items-center gap-1 truncate text-[10px] text-zinc-500">
                                  {dmCallActive ? (
                                    <span className="inline-flex items-center gap-1 text-green-400">
                                      <Phone className="h-2.5 w-2.5" />
                                      In call
                                    </span>
                                  ) : voiceInfo.isScreenSharing ? (
                                    <span className="inline-flex items-center gap-1 text-green-400">
                                      <Monitor className="h-2.5 w-2.5" />
                                      Sharing screen
                                    </span>
                                  ) : voiceInfo.channel ? (
                                    <span className="inline-flex items-center gap-1 text-green-400">
                                      <Volume2 className="h-2.5 w-2.5" />
                                      In voice
                                    </span>
                                  ) : livePeer.customActivity ? (
                                    <span
                                      dir="auto"
                                      className="inline-flex items-center gap-1 truncate text-zinc-400"
                                    >
                                      <Gamepad2 className="h-2.5 w-2.5 shrink-0 text-green-400" />
                                      <span className="truncate">
                                        {livePeer.customActivity}
                                      </span>
                                    </span>
                                  ) : conv.lastMessagePreview ? (
                                    <span dir="auto" className="truncate">
                                      {conv.lastMessagePreview}
                                    </span>
                                  ) : (
                                    <span>@{livePeer.username}</span>
                                  )}
                                </p>
                              </div>
                              {hasUnread && !isSelected && (
                                <span className="studioUnread" role="img" aria-label="Unread messages" />
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </nav>
            </>
          ) : (
            <>
              {/* Server Header + Optional Banner + Dropdown Menu */}
              <div ref={serverDropdownRef} className="relative shrink-0">
                {isCosmeticsInstalled && activeServer?.bannerUrl ? (
                  <div data-siq-effect="" className="group relative h-36 w-full overflow-hidden border-b border-white/[0.08]">
                    <button
                      type="button"
                      aria-expanded={serverDropdownOpen}
                      aria-label={`${activeServer.name} server menu`}
                      onClick={() => setServerDropdownOpen((v) => !v)}
                      className="absolute inset-0 z-0 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-emerald-400/60"
                    />
                    <CosmeticImage
                      url={activeServer.bannerUrl}
                      alt=""
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover transition-transform duration-300"
                    />
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/80 via-black/40 to-transparent" />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-black/50 to-transparent" />

                    <div className="pointer-events-none relative z-10 flex h-12 w-full items-center justify-between px-3.5 text-left">
                      <div className="flex min-w-0 items-center gap-2 pr-2">
                        <span
                          dir="auto"
                          className="truncate text-sm font-bold tracking-tight text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
                        >
                          {activeServer.name}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {canCreateInvites && (
                          <AnimatedIconButton
                            type="button"
                            icon={UserPlusIcon}
                            iconSize={15}
                            aria-label="Invite people"
                            title="Invite people"
                            onClick={() => {
                              setServerDropdownOpen(false);
                              openServerInvites(activeServer);
                            }}
                            className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-md text-white/90 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] transition-colors hover:bg-black/35 hover:text-white"
                          />
                        )}
                        <ChevronDown
                          className={`h-4 w-4 text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] transition-transform ${
                            serverDropdownOpen ? "rotate-180" : ""
                          }`}
                        />
                        <button
                          type="button"
                          aria-label="Close menu"
                          onClick={() => setMobileMenuOpen(false)}
                          className="pointer-events-auto rounded-lg p-1 text-white hover:bg-white/[0.1] md:hidden"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="siq-server-heading relative flex w-full items-center justify-between border-b border-white/[0.07] px-3.5 text-left transition-colors hover:bg-white/[0.03]">
                    <button
                      type="button"
                      aria-expanded={serverDropdownOpen}
                      aria-label={`${activeServer?.name ?? "siq"} server menu`}
                      onClick={() => setServerDropdownOpen((v) => !v)}
                      className="absolute inset-0 z-0 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-emerald-400/60"
                    />
                    <div className="pointer-events-none relative z-10 flex min-w-0 items-center gap-2 pr-2">
                      <span
                        dir="auto"
                        className="truncate text-sm font-bold tracking-tight text-zinc-100"
                      >
                        {activeServer?.name ?? "siq"}
                      </span>
                    </div>

                    <div className="pointer-events-none relative z-10 flex shrink-0 items-center gap-1">
                      {canCreateInvites && activeServer && (
                        <AnimatedIconButton
                          type="button"
                          icon={UserPlusIcon}
                          iconSize={15}
                          aria-label="Invite people"
                          title="Invite people"
                          onClick={() => {
                            setServerDropdownOpen(false);
                            openServerInvites(activeServer);
                          }}
                          className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
                        />
                      )}
                      <ChevronDown
                        className={`h-4 w-4 text-zinc-300 transition-transform ${
                          serverDropdownOpen ? "rotate-180" : ""
                        }`}
                      />
                      <button
                        type="button"
                        aria-label="Close menu"
                        onClick={() => setMobileMenuOpen(false)}
                        className="pointer-events-auto rounded-lg p-1 text-zinc-300 hover:bg-white/[0.1] md:hidden"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Server Dropdown Menu */}
                <AnimatePresence>
                  {serverDropdownOpen && activeServer && (
                    <motion.div
                      initial={{ opacity: 0, y: -8, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.98 }}
                      transition={{ type: "spring", stiffness: 520, damping: 34 }}
                      style={{ transformOrigin: "top center" }}
                      className="siq-float absolute inset-x-2 top-[52px] z-50 rounded-[var(--siq-r-lg)] p-1.5"
                    >
                      {canCreateInvites && (
                        <button
                          type="button"
                          onClick={() => {
                            setServerDropdownOpen(false);
                            openServerInvites(activeServer);
                          }}
                          className="siq-menu-item justify-between"
                        >
                          <span>Invite people</span>
                          <UserPlus className="h-3.5 w-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setServerDropdownOpen(false);
                          setServerSettingsTab("overview");
                          setServerSettingsOpen(true);
                        }}
                        className="siq-menu-item justify-between"
                      >
                        {/* Members without management rights only get a read-only view */}
                        <span>
                          {myServerPermissions.manageServer
                            ? "Server settings"
                            : "Server info"}
                        </span>
                        <Settings className="size-4 text-zinc-400" />
                      </button>

                      {activeServer.ownerId === user.id && (
                        <button
                          type="button"
                          onClick={() => {
                            setServerDropdownOpen(false);
                            setServerSettingsTab("roles");
                            setServerSettingsOpen(true);
                          }}
                          className="siq-menu-item justify-between"
                        >
                          <span>Roles &amp; permissions</span>
                          <Shield className="size-4 text-zinc-400" />
                        </button>
                      )}

                      {canManageChannels && (
                        <>
                          <div className="siq-menu-sep" />
                          <button
                            type="button"
                            onClick={() => {
                              setServerDropdownOpen(false);
                              openCreateChannel("text", null);
                            }}
                            className="siq-menu-item justify-between"
                          >
                            <span>Create Channel</span>
                            <Plus className="size-4 text-zinc-400" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setServerDropdownOpen(false);
                              setEditingCategory(null);
                              setCategoryModalOpen(true);
                            }}
                            className="siq-menu-item justify-between"
                          >
                            <span>Create Category</span>
                            <FolderPlus className="size-4 text-zinc-400" />
                          </button>
                        </>
                      )}

                      {activeServer.ownerId !== user.id && (
                        <>
                          <div className="siq-menu-sep" />
                          <button
                            type="button"
                            onClick={() => {
                              setServerDropdownOpen(false);
                              void handleLeaveServer(activeServer);
                            }}
                            data-danger="true" className="siq-menu-item justify-between"
                          >
                            <span>Leave Server</span>
                            <LogOut className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Collapsible Categorized Channel List */}
              <nav
                className="flex-1 space-y-5 overflow-y-auto px-2.5 py-3.5"
                aria-label="Server channels"
              >
                {/* Uncategorized top-level channels */}
                {uncategorizedChannels.length > 0 && (
                  <ul className="space-y-0.5">
                    {uncategorizedChannels.map((ch) => renderChannelItem(ch))}
                  </ul>
                )}

                {/* Categorized Channels */}
                {sortedCategories.map((cat) => {
                  const catChannels = accessibleServerChannels.filter(
                    (ch) => ch.categoryId === cat.id
                  );
                  const isCollapsed = Boolean(collapsedCategories[cat.id]);
                  const defaultCatType = /voice|صدا/i.test(cat.name) ? "voice" : "text";

                  return (
                    <div key={cat.id}>
                      <div
                        onContextMenu={(e) => handleCategoryContextMenu(e, cat)}
                        className="mb-1.5 flex items-center gap-1.5 px-1.5"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedCategories((prev) => ({
                              ...prev,
                              [cat.id]: !prev[cat.id],
                            }))
                          }
                          className="siq-section-label min-w-0 flex-1 text-left"
                        >
                          <ChevronDown
                            className={`h-3 w-3 shrink-0 transition-transform duration-300 ${
                              isCollapsed ? "-rotate-90" : ""
                            }`}
                          />
                          <span dir="auto" className="truncate">
                            {cat.name}
                          </span>
                          <span className="ml-1 h-px flex-1 bg-gradient-to-r from-white/[0.08] to-transparent" />
                        </button>

                        {canManageChannels && (
                          <button
                            type="button"
                            onClick={() => openCreateChannel(defaultCatType, cat.id)}
                            title={`Create channel in ${cat.name}`}
                            className="rounded p-0.5 text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <AnimatePresence initial={false}>
                        {!isCollapsed && (
                          <motion.ul
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                            className="space-y-0.5 overflow-hidden"
                          >
                            {catChannels.length === 0 ? (
                              <li className="px-2.5 py-1 text-[11px] text-zinc-600">
                                No channels yet
                              </li>
                            ) : (
                              catChannels.map((ch) => renderChannelItem(ch))
                            )}
                          </motion.ul>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </nav>
            </>
          )}

        </aside>
        </div>

          {/* Voice and profile controls remain anchored to the channel list. */}
          <motion.div className="studioDock"
            animate={{ opacity: isPluginsOpen ? 0 : 1 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            style={{ pointerEvents: isPluginsOpen ? "none" : "auto" }}
            aria-hidden={isPluginsOpen}
          >
          {!voice.activeChannel && <MobileInstall />}
          <div className="siq-dock-shell">
          <ChannelActivityDock
            userId={user.id}
            activities={channelActivities.filter((a) => (baseViewMode === "home" || a.serverId === activeServer?.id) &&
              !(activityVisible && a.gameId === activeRemoteSession?.pluginId && a.serverId === activeRemoteSession.serverId))}
            catalogById={pluginCatalogById}
            onOpenActivity={(activity) =>
              void openRemotePlugin(activity.gameId, {
                serverId: activity.serverId,
              })
            }
          />
          {isSiqotifyInstalled && baseViewMode === "server" && <MusicDock music={music} open={() => openMusic()} />}
          <AnimatePresence>
            {isVoiceConnected && voice.activeChannel && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="siq-voice-dock relative px-2.5 pb-2 pt-2"
              >
                <div className="flex items-center gap-2 py-0.5 pl-0.5">
                  <ConnectionStatusButton
                    open={headerPanel === "voice"}
                    onToggle={() => toggleHeaderPanel("voice")}
                  />

                  <button
                    type="button"
                    onClick={() => {
                      if (voice.activeChannel!.slug.startsWith("dm-")) {
                        selectDmConversation(voice.activeChannel!.id);
                      } else {
                        selectChannel(voice.activeChannel!.id);
                      }
                    }}
                    title="Go to voice channel"
                    className="min-w-0 flex-1 text-left"
                  >
                    <p
                      className={`text-[12px] font-semibold leading-tight ${
                        voice.connectionHealth === "offline" || voice.connectionHealth === "disconnected"
                          ? "text-rose-400"
                          : voice.connectionHealth === "connecting" ||
                              voice.connectionHealth === "reconnecting" ||
                              voice.connectionHealth === "unstable"
                            ? "text-amber-300"
                            : "text-green-400"
                      }`}
                    >
                      {voice.connectionHealth === "offline"
                        ? "No network"
                        : voice.connectionHealth === "reconnecting"
                          ? "Reconnecting…"
                          : voice.connectionHealth === "connecting"
                            ? "Connecting…"
                            : voice.connectionHealth === "unstable"
                              ? "Poor connection"
                              : voice.connectionHealth === "disconnected"
                                ? "Disconnected"
                                : "Voice connected"}
                    </p>
                    <p className="mt-0.5 flex min-w-0 items-center gap-1 text-[11.5px] leading-tight text-zinc-400">
                      <span dir="auto" className="truncate">
                        {voice.activeChannel.name}
                      </span>
                      <VoicePing />
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={handleLeaveVoiceChannel}
                    title="Disconnect"
                    aria-label="Disconnect from voice"
                    className="siq-icon-btn siq-icon-btn-sm !text-rose-400 hover:!bg-rose-500/15"
                  >
                    <PhoneOff aria-hidden="true" className="size-4" />
                  </button>
                </div>

                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => void voice.toggleCamera()}
                    title={voice.isCameraOn ? "Turn camera off" : "Turn camera on"}
                    aria-label={voice.isCameraOn ? "Turn camera off" : "Turn camera on"}
                    aria-pressed={voice.isCameraOn}
                    className="siq-voice-dock-button"
                  >
                    {voice.isCameraOn ? <Video className="size-4" /> : <VideoOff className="size-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setScreenShareModalOpen(true)}
                    title={voice.isScreenSharing ? "Stream settings" : "Share screen"}
                    aria-label={voice.isScreenSharing ? "Stream settings" : "Share screen"}
                    aria-pressed={voice.isScreenSharing}
                    className="siq-voice-dock-button relative"
                  >
                    <ScreenShare className="size-4" />
                    {voice.isScreenSharing && (
                      <span aria-hidden="true" className="absolute right-2 top-1.5 size-1.5 rounded-full bg-red-500" />
                    )}
                  </button>
                  <button
                    ref={soundboardBtnRef}
                    type="button"
                    onClick={() => {
                      if (soundboardHoverTimerRef.current) clearTimeout(soundboardHoverTimerRef.current);
                      setSoundboardHoverOpen(false);
                      setMobileMenuOpen(false);
                      if (!soundboardAddOpen) setSoundboardOpen((v) => !v);
                    }}
                    onMouseEnter={() => {
                      if (soundboardLeaveTimerRef.current) clearTimeout(soundboardLeaveTimerRef.current);
                      if (soundboardOpen) return;
                      soundboardHoverTimerRef.current = setTimeout(() => {
                        setSoundboardHoverOpen(true);
                      }, 160);
                    }}
                    onMouseLeave={() => {
                      if (soundboardHoverTimerRef.current) clearTimeout(soundboardHoverTimerRef.current);
                      soundboardLeaveTimerRef.current = setTimeout(() => {
                        setSoundboardHoverOpen(false);
                      }, 220);
                    }}
                    onContextMenu={openSoundboardDockContextMenu}
                    title={
                      appPrefs.soundboardMuted
                        ? "Soundboard (muted for you) · Right-click for volume"
                        : "Soundboard · Hover for quick sounds, right-click for mute/volume"
                    }
                    aria-label="Open Soundboard"
                    aria-pressed={soundboardOpen}
                    className="siq-voice-dock-button relative"
                  >
                    <AudioLines className="size-4" />
                    {appPrefs.soundboardMuted && (
                      <span
                        aria-hidden="true"
                        className="absolute right-2 top-1.5 size-1.5 rounded-full bg-rose-500"
                      />
                    )}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="siq-profile-dock">
            <ProfileDock
              user={user}
              onStatus={() => setStatusPickerOpen((v) => !v)}
              onSettings={() => openSettings("account")}
            />
          </div>
          </div>
          </motion.div>
      </div>

      {/* Main Content Area */}
      {desktopChrome && !isStageMaximized && (
        <>
          <div aria-hidden="true" className="siq-desktop-compact-drag" data-tauri-drag-region="deep" />
          {desktopChrome.controls}
        </>
      )}
      <div className="siq-workspace-content flex min-w-0 flex-1 flex-col">
        <div id="soundboard-host" />
        <div
          className={`siq-workspace-header ${isStageMaximized ? "hidden" : ""}`}
          data-tauri-drag-region={desktopChrome && !isStageMaximized ? "deep" : undefined}
        >
          {/* TOP BAR — Dynamic based on Home/Friends, Home/DM, or Server Channel */}
          {baseViewMode === "home" && homeView === "friends" ? (
            <header className="flex h-12 shrink-0 items-center justify-between gap-2 px-2.5 md:pl-5 md:pr-2.5">
              <div className="flex min-w-0 items-center gap-2 overflow-x-auto [scrollbar-width:none]">
                <button
                  type="button"
                  onClick={() => {
                    closeHeaderPanel();
                    setMobileMenuOpen(true);
                  }}
                  aria-label="Open navigation menu"
                  aria-expanded={mobileMenuOpen}
                  aria-controls="workspace-navigation"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/[0.06] active:bg-white/[0.1] md:hidden"
                >
                  <Menu className="h-4 w-4" />
                </button>

                <div ref={headerTitleRef} className="flex shrink-0 items-center gap-2.5 pr-2">
                  <span className="grid size-5 shrink-0 place-items-center text-zinc-400">
                    <Users className="h-4 w-4" />
                  </span>
                  <h1 className="text-[14px] font-semibold tracking-tight text-zinc-50">Friends</h1>
                </div>

                <span className="h-4 w-px shrink-0 bg-white/[0.1]" />

                <div className="flex shrink-0 items-center gap-1">
                  {(
                    [
                      { id: "online", label: "Online" },
                      { id: "all", label: "All" },
                      { id: "pending", label: "Pending" },
                    ] as const
                  ).map((t) => {
                    const isTabActive = friendsTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setFriendsTab(t.id)}
                        className={`relative inline-flex h-7 items-center gap-1.5 rounded-[var(--siq-r-sm)] px-2.5 text-[12.5px] font-medium transition-colors ${
                          isTabActive ? "text-zinc-50" : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {isTabActive && (
                          <motion.span
                            layoutId="friends-active-tab"
                            transition={{ type: "spring", stiffness: 440, damping: 32 }}
                            className="absolute inset-0 rounded-[var(--siq-r-sm)] bg-white/[0.08]"
                          />
                        )}
                        <span className="relative z-10">{t.label}</span>
                        {t.id === "pending" && incomingRequestsCount > 0 && (
                          <span className="relative z-10 studioUnread" role="img" aria-label="New friend requests" />
                        )}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setFriendsTab("add")}
                    className={`siq-btn siq-btn-sm ml-1.5 ${
                      friendsTab === "add"
                        ? "!bg-emerald-500/15 !text-emerald-300"
                        : "siq-btn-primary"
                    }`}
                  >
                    Add Friend
                  </button>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {renderHeaderReconnect()}
                {renderDesktopDownload()}

              </div>
            </header>
          ) : baseViewMode === "home" && homeView === "dm" && activeDm && activeDmPeer ? (
            <header className="flex h-12 shrink-0 items-center justify-between gap-2 px-2.5 md:pl-5 md:pr-2.5">
              <div className="flex min-w-0 items-center gap-1.5 md:gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    closeHeaderPanel();
                    setMobileMenuOpen(true);
                  }}
                  aria-label="Open navigation menu"
                  aria-expanded={mobileMenuOpen}
                  aria-controls="workspace-navigation"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/[0.06] active:bg-white/[0.1] md:hidden"
                >
                  <Menu className="h-4 w-4" />
                </button>

                <div ref={headerTitleRef} className="flex min-w-0 items-center gap-2.5">
                  <Avatar
                    name={activeDmPeer.displayName}
                    color={activeDmPeer.avatarColor}
                    avatarUrl={activeDmPeer.avatarUrl}
                    size="sm"
                    status={resolveDisplayStatus(
                      onlineMemberIds.has(activeDmPeer.id),
                      activeDmPeer.presenceStatus
                    )}
                    ringClassName="ring-[#141519]"
                  />
                  <div className="min-w-0 leading-tight">
                    <h1 dir="auto" className="truncate text-[14px] font-semibold tracking-tight text-zinc-50">
                      {activeDmPeer.displayName}
                    </h1>
                    <span className="hidden truncate text-[11px] text-zinc-500 sm:block">
                      @{activeDmPeer.username}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1 md:gap-1.5">
                {inThisDmCall ? (
                  <span
                    title="You're in this call"
                    className="siq-chip !h-7 !bg-green-500/12 !text-green-400"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-green-400" />
                    <span className="hidden sm:inline">In call</span>
                  </span>
                ) : (
                  <AnimatedIconButton
                    icon={PhoneIcon}
                    iconSize={16}
                    onClick={() => void handleStartDmCall(activeDmPeer.id, false)}
                    title="Start voice call"
                    aria-label="Start voice call"
                    className="siq-icon-btn"
                  />
                )}
                <button
                  type="button"
                  onClick={() =>
                    inThisDmCall
                      ? void voice.toggleCamera()
                      : void handleStartDmCall(activeDmPeer.id, true)
                  }
                  title={
                    inThisDmCall
                      ? voice.isCameraOn
                        ? "Turn camera off"
                        : "Turn camera on"
                      : "Start video call"
                  }
                  aria-label={
                    inThisDmCall
                      ? voice.isCameraOn
                        ? "Turn camera off"
                        : "Turn camera on"
                      : "Start video call"
                  }
                  aria-pressed={inThisDmCall ? voice.isCameraOn : undefined}
                  className={`siq-icon-btn ${
                    inThisDmCall && voice.isCameraOn ? "!text-emerald-300" : ""
                  }`}
                >
                  <Video className="h-4 w-4" />
                </button>

                <ChannelHeaderTools
                  open={headerPanel === "pins"}
                  onToggle={() => toggleHeaderPanel("pins")}
                  onClose={closeHeaderPanel}
                  channelId={activeDm.id}
                  channelName={activeDmPeer.displayName}
                  apiBasePath={`/api/dms/${activeDm.id}/messages`}
                  currentUser={user}
                  members={members}
                  onJumpToMessage={(messageId) =>
                    setJumpTarget({ messageId, nonce: Date.now() })
                  }
                  onMessageUnpinned={(messageId) =>
                    setUnpinnedEvent({ messageId, nonce: Date.now() })
                  }
                />

                <button
                  type="button"
                  onClick={() => setShowDmProfileSidebar((v) => !v)}
                  title={showDmProfileSidebar ? "Hide User Profile" : "Show User Profile"}
                  aria-label="Toggle user profile sidebar"
                  aria-pressed={showDmProfileSidebar}
                  className="siq-icon-btn !hidden lg:!inline-flex"
                >
                  <PanelRight className="h-4 w-4" />
                </button>

                {renderHeaderReconnect()}
                {renderDesktopDownload()}

              </div>
            </header>
          ) : (
            <header className="flex h-12 shrink-0 items-center justify-between gap-2 px-2.5 md:pl-5 md:pr-2.5">
              <div className="flex min-w-0 items-center gap-1.5 md:gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    closeHeaderPanel();
                    setMobileMenuOpen(true);
                  }}
                  aria-label="Open channels menu"
                  aria-expanded={mobileMenuOpen}
                  aria-controls="workspace-navigation"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/[0.06] active:bg-white/[0.1] md:hidden"
                >
                  <Menu className="h-4 w-4" />
                </button>

                {activeChannel && (
                  <div ref={headerTitleRef} className="flex min-w-0 items-center gap-2.5">
                    <span className="grid size-5 shrink-0 place-items-center text-zinc-400">
                      {activeChannel.type === "text" ? (
                        <Hash className="size-[18px]" />
                      ) : (
                        <Volume2 className="size-[18px]" />
                      )}
                    </span>
                    <h1 dir="auto" className="truncate text-[14px] font-semibold tracking-tight text-zinc-50">
                      {activeChannel.name}
                    </h1>
                    {activeChannel.type === "voice" && voice.activeChannel?.id === activeChannel.id && voiceRoomCreatedAt[activeChannel.slug] && (
                      <span className="studioDuration"><VoiceElapsedTimer startedAtMs={voiceRoomCreatedAt[activeChannel.slug]} /></span>
                    )}
                    {activeChannel.isPrivate && (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                        <Lock className="h-2.5 w-2.5" />
                        Private
                      </span>
                    )}
                    {activeChannel.description && (
                      <span
                        dir="auto"
                        className="hidden truncate border-l border-white/[0.08] pl-3 text-xs text-zinc-500 sm:inline"
                      >
                        {activeChannel.description}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1 md:gap-2">
                {activeChannel && activeChannel.type === "text" && (
                  <ChannelHeaderTools
                    open={headerPanel === "pins"}
                    onToggle={() => toggleHeaderPanel("pins")}
                    onClose={closeHeaderPanel}
                    channelId={activeChannel.id}
                    channelName={activeChannel.name}
                    canManageMessages={myServerPermissions.manageMessages}
                    currentUser={user}
                    members={members}
                    onJumpToMessage={(messageId) =>
                      setJumpTarget({ messageId, nonce: Date.now() })
                    }
                    onMessageUnpinned={(messageId) =>
                      setUnpinnedEvent({ messageId, nonce: Date.now() })
                    }
                  />
                )}

                {renderHeaderReconnect()}
                {renderDesktopDownload()}


                {activeChannel && channelGames.length > 0 && (
                  <>
                    <button type="button" className="siq-icon-btn" title="Server games" aria-label="Server games"
                      data-header-trigger="activities" aria-expanded={headerPanel === "activities"}
                      aria-controls="workspace-header-activities" onClick={() => toggleHeaderPanel("activities")}>
                      <Gamepad2 size={19} />
                    </button>
                    {headerPanel === "activities" && (
                      <HeaderPanel kind="activities" label="Server games" style={{ width: "min(320px, calc(100vw - 24px))" }}>
                        <div className="overflow-y-auto p-2">
                          <h2 className="px-2 py-2 text-sm font-bold">Server games</h2>
                          {channelGames.map((game) => {
                            const tableCount = channelActivities.filter(a => a.serverId === activeServer?.id && a.gameId === game.id).length;
                            const action = !isPluginInstalled(game.id) ? "Install & play" : tableCount ? "Open" : "Play";
                            return (
                              <button key={game.id} type="button" className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-[var(--siq-fill-2)]"
                                onClick={() => { closeHeaderPanel(); void openRemotePlugin(game.id); }}>
                                <ActivityIcon runtime={game.runtime} size={44} />
                                <span className="min-w-0 flex-1">
                                  <strong className="block truncate text-sm">{game.name}</strong>
                                  <span className="block truncate text-xs text-zinc-400">
                                    {tableCount ? tableCount + (tableCount === 1 ? " table" : " tables") : activeServer?.name}
                                  </span>
                                </span>
                                <span className="siq-cta rounded-lg px-3 py-2 text-xs font-bold">{action}</span>
                              </button>
                            );
                          })}
                        </div>
                      </HeaderPanel>
                    )}
                  </>
                )}
                {voiceChat && (
                  <button type="button" className="siq-icon-btn" title="Channel chat" aria-label="Channel chat"
                    aria-pressed={chatOpen} aria-controls="voice-channel-chat" onClick={toggleChat}>
                    <MessageSquare size={17} />
                  </button>
                )}
                <button type="button" className="siq-icon-btn !hidden lg:!flex" aria-label="Members"
                  title={showMembersRail && !musicOpen ? "Hide members" : "Show members"}
                  aria-pressed={showMembersRail && !musicOpen}
                  onClick={() => {
                    closeHeaderPanel();
                    if (musicOpen) closeMusic();
                    setChatId(null);
                    if (activityVisible) setActivityMembers(musicOpen || !showMembersRail);
                    else updateAppPrefs({ showMembersSidebar: musicOpen || !showMembersRail });
                  }}>
                  <Users size={17} />
                </button>
                {showMembersRail && !musicOpen && (
                  <button type="button" aria-label="Show server members" aria-controls="server-members" aria-expanded={mobileMembersOpen} onClick={() => { closeHeaderPanel(); setMobileMembersOpen((open) => !open); }} className="siq-icon-btn lg:!hidden">
                    <Users className="size-4" />
                  </button>
                )}

              </div>
            </header>
          )}
        </div>

        {(platform === "mobile" || platform === "installed") && voice.activeChannel && !isStageMaximized && (
          <div className="siq-call-bar" role="group" aria-label="Voice controls">
            <span dir="auto">{voice.activeChannel.name}</span>
            <button type="button" aria-label={voice.isMuted ? "Unmute" : "Mute"}
              aria-pressed={voice.isMuted} onClick={() => void voice.toggleMute()}>
              {voice.isMuted ? <MicOff size={19} /> : <Mic size={19} />}
            </button>
            <button type="button" aria-label={voice.isDeafened ? "Undeafen" : "Deafen"}
              aria-pressed={voice.isDeafened} onClick={() => void voice.toggleDeafen()}>
              {voice.isDeafened ? <HeadphoneOff size={19} /> : <Headphones size={19} />}
            </button>
            <button type="button" aria-label="Disconnect" onClick={handleLeaveVoiceChannel}>
              <PhoneOff size={19} />
            </button>
          </div>
        )}
        {/* MAIN VIEWPORT */}
        <AnimatePresence initial={false}>
        {(() => {
          if (isSiqotifyInstalled || viewMode !== "server" || isStageMaximized) return null;
          const targetChannel =
            (voice.activeChannel?.serverId ? voice.activeChannel : null) ??
            (activeChannel?.type === "voice" ? activeChannel : null);
          if (!targetChannel || dismissedMusicBannerSlug === targetChannel.slug) return null;
          const summary = music.summaries[targetChannel.slug];
          const song = summary?.current;
          if (!song) return null;

          return (
            <motion.div
              key={`music-banner-${targetChannel.slug}`}
              role="status"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="shrink-0 overflow-hidden"
            >
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/[0.08] bg-[var(--siq-raised)] px-4 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid size-6 shrink-0 place-items-center rounded-md bg-emerald-500/15 text-emerald-400">
                  <Music className="size-3.5" />
                </span>
                <div className="min-w-0">
                  <span className="font-semibold text-zinc-100">
                    Music is playing in #{targetChannel.name}
                  </span>
                  <span dir="auto" className="ml-2 truncate text-zinc-400">
                    {song.title} · {song.artist}
                  </span>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={installingSiqotify}
                  onClick={() => {
                    if (installingSiqotify) return;
                    setInstallingSiqotify(true);
                    void installPlugin("siqotify")
                      .then(() => {
                        pushSystemNotification({
                          kind: "success",
                          title: "Siqotify Installed",
                          message: "Opening channel music player…",
                        });
                        setTimeout(() => {
                          setMusicPreview(targetChannel);
                          setMusicOpen(true);
                        }, 60);
                      })
                      .catch((err) => {
                        pushSystemNotification({
                          kind: "error",
                          title: "Install Failed",
                          message: err instanceof Error ? err.message : "Could not install Siqotify.",
                        });
                      })
                      .finally(() => setInstallingSiqotify(false));
                  }}
                  className="siq-cta inline-flex h-7 items-center gap-1.5 rounded-[var(--siq-r-sm)] px-3 text-[11.5px] font-semibold disabled:opacity-50"
                >
                  <Download className="size-3" />
                  {installingSiqotify ? "Installing…" : "Install Siqotify"}
                </button>
                <button
                  type="button"
                  aria-label="Dismiss music notice"
                  onClick={() => setDismissedMusicBannerSlug(targetChannel.slug)}
                  className="siq-icon-btn siq-icon-btn-sm"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            </div>
            </motion.div>
          );
        })()}
        </AnimatePresence>
        <div ref={viewportRef} className="flex min-h-0 min-w-0 flex-1 select-text">
          {activityVisible && (() => {
            const installedEntry = installedPlugins.find((p) => p.id === activeRemoteSession.pluginId);
            const catalogEntry = pluginCatalogById.get(activeRemoteSession.pluginId);
            const runtime = catalogEntry?.runtime ?? installedEntry?.runtime;
            if (!runtime || runtime.kind !== "remote-iframe") return null;
            return (
              <RemotePluginHost
                key={activeRemoteSession.pluginId + "/" + activeRemoteSession.serverId}
                onChange={refreshActivities}
                pluginId={activeRemoteSession.pluginId}
                pluginName={catalogEntry?.name || installedEntry?.name || activeRemoteSession.pluginId}
                runtime={runtime}
                channelId={activeRemoteSession.channelId}
                channelName={activeRemoteSession.channelName}
                serverId={activeRemoteSession.serverId}
                serverName={activeServer?.name ?? ""}
                user={user}
                onClose={() => setActiveRemoteSession(null)}
                onNotify={(title, message) =>
                  pushSystemNotification({ kind: "info", title, message })
                }
              />
            );
          })()}
          {activityVisible ? null : baseViewMode === "home" && homeView === "friends" ? (
            <>
              <FriendsHubView
                currentUser={user}
                friends={friends}
                allMembers={members}
                onlineMemberIds={onlineMemberIds}
                activeTab={friendsTab}
                getUserVoiceActivity={(uid) => {
                  const vi = findMemberVoiceInfo(uid);
                  return {
                    inVoice: Boolean(vi.channel),
                    channelName: vi.channel?.name,
                    isScreenSharing: vi.isScreenSharing,
                  };
                }}
                onFriendsChanged={() => void syncPresence()}
                onStartDm={(uid) => void handleStartDm(uid)}
                onStartDmCall={(uid, withVideo) => void handleStartDmCall(uid, withVideo)}
                onOpenUserProfile={openEnrichedProfilePopover}
              />
              <ActiveNowRail
                friends={friends}
                servers={servers}
                members={members}
                onlineMemberIds={onlineMemberIds}
                voiceOccupancy={voiceOccupancy}
                onJoinVoice={(serverId, ch) => {
                  selectChannel(ch.id, serverId);
                  handleJoinVoiceChannel(ch);
                }}
                onWatchStream={(serverId, ch, streamerId) =>
                  handleWatchUserStream(streamerId, ch.id, serverId)
                }
                onStartDm={(uid) => void handleStartDm(uid)}
              />
            </>
          ) : viewMode === "home" && homeView === "dm" && activeDm ? (
            <DmConversationView
              conversation={activeDm}
              currentUser={user}
              members={members}
              servers={servers}
              onlineMemberIds={onlineMemberIds}
              voiceOccupancy={voiceOccupancy}
              blobReady={capabilities.blobReady}
              showProfileSidebar={showDmProfileSidebar && !isStageMaximized}
              isStageMaximized={isStageMaximized}
              onToggleMaximize={() => setIsStageMaximized((v) => !v)}
              density={appPrefs.messageDensity}
              textScale={appPrefs.textScale}
              jumpTarget={jumpTarget}
              unpinnedEvent={unpinnedEvent}
              onStartCall={(withVideo) =>
                void handleStartDmCall(activeDm.peer.id, withVideo)
              }
              onLeaveCall={handleLeaveVoiceChannel}
              onOpenScreenShareModal={() => setScreenShareModalOpen(true)}
              onOpenUserProfile={openEnrichedProfilePopover}
              onSelectServer={(sid) => selectServer(sid)}
              onMessagesSeen={handleMessagesSeen}
            />
          ) : activeChannel ? (
            activeChannel.type === "text" ? (
              renderMessages(activeChannel)
            ) : (
              <VoiceStage
                channel={activeChannel}
                currentUser={user}
                members={members}
                livekitReady={capabilities.livekitReady}
                previewOccupants={voiceOccupancy[activeChannel.slug] ?? []}
                isStageMaximized={isStageMaximized}
                onToggleMaximize={() => setIsStageMaximized((v) => !v)}
                onOpenScreenShareModal={() => setScreenShareModalOpen(true)}
                onOpenVoiceSettings={() => openSettings("voice")}
                onOpenUserProfile={openEnrichedProfilePopover}
                onJoinVoiceChannel={(ch, watchIdentity) =>
                  handleJoinVoiceChannel(ch, watchIdentity)
                }
                onLeaveVoiceChannel={handleLeaveVoiceChannel}
                onParticipantDrag={(event, p) => startVoiceOccupantDrag(event, activeChannel, p)}
                suppressClick={() => suppressNextVoiceUserClickRef.current}
                onParticipantMenu={(event, p) => handleUserContextMenu(event, {
                  id: p.identity, displayName: p.name, avatarUrl: p.avatarUrl,
                  avatarColor: p.avatarColor, role: p.role, username: p.username,
                }, { voiceRoomSlug: activeChannel.slug, allowVolumeControl: true })}
                onInvite={activeServer && canCreateInvites ? () => openServerInvites(activeServer) : undefined}
                onChat={toggleChat}
                previews={callPreviews}
                togglePreviews={() => setCallPreviews(v => !v)}
                remoteControlInstalled={isRemoteControlInstalled}
              />
            )
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
              <p className="text-sm text-zinc-400">
                {activeServer
                  ? "No accessible channels in this server yet."
                  : "Create or join a server to get started."}
              </p>
              {activeServer && canManageChannels ? (
                <button
                  type="button"
                  onClick={() => openCreateChannel("text")}
                  className="mt-3 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950"
                >
                  Create your first channel
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setServerCreateJoinOpen(true)}
                  className="mt-3 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950"
                >
                  Create or Join Server
                </button>
              )}
            </div>
          )}

          <AnimatePresence mode="wait" initial={false}>
            {isSiqotifyInstalled && musicOpen && baseViewMode === "server" && !isStageMaximized ? (
              <MusicPanel
                key="siq-music"
                music={music}
                open
                close={closeMusic}
                userId={user.id}
                preview={musicPreview}
                join={(ch) => handleJoinVoiceChannel(ch)}
              />
            ) : chatOpen && activeChannel ? (
              <motion.aside id="voice-channel-chat" key={"chat-" + activeChannel.id}
                aria-label="Voice channel chat" className="studioChannelChat"
                initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 18 }} transition={{ duration: 0.16 }}>
                <div className="studioChatHead">
                  <MessageSquare size={16} /><strong className="min-w-0 flex-1 truncate">{activeChannel.name}</strong>
                  <ChannelHeaderTools
                    open={headerPanel === "pins"}
                    onToggle={() => toggleHeaderPanel("pins")}
                    onClose={closeHeaderPanel}
                    channelId={activeChannel.id}
                    channelName={activeChannel.name}
                    canManageMessages={myServerPermissions.manageMessages}
                    currentUser={user}
                    members={members}
                    onJumpToMessage={(messageId) => setJumpTarget({ messageId, nonce: Date.now() })}
                    onMessageUnpinned={(messageId) => setUnpinnedEvent({ messageId, nonce: Date.now() })}
                  />
                  <button className="siq-icon-btn" onClick={toggleChat} aria-label="Close channel chat"><X size={16}/></button>
                </div>
                {renderMessages(activeChannel)}
              </motion.aside>
            ) : showMembersRail ? (
              <motion.aside
                key="server-members"
                id="server-members"
                data-open={mobileMembersOpen}
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 18 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="siq-members-rail hidden w-60 shrink-0 flex-col p-3 select-none lg:flex"
              >
              <div className="mb-3 flex h-7 items-center justify-between pl-2">
                <div className="flex items-center gap-2 text-[12.5px] font-semibold text-zinc-300">
                  <span>Members</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="siq-chip tabular-nums">
                    <span className="size-1.5 rounded-full bg-green-400" />
                    {onlineServerMembers.length}/{activeServerMembers.length}
                  </span>
                  <button type="button" aria-label="Close members" onClick={() => setMobileMembersOpen(false)} className="rounded-lg p-1.5 text-zinc-400 lg:hidden"><X className="size-4" /></button>
                </div>
              </div>

              <div data-member-scroll className="flex-1 space-y-5 overflow-y-auto">
                <div>
                  <p className="siq-section-label mb-1.5 !cursor-default">
                    Online — {onlineServerMembers.length}
                  </p>
                  <MemberList members={onlineServerMembers}>
                    {(member, memberIndex, row) => {
                      const voiceInfo = findMemberVoiceInfo(member.id);
                      const topRole = activeServer
                        ? getMemberRolesInServer(activeServer, member.id)[0]
                        : undefined;
                      return (
                        <motion.li
                          key={member.id}
                          {...row}
                          initial={row.style ? false : { opacity: 0, x: 8 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: Math.min(memberIndex, 12) * 0.025, type: "spring", stiffness: 380, damping: 30 }}
                        >
                          <button
                            type="button"
                            data-popover-trigger="user-profile"
                            onClick={(e) =>
                              openUserCard(e, {
                                id: member.id,
                                displayName: member.displayName,
                                username: member.username,
                                avatarColor: member.avatarColor,
                                avatarUrl: member.avatarUrl,
                                role: member.role,
                                online: true,
                              })
                            }
                            onContextMenu={(e) =>
                              handleUserContextMenu(e, {
                                id: member.id,
                                displayName: member.displayName,
                                username: member.username,
                                avatarColor: member.avatarColor,
                                avatarUrl: member.avatarUrl,
                                role: member.role,
                              })
                            }
                            data-siq-effect=""
                            className={`siq-press group/member relative flex min-h-[48px] w-full items-center gap-2.5 rounded-[var(--siq-r-sm)] px-2.5 py-2 text-left text-xs hover:bg-white/[0.045] ${
                              isCosmeticsInstalled && (member.profileStyle?.nameplate || member.profileStyle?.profileEffect)
                                ? "siq-on-dark-cosmetic"
                                : ""
                            }`}
                          >
                            {isCosmeticsInstalled && (member.profileStyle?.nameplate || member.profileStyle?.profileEffect) && (
                              <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-[var(--siq-r-sm)]">
                                <NameplateLayer
                                  nameplate={
                                    member.profileStyle?.nameplate ?? member.profileStyle?.profileEffect
                                  }
                                />
                              </span>
                            )}
                            <span className="relative z-[1] inline-flex shrink-0 items-center justify-center leading-none">
                              <Avatar
                                name={member.displayName}
                                color={member.avatarColor}
                                avatarUrl={member.avatarUrl}
                                size="md"
                                status={resolveDisplayStatus(true, member.presenceStatus)}
                                decoration={isCosmeticsInstalled ? member.profileStyle?.avatarDecoration : null}
                              />
                            </span>
                            <div className="relative z-[1] min-w-0 flex-1">
                              <p
                                dir="auto"
                                style={topRole ? { color: topRole.color } : undefined}
                                className="flex items-center gap-1 font-medium text-zinc-200"
                              >
                                <span className="truncate">
                                  <StyledDisplayName
                                    name={member.displayName}
                                    styleConfig={isCosmeticsInstalled ? member.profileStyle?.displayNameStyle : null}
                                    fallbackColor={topRole?.color}
                                  />
                                </span>
                                {activeServer?.ownerId === member.id && (
                                  <Crown
                                    aria-label="Server Owner"
                                    className="h-3.5 w-3.5 shrink-0 fill-amber-400/25 text-amber-400"
                                  />
                                )}
                              </p>
                              <div className="min-w-0 truncate text-[11px] text-zinc-500">
                                {member.gameActivity ? (
                                  <GameActivityBadge activity={member.gameActivity} variant="compact" />
                                ) : member.customActivity ? (
                                  member.customActivity
                                ) : topRole ? (
                                  topRole.name
                                ) : (
                                  `@${member.username}`
                                )}
                              </div>
                            </div>
                            {voiceInfo.isScreenSharing ? (
                              <span className="siq-chip siq-chip-live relative z-[1] !h-[18px] !px-1.5 !text-[9px]">
                                <span className="h-1 w-1 rounded-full bg-white" />
                                LIVE
                              </span>
                            ) : voiceInfo.channel ? (
                              <Volume2 className="relative z-[1] h-3.5 w-3.5 shrink-0 text-green-400" />
                            ) : null}
                          </button>
                        </motion.li>
                      );
                    }}
                  </MemberList>
                </div>

                {offlineServerMembers.length > 0 && (
                  <div>
                    <p className="siq-section-label mb-1.5 !cursor-default">
                      Offline — {offlineServerMembers.length}
                    </p>
                    <MemberList members={offlineServerMembers} precedingCount={onlineServerMembers.length}>
                      {(member, _index, row) => {
                        const topRole = activeServer
                          ? getMemberRolesInServer(activeServer, member.id)[0]
                          : undefined;
                        return (
                          <li key={member.id} {...row}>
                            <button
                              type="button"
                              data-popover-trigger="user-profile"
                              onClick={(e) =>
                                openUserCard(e, {
                                  id: member.id,
                                  displayName: member.displayName,
                                  username: member.username,
                                  avatarColor: member.avatarColor,
                                  avatarUrl: member.avatarUrl,
                                  role: member.role,
                                  online: false,
                                })
                              }
                              onContextMenu={(e) =>
                                handleUserContextMenu(e, {
                                  id: member.id,
                                  displayName: member.displayName,
                                  username: member.username,
                                  avatarColor: member.avatarColor,
                                  avatarUrl: member.avatarUrl,
                                  role: member.role,
                                })
                              }
                              data-siq-effect=""
                              className={`siq-press relative flex min-h-[48px] w-full items-center gap-2.5 rounded-[var(--siq-r-sm)] px-2.5 py-2 text-left text-xs opacity-50 grayscale-[0.4] hover:bg-white/[0.04] hover:opacity-90 hover:grayscale-0 ${
                                isCosmeticsInstalled && (member.profileStyle?.nameplate || member.profileStyle?.profileEffect)
                                  ? "siq-on-dark-cosmetic"
                                  : ""
                              }`}
                            >
                              {isCosmeticsInstalled && (member.profileStyle?.nameplate || member.profileStyle?.profileEffect) && (
                                <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-[var(--siq-r-sm)]">
                                  <NameplateLayer
                                    nameplate={
                                      member.profileStyle?.nameplate ?? member.profileStyle?.profileEffect
                                    }
                                  />
                                </span>
                              )}
                              <span className="relative z-[1] inline-flex shrink-0 items-center justify-center leading-none">
                                <Avatar
                                  name={member.displayName}
                                  color={member.avatarColor}
                                  avatarUrl={member.avatarUrl}
                                  size="md"
                                  online={false}
                                  decoration={isCosmeticsInstalled ? member.profileStyle?.avatarDecoration : null}
                                />
                              </span>
                              <div className="relative z-[1] min-w-0 flex-1">
                                <p dir="auto" className="flex items-center gap-1 font-medium text-zinc-300">
                                  <span className="truncate">
                                    <StyledDisplayName
                                      name={member.displayName}
                                      styleConfig={isCosmeticsInstalled ? member.profileStyle?.displayNameStyle : null}
                                      fallbackColor={topRole?.color}
                                    />
                                  </span>
                                  {activeServer?.ownerId === member.id && (
                                    <Crown
                                      aria-label="Server Owner"
                                      className="h-3.5 w-3.5 shrink-0 fill-amber-400/25 text-amber-400"
                                    />
                                  )}
                                </p>
                                <p className="truncate text-[11px] text-zinc-500">
                                  {topRole ? topRole.name : `@${member.username}`}
                                </p>
                              </div>
                            </button>
                          </li>
                        );
                      }}
                    </MemberList>
                  </div>
                )}
              </div>
              </motion.aside>
            ) : null}
          </AnimatePresence>
        </div>
      </div>

      {/* Plugins Hub — Full-width smooth directional overlay to the right of ServerRail (zero reflow underneath) */}
      <AnimatePresence initial={false}>
        {isPluginsOpen && (
          <motion.div
            key="plugins-hub-overlay" data-studio-plugins=""
            initial={{ opacity: 0, x: -28 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -28 }}
            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
            style={{
              marginBlock: "var(--siq-shell-gap)",
              marginRight: "var(--siq-shell-gap)",
              borderRadius: "var(--workspace-radius)",
              background: "var(--siq-content-bg, var(--siq-content))",
            }}
            className="absolute inset-y-0 right-0 left-0 z-[25] flex flex-col overflow-hidden shadow-[0_24px_64px_rgba(0,0,0,0.45)] md:left-[var(--workspace-tab-width)]"
          >
            <div
              className="siq-workspace-header"
              data-tauri-drag-region={desktopChrome ? "deep" : undefined}
            >
              <header className="flex h-12 shrink-0 items-center justify-between gap-2 px-2.5 md:pl-5 md:pr-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      closeHeaderPanel();
                      setMobileMenuOpen(true);
                    }}
                    aria-label="Open navigation menu"
                    aria-expanded={mobileMenuOpen}
                    aria-controls="workspace-navigation"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/[0.06] active:bg-white/[0.1] md:hidden"
                  >
                    <Menu className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={closePluginsHub}
                    title="Back"
                    aria-label="Back"
                    className="siq-icon-btn"
                  >
                    <ArrowLeft aria-hidden="true" className="size-4" />
                  </button>
                  <div className="flex shrink-0 items-center gap-2.5 pr-2">
                    <span className="grid size-5 shrink-0 place-items-center text-emerald-400">
                      <Puzzle className="h-4 w-4" />
                    </span>
                    <h1 className="text-[14px] font-semibold tracking-tight text-zinc-50">Plugins</h1>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {renderHeaderReconnect()}
                  {renderDesktopDownload()}

                </div>
              </header>
            </div>
            <div className="flex min-h-0 min-w-0 flex-1 select-text">
              <PluginsHubView
                installed={installedPlugins}
                onCatalog={setPluginCatalog}
                onOpenRemotePlugin={(plugin) => void openRemotePlugin(plugin.id)}
                onOpenSiqotify={() => {
                  if (activeServerId) {
                    setViewMode("server");
                  } else if (servers[0]?.id) {
                    setActiveServerId(servers[0].id);
                    setViewMode("server");
                  }
                  setTimeout(() => openMusic(), 60);
                }}
                onNotify={(p) =>
                  pushSystemNotification({
                    kind: p.kind,
                    title: p.title,
                    message: p.message,
                  })
                }
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modals, Popovers & Toast Stack */}
      <RemoteControlHostOverlay
        installed={isRemoteControlInstalled}
        allowRequests={rcAllowRequests}
        currentUserId={user.id}
        onNotify={(title, message, kind = "info") =>
          pushSystemNotification({ kind, title, message })
        }
      />

      <ServerInvites
        open={inviteOpen}
        serverId={inviteServer?.id ?? activeServer?.id ?? null}
        serverName={inviteServer?.name ?? activeServer?.name ?? null}
        onClose={() => setInviteOpen(false)}
      />

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        user={user}
        blobReady={capabilities.blobReady}
        appPrefs={appPrefs}
        desktopSettings={desktopChrome?.settings}
        onUpdatePrefs={updateAppPrefs}
        onResetPrefs={() => setAppPrefs(DEFAULT_APP_PREFERENCES)}
        onClose={() => setSettingsOpen(false)}
        onUserUpdated={handleUserUpdated}
        onSignOut={() => void handleSignOut()}
      />

      <ServerCreateJoinModal
        open={serverCreateJoinOpen}
        onClose={() => setServerCreateJoinOpen(false)}
        onServersUpdated={(updatedList, focusId) => {
          setServers(updatedList);
          if (focusId) {
            const targetSrv = updatedList.find((s) => s.id === focusId);
            setViewMode("server");
            setActiveServerId(focusId);
            setSelectedChannelId(pickInitialChannelId(targetSrv, user.id));
          }
        }}
      />

      <ServerSettingsModal
        open={serverSettingsOpen}
        initialTab={serverSettingsTab}
        server={activeServer}
        currentUser={user}
        members={members}
        permissions={myServerPermissions}
        blobReady={capabilities.blobReady}
        onClose={() => setServerSettingsOpen(false)}
        onRefreshServers={refreshServersNow}
        onServerDeleted={handleServerDeleted}
      />

      <CategoryModal
        open={categoryModalOpen}
        serverId={activeServer?.id ?? null}
        editingCategory={editingCategory}
        onClose={() => setCategoryModalOpen(false)}
        onSaved={handleCategorySaved}
      />

      <ChannelModal
        open={channelModalOpen}
        serverId={activeServer?.id ?? null}
        defaultType={channelModalType}
        defaultCategoryId={channelModalCategoryId}
        categories={sortedCategories}
        roles={activeServer?.roles ?? []}
        editingChannel={editingChannel}
        onClose={() => setChannelModalOpen(false)}
        onSaved={handleChannelSaved}
      />

      <AnimatePresence>
        {soundboardHoverOpen && !soundboardOpen && soundboardBtnRef.current && (
          <SoundboardHoverBar
            sounds={soundboardSounds}
            recents={appPrefs.soundboardRecents}
            muted={appPrefs.soundboardMuted}
            anchorRect={soundboardBtnRef.current.getBoundingClientRect()}
            onPlay={(sound) => {
              handlePlaySoundboard(sound, false);
              setSoundboardHoverOpen(false);
            }}
            onOpenFull={() => {
              setMobileMenuOpen(false);
              setSoundboardHoverOpen(false);
              setSoundboardOpen(true);
            }}
            onMouseEnter={() => {
              if (soundboardLeaveTimerRef.current) clearTimeout(soundboardLeaveTimerRef.current);
            }}
            onMouseLeave={() => {
              soundboardLeaveTimerRef.current = setTimeout(() => {
                setSoundboardHoverOpen(false);
              }, 160);
            }}
          />
        )}
      </AnimatePresence>

      <SoundboardPanel
        editing={soundboardAddOpen}
        open={soundboardOpen}
        anchorEl={soundboardBtnRef.current}
        server={soundboardServer}
        currentUser={user}
        sounds={soundboardSounds}
        inVoice={Boolean(voice.activeChannel) && voice.connectionState !== ConnectionState.Disconnected}
        localVolume={appPrefs.soundboardVolume}
        localMuted={appPrefs.soundboardMuted}
        hotkeys={appPrefs.soundboardHotkeys}
        recents={appPrefs.soundboardRecents}
        onClose={() => setSoundboardOpen(false)}
        onPlay={handlePlaySoundboard}
        onSetLocalVolume={(pct) => updateAppPrefs({ soundboardVolume: pct, soundboardMuted: pct === 0 })}
        onToggleLocalMute={() => updateAppPrefs({ soundboardMuted: !appPrefs.soundboardMuted })}
        onSetHotkey={handleSetSoundboardHotkey}
        onAddClick={() => {
          if (!soundboardServer) return;
          setSoundboardEditing(null);
          setSoundboardAddOpen(true);
        }}
        onEditClick={(sound) => {
          setSoundboardEditing(sound);
          setSoundboardAddOpen(true);
        }}
        onDeleteSound={handleDeleteSoundboard}
      />

      <SoundboardAddModal
        open={soundboardAddOpen}
        server={soundboardServer}
        editingSound={soundboardEditing}
        initialHotkey={soundboardEditing ? (appPrefs.soundboardHotkeys[soundboardEditing.id] ?? "") : ""}
        onClose={() => {
          setSoundboardAddOpen(false);
          setSoundboardEditing(null);
        }}
        onSaved={(sound, combo, isEdit) => {
          if (soundboardServerId && sound.serverId === soundboardServerId) {
            setSoundboardSounds((prev) =>
              isEdit ? prev.map((s) => (s.id === sound.id ? sound : s)) : [...prev, sound]
            );
          }
          if (combo || (isEdit && appPrefs.soundboardHotkeys[sound.id])) {
            handleSetSoundboardHotkey(sound.id, combo);
          }
        }}
      />

      <ScreenShareModal
        open={screenShareModalOpen}
        onClose={() => setScreenShareModalOpen(false)}
        onStarted={() => {
          const ch = voice.activeChannel;
          if (!ch) return;
          if (activeChannel?.id === ch.id) return;
          if (ch.slug.startsWith("dm-")) {
            selectDmConversation(ch.id);
          } else {
            selectChannel(ch.id, ch.serverId ?? undefined);
          }
        }}
      />

      <UserProfilePopover
        target={profilePopover}
        currentUserId={user.id}
        currentVoiceChannelId={voice.activeChannel?.id ?? null}
        onClose={() => setProfilePopover(null)}
        onWatchStream={(target) =>
          handleWatchUserStream(target.id, target.voiceChannelId)
        }
        onJoinVoice={(voiceChannelId) => {
          const found = allVoiceChannels.find((x) => x.channel.id === voiceChannelId);
          if (found) {
            selectChannel(found.channel.id, found.server.id);
            handleJoinVoiceChannel(found.channel);
          }
        }}
        onToggleRole={(uid, rid) => void handleToggleUserRoleFromPopover(uid, rid)}
        onAddFriend={(uname) => void handleQuickAddFriend(uname)}
        onAcceptFriend={(fid) => void handleQuickAcceptFriend(fid)}
        onQuickMessage={handleQuickMessage}
        onOpenDm={(uid) => void handleStartDm(uid)}
      />

      <StreamHoverPreview watch={(id, channelId) => void handleWatchUserStream(id, channelId)} />
      {voiceChat && isViewingActiveVoiceStage && !chatOpen && callPreviews && callNotice && callNotice.channelId === activeChannel?.id && (
        <button type="button" className="studioCallNotice siq-float" onClick={toggleChat}>
          <MessageSquare size={16}/><strong>{callNotice.authorDisplayName}</strong>
          <span dir="auto" className="truncate">{callNotice.content || "Sent an attachment"}</span>
        </button>
      )}

      {floatingMiniSharer && voice.activeChannel && (
        <FloatingScreenShareMini
          sharer={floatingMiniSharer}
          channelName={voice.activeChannel.name}
          members={members}
          onDismissLocal={() => voice.setWatchTargetIdentity(null)}
          onReturnToVoice={() => {
            const ch = voice.activeChannel;
            if (!ch) return;
            if (ch.slug.startsWith("dm-")) {
              selectDmConversation(ch.id);
            } else {
              selectChannel(ch.id, ch.serverId ?? undefined);
            }
          }}
        />
      )}

      {draggingVoiceUser && (() => {
        const dropChannel = dropVoiceChannelId
          ? accessibleServerChannels.find((c) => c.id === dropVoiceChannelId)
          : null;
        return (
          <div
            style={{
              left: draggingVoiceUser.x + 12,
              top: draggingVoiceUser.y - 16,
            }}
            className="siq-float pointer-events-none fixed z-[140] inline-flex items-center gap-2 rounded-full border border-white/[0.12] px-2.5 py-1.5 text-xs font-medium text-zinc-100 shadow-[0_14px_34px_-10px_rgba(0,0,0,0.85)]"
          >
            <Avatar
              name={draggingVoiceUser.name}
              color={draggingVoiceUser.avatarColor}
              avatarUrl={draggingVoiceUser.avatarUrl}
              size="xs"
            />
            <span dir="auto" className="max-w-36 truncate">
              {draggingVoiceUser.name}
            </span>
            {dropChannel && (
              <span className="inline-flex items-center gap-1 border-l border-white/15 pl-2 text-[11px] text-emerald-300">
                <Volume2 className="size-3" />
                <span dir="auto" className="max-w-28 truncate">
                  {dropChannel.name}
                </span>
              </span>
            )}
          </div>
        );
      })()}

      <AnimatePresence>
        {statusPickerOpen && (
          <StatusPickerPopover
            user={user}
            onClose={() => setStatusPickerOpen(false)}
            onUserUpdated={handleUserUpdated}
            onOpenSettings={() => openSettings("account")}
          />
        )}
      </AnimatePresence>

      <IncomingCallPopup
        call={activeIncomingCall}
        busy={callActionBusy}
        onAccept={handleAcceptIncomingCall}
        onReject={(call) => void handleRejectIncomingCall(call)}
      />

      <NotificationToasts
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => filterStable(prev, (t) => t.id !== id))}
        onOpenChannel={(channelId, toastId) => {
          selectChannel(channelId);
          setToasts((prev) => filterStable(prev, (t) => t.id !== toastId));
        }}
        onOpenNotification={handleOpenNotification}
      />
    </div>
  );
}

/** Array.filter that returns the original array when nothing was removed (avoids no-op re-renders). */
function filterStable<T>(list: T[], keep: (item: T) => boolean): T[] {
  const next = list.filter(keep);
  return next.length === list.length ? list : next;
}

export function WorkspaceShell(props: WorkspaceShellProps) {
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const syncMotion = (appPrefReduced?: boolean) => {
      const appReduced =
        appPrefReduced !== undefined ? appPrefReduced : Boolean(loadAppPreferences().reduceMotion);
      const disabled = appReduced || Boolean(mql?.matches);
      document.documentElement.dataset.motion = disabled ? "reduced" : "full";
      MotionGlobalConfig.skipAnimations = disabled;
      setReduceMotion((prev) => {
        if (disabled && !prev) {
          window.setTimeout(() => requestMemoryTrim(), 250);
        }
        return disabled;
      });
    };
    syncMotion();
    const onPrefsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<AppPreferences>).detail;
      syncMotion(Boolean(detail ? detail.reduceMotion : loadAppPreferences().reduceMotion));
    };
    const onMediaChange = () => syncMotion();
    window.addEventListener(PREFS_UPDATED_EVENT, onPrefsUpdated);
    mql?.addEventListener("change", onMediaChange);
    return () => {
      window.removeEventListener(PREFS_UPDATED_EVENT, onPrefsUpdated);
      mql?.removeEventListener("change", onMediaChange);
    };
  }, []);

  const [presenceRef] = useState<{ current: () => void }>(() => ({
    current: () => {},
  }));
  const [notifyRef] = useState<{
    current: (payload: SystemNotifyPayload) => void;
  }>(() => ({
    current: () => {},
  }));

  const notify = useCallback(
    (payload: SystemNotifyPayload) => {
      notifyRef.current(payload);
    },
    [notifyRef]
  );

  const handleOccupancyChanged = useCallback(() => presenceRef.current(), [presenceRef]);

  return (
    <MotionConfig
      reducedMotion={reduceMotion ? "always" : "user"}
      transition={reduceMotion ? { duration: 0 } : undefined}
    >
      <SystemNotifyProvider value={notify}>
        <ConfirmProvider>
        <ContextMenuProvider>
          <VoiceProvider onOccupancyChanged={handleOccupancyChanged}>
            <WorkspaceInner
              {...props}
              onPresenceRef={presenceRef}
              onNotifyRef={notifyRef}
            />
          </VoiceProvider>
        </ContextMenuProvider>
        </ConfirmProvider>
      </SystemNotifyProvider>
    </MotionConfig>
  );
}
