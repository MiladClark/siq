"use client";

import { apiFetch, downloadFile, mediaUrl, siteUrl } from "@/lib/client-api";
import {
  ArrowDown,
  CornerDownLeft,
  ExternalLink,
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Hash,
  Loader2,
  Maximize2,
  Pencil,
  Pin,
  Reply,
  Share2,
  Smile,
  SmilePlus,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
  Paperclip,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  ClipboardEvent,
  DragEvent,
  FormEvent,
  Fragment,
  KeyboardEvent,
  memo,
  ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AudioWaveformPlayer } from "@siq/shared/components/chat/AudioWaveformPlayer";
import { ChatCodeBlock } from "@siq/shared/components/chat/ChatCodeBlock";
import { LinkPreviewCard } from "@siq/shared/components/chat/LinkPreviewCard";
import { MentionSuggestions } from "@siq/shared/components/chat/MentionSuggestions";
import { AnimatedIconButton } from "@siq/shared/components/ui/AnimatedIcon";
import { AttachFileIcon, CheckIcon, CopyIcon, DownloadIcon } from "@siq/shared/components/ui/animated-icons";
import { Avatar } from "@siq/shared/components/ui/Avatar";
import { useConfirm } from "@siq/shared/components/ui/ConfirmDialog";
import { type ContextMenuEntry, useContextMenu } from "@siq/shared/components/ui/ContextMenu";
import {
  EMOJI_PICKER_TRIGGER,
  EmojiPickerPopover,
  QUICK_REACTION_EMOJIS,
} from "@siq/shared/components/ui/EmojiPickerPopover";
import { SlidingNumber } from "@siq/shared/components/ui/MotionPrimitives";
import { useSystemNotify } from "@siq/shared/components/ui/NotificationCenter";
import type { ProfilePopoverTarget } from "../ui/UserProfilePopover";
import { USER_PROFILE_TRIGGER } from "../ui/profile-trigger";
import { convertImageFileToWebP } from "@siq/shared/lib/image-webp";
import { imagePreviewProps } from "@siq/shared/lib/image-preview";
import { extractFirstLink, getMentionDraft, splitMessageText } from "@siq/shared/lib/mentions";
import type { MessageDensity, TextScale } from "@siq/shared/lib/preferences";
import { playSound } from "@siq/shared/lib/sounds";
import type {
  ChannelItem,
  MessageAttachment,
  MessageItem,
  MessageReactionSummary,
  PublicUser,
} from "@siq/shared/lib/types";

interface TextChannelViewProps {
  channel: ChannelItem;
  currentUser: PublicUser;
  members: PublicUser[];
  mentionMembers: PublicUser[];
  blobReady: boolean;
  isDm?: boolean;
  canSendMessages?: boolean;
  canManageMessages?: boolean;
  density?: MessageDensity;
  textScale?: TextScale;
  jumpTarget?: { messageId: string; nonce: number } | null;
  unpinnedEvent?: { messageId: string; nonce: number } | null;
  onOpenUserProfile: (target: ProfilePopoverTarget) => void;
  onMessagesSeen?: (
    channelId: string,
    messageIds: string[],
    latestCreatedAt?: string
  ) => void;
}

interface ChannelCacheEntry {
  messages: MessageItem[];
  hasMore: boolean;
  hydrated: boolean;
}

const EMPTY_MEMBER_PROFILES = new Map<string, never>();

const UPLOADS_DISABLED_MESSAGE = "File uploads aren't enabled on this server";

const MAX_CACHED_CHANNELS = 10;
const MAX_CACHED_MESSAGES = 150;

const VIRTUAL_THRESHOLD = 40;
const VIRTUAL_OVERSCAN_PX = 720;
const VIRTUAL_EST_FULL_H = 76;
const VIRTUAL_EST_GROUPED_H = 38;
const VIRTUAL_EST_DIVIDER_H = 44;

/**
 * LRU message cache: the most recently used conversations stay instant on switch, while
 * memory stays bounded (oldest conversations are evicted, long histories keep their newest
 * messages and are marked hasMore so older pages can be fetched again).
 */
class ChannelMessageCache extends Map<string, ChannelCacheEntry> {
  override get(channelId: string): ChannelCacheEntry | undefined {
    const entry = super.get(channelId);
    if (entry) {
      super.delete(channelId);
      super.set(channelId, entry);
    }
    return entry;
  }

  override set(channelId: string, entry: ChannelCacheEntry): this {
    super.delete(channelId);
    super.set(channelId, entry);
    // Trim only conversations that are not the one being written (i.e. not on screen), so
    // history the user scrolled up to load never vanishes while they read it.
    for (const [id, other] of this) {
      if (id !== channelId && other.messages.length > MAX_CACHED_MESSAGES) {
        super.set(id, {
          ...other,
          messages: other.messages.slice(-MAX_CACHED_MESSAGES),
          hasMore: true,
        });
      }
    }
    while (this.size > MAX_CACHED_CHANNELS) {
      const oldest = this.keys().next().value;
      if (oldest === undefined) break;
      super.delete(oldest);
    }
    return this;
  }
}

/** Persistent in-memory cache across channel switches — zero skeleton flash, race-safe */
const messageCaches = new Map<string, ChannelMessageCache>();

function getMessageCache(userId: string) {
  const cache = messageCaches.get(userId) ?? new ChannelMessageCache();
  messageCaches.set(userId, cache);
  return cache;
}
const COMPOSER_MAX_HEIGHT = 132;

/** Per-conversation composer drafts (text + finished uploads), kept across channel/DM switches */
interface ComposerDraft {
  text: string;
  attachments: MessageAttachment[];
}
const composerDrafts = new Map<string, ComposerDraft>();
/** Bumped around every local mutation so a poll that overlapped it never applies a stale snapshot */
const mutationEpochs = new Map<string, number>();
function draftKey(userId: string, channelId: string) {
  return `${userId}:${channelId}`;
}

function sortMessagesChronologically(items: MessageItem[]): MessageItem[] {
  const byId = new Map<string, MessageItem>();
  for (const m of items) {
    byId.set(m.id, m);
  }
  return Array.from(byId.values()).sort((a, b) => {
    const dt = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    if (dt !== 0) return dt;
    return a.id.localeCompare(b.id);
  });
}

function sameReactions(a: MessageItem["reactions"], b: MessageItem["reactions"]): boolean {
  const ra = a ?? [];
  const rb = b ?? [];
  if (ra.length !== rb.length) return false;
  for (let i = 0; i < ra.length; i++) {
    const x = ra[i];
    const y = rb[i];
    if (
      x.emoji !== y.emoji ||
      x.count !== y.count ||
      x.reactedByMe !== y.reactedByMe ||
      x.userIds.length !== y.userIds.length ||
      x.userIds.some((id, j) => id !== y.userIds[j])
    ) {
      return false;
    }
  }
  return true;
}

/** True when a server copy carries nothing new compared to the cached message. */
function sameMessage(a: MessageItem, b: MessageItem): boolean {
  if (a === b) return true;
  return (
    a.id === b.id &&
    a.content === b.content &&
    a.createdAt === b.createdAt &&
    a.editedAt === b.editedAt &&
    a.pinned === b.pinned &&
    a.pinnedAt === b.pinnedAt &&
    a.author.id === b.author.id &&
    a.author.username === b.author.username &&
    a.author.displayName === b.author.displayName &&
    a.author.avatarColor === b.author.avatarColor &&
    a.author.avatarUrl === b.author.avatarUrl &&
    a.author.bannerUrl === b.author.bannerUrl &&
    a.author.role === b.author.role &&
    (a.replyTo?.id ?? null) === (b.replyTo?.id ?? null) &&
    (a.replyTo?.content ?? null) === (b.replyTo?.content ?? null) &&
    (a.replyTo?.authorDisplayName ?? null) === (b.replyTo?.authorDisplayName ?? null) &&
    a.attachments.length === b.attachments.length &&
    a.attachments.every((att, i) => att.url === b.attachments[i].url) &&
    sameReactions(a.reactions, b.reactions)
  );
}

/**
 * Keeps the cached object for every message the server returned unchanged (so memoized rows
 * skip re-rendering) and returns the previous array itself when nothing changed at all.
 */
function reuseUnchanged(previous: MessageItem[], next: MessageItem[]): MessageItem[] {
  const prevById = new Map(previous.map((m) => [m.id, m]));
  let identical = previous.length === next.length;
  const out = next.map((m, i) => {
    const old = prevById.get(m.id);
    const keep = old && sameMessage(old, m) ? old : m;
    if (identical && previous[i] !== keep) identical = false;
    return keep;
  });
  return identical ? previous : out;
}

/** Reconcile a fresh tail (latest 80 from server) with any older paginated messages in cache.
 *  Automatically picks up new messages AND removes messages deleted while away. */
function reconcileWithFreshTail(
  existing: MessageItem[],
  freshTail: MessageItem[],
  freshHasMore: boolean
): { messages: MessageItem[]; hasMore: boolean } {
  if (freshTail.length === 0) {
    return { messages: [], hasMore: false };
  }
  const tailStartMs = new Date(freshTail[0].createdAt).getTime();
  const tailIds = new Set(freshTail.map((m) => m.id));
  const preservedOlder = existing.filter(
    (m) => !tailIds.has(m.id) && new Date(m.createdAt).getTime() < tailStartMs
  );
  const merged = reuseUnchanged(
    existing,
    sortMessagesChronologically([...preservedOlder, ...freshTail])
  );
  // If we already preserved older pages beyond the tail, keep previous hasMore knowledge
  return {
    messages: merged,
    hasMore: preservedOlder.length > 0 ? true : freshHasMore,
  };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function getCalendarDayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatDateDivider(iso: string): string {
  const target = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate()
  ).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / (24 * 60 * 60 * 1000));

  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return target.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: target.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  });
}

function getFileCategory(att: MessageAttachment): {
  icon: ReactNode;
  badge: string;
  accent: string;
} {
  const ext = att.name.split(".").pop()?.toLowerCase() ?? "";
  const mime = att.contentType.toLowerCase();

  if (
    ["zip", "rar", "7z", "tar", "gz", "bz2", "xz"].includes(ext) ||
    mime.includes("zip") ||
    mime.includes("compressed") ||
    mime.includes("archive")
  ) {
    return {
      icon: <FileArchive className="h-5 w-5" />,
      badge: ext ? ext.toUpperCase() : "ARCHIVE",
      accent: "border-amber-500/25 bg-amber-500/10 text-amber-300",
    };
  }
  if (
    ["mp4", "mkv", "webm", "mov", "avi", "m4v"].includes(ext) ||
    mime.startsWith("video/")
  ) {
    return {
      icon: <FileVideo className="h-5 w-5" />,
      badge: ext ? ext.toUpperCase() : "VIDEO",
      accent: "border-sky-500/25 bg-sky-500/10 text-sky-300",
    };
  }
  if (
    ["mp3", "wav", "ogg", "flac", "m4a", "aac"].includes(ext) ||
    mime.startsWith("audio/")
  ) {
    return {
      icon: <FileAudio className="h-5 w-5" />,
      badge: ext ? ext.toUpperCase() : "AUDIO",
      accent: "border-rose-500/25 bg-rose-500/10 text-rose-300",
    };
  }
  if (
    [
      "js",
      "ts",
      "tsx",
      "jsx",
      "py",
      "go",
      "rs",
      "java",
      "c",
      "cpp",
      "cs",
      "json",
      "yaml",
      "yml",
      "html",
      "css",
      "sql",
      "sh",
    ].includes(ext)
  ) {
    return {
      icon: <FileCode className="h-5 w-5" />,
      badge: ext.toUpperCase(),
      accent: "border-emerald-500/25 bg-emerald-500/10 text-emerald-300",
    };
  }
  if (["xls", "xlsx", "csv", "ods"].includes(ext) || mime.includes("spreadsheet")) {
    return {
      icon: <FileSpreadsheet className="h-5 w-5" />,
      badge: ext ? ext.toUpperCase() : "SHEET",
      accent: "border-teal-500/25 bg-teal-500/10 text-teal-300",
    };
  }
  if (
    ["pdf", "doc", "docx", "txt", "md", "rtf"].includes(ext) ||
    mime.includes("pdf") ||
    mime.startsWith("text/")
  ) {
    return {
      icon: <FileText className="h-5 w-5" />,
      badge: ext ? ext.toUpperCase() : "DOC",
      accent: "border-zinc-500/30 bg-zinc-500/15 text-zinc-200",
    };
  }

  return {
    icon: <File className="h-5 w-5" />,
    badge: ext ? ext.toUpperCase().slice(0, 6) : "FILE",
    accent: "border-white/[0.1] bg-white/[0.05] text-zinc-300",
  };
}

function getDownloadHref(att: MessageAttachment): string {
  return `/api/download?url=${encodeURIComponent(att.url)}&name=${encodeURIComponent(att.name)}`;
}

function downloadAttachment(att: MessageAttachment) {
  return downloadFile(getDownloadHref(att), att.name);
}

function renderMessageText(text: string, memberHandles: Set<string>): ReactNode[] {
  return splitMessageText(text).map((part, i) => {
    if (part.kind === "code") {
      return <ChatCodeBlock key={i} code={part.text} language={part.language} filename={part.filename} />;
    }
    if (part.kind === "inline-code") {
      return (
        <code key={i} dir="ltr" className="break-all rounded border border-white/[0.08] bg-black/30 px-1 py-px font-mono text-[0.9em] text-zinc-100">
          {part.text}
        </code>
      );
    }
    if (part.kind === "link") {
      return (
        <a
          key={i}
          href={part.text}
          target="_blank"
          rel="noopener noreferrer"
          className="text-emerald-400 underline decoration-emerald-500/40 underline-offset-2 hover:text-emerald-300"
        >
          {part.text}
        </a>
      );
    }
    if (part.kind === "mention" && memberHandles.has(part.text.toLowerCase())) {
      return (
        <span key={i} className="rounded-sm bg-emerald-500/15 px-0.5 font-medium text-emerald-300">
          {part.text}
        </span>
      );
    }
    return <Fragment key={i}>{part.text}</Fragment>;
  });
}

export interface MessageRowActions {
  contextMenu: (e: React.MouseEvent<HTMLElement>, msg: MessageItem, canDelete: boolean) => void;
  toggleReaction: (messageId: string, emoji: string) => void;
  openReactionPicker: (e: React.MouseEvent<HTMLElement>, messageId: string) => void;
  reply: (msg: MessageItem) => void;
  startEdit: (msg: MessageItem) => void;
  togglePin: (msg: MessageItem) => void;
  copyText: (msg: MessageItem) => void;
  /** skipConfirm: Shift+click deletes immediately (Discord convention) */
  deleteMessage: (messageId: string, skipConfirm?: boolean) => void;
  openAuthorProfile: (e: React.MouseEvent<HTMLElement>, author: MessageItem["author"]) => void;
  setEditDraft: (value: string) => void;
  saveEdit: (messageId: string) => void;
  cancelEdit: () => void;
  imageContextMenu: (e: React.MouseEvent<HTMLElement>, att: MessageAttachment) => void;
  openLightbox: (att: MessageAttachment) => void;
  download: (att: MessageAttachment) => void;
}

/** The member fields a message row actually displays */
type MemberProfile = Pick<PublicUser, "displayName" | "avatarColor" | "avatarUrl" | "bannerUrl" | "role">;

interface MessageRowProps {
  msg: MessageItem;
  /** Live profile of the author (fresh name/avatar); identity only changes when those fields do */
  liveMember: MemberProfile | undefined;
  membersById: Map<string, MemberProfile>;
  memberHandles: Set<string>;
  showDateDivider: boolean;
  isGrouped: boolean;
  currentUserId: string;
  currentUserRole: PublicUser["role"];
  isDm: boolean;
  canManageMessages: boolean;
  highlighted: boolean;
  copied: boolean;
  isEditing: boolean;
  /** Only meaningful while editing (kept "" otherwise so other rows never re-render) */
  editDraft: string;
  savingEdit: boolean;
  density: MessageDensity;
  textSizeClass: string;
  /** Arrived live while the user was watching: plays the enter animation once */
  animateIn: boolean;
  actions: MessageRowActions;
}

/**
 * One chat message. Memoized: typing in the composer, polling, or editing another message
 * does not re-render rows whose own data did not change (actions is a stable object).
 */
const MessageRow = memo(function MessageRow({
  msg,
  liveMember,
  membersById,
  memberHandles,
  showDateDivider,
  isGrouped,
  currentUserId,
  currentUserRole,
  isDm,
  canManageMessages,
  highlighted,
  copied,
  isEditing,
  editDraft,
  savingEdit,
  density,
  textSizeClass,
  animateIn,
  actions,
}: MessageRowProps) {
  const author = useMemo(
    () =>
      liveMember
        ? {
            ...msg.author,
            displayName: liveMember.displayName,
            avatarColor: liveMember.avatarColor,
            avatarUrl: liveMember.avatarUrl,
            bannerUrl: liveMember.bannerUrl,
            role: liveMember.role,
          }
        : msg.author,
    [liveMember, msg.author]
  );
  const canDelete =
    msg.author.id === currentUserId ||
    (!isDm && (currentUserRole === "admin" || canManageMessages));
  const canPin = isDm || canDelete;
  const renderedText = useMemo(
    () => (msg.content ? renderMessageText(msg.content, memberHandles) : null),
    [msg.content, memberHandles]
  );
  const firstLink = useMemo(
    () => (msg.content ? extractFirstLink(msg.content) : null),
    [msg.content]
  );

  return (
    <Fragment>
      {/* Discord-style Day Separator */}
      {showDateDivider && (
        <div
          role="separator"
          className="my-4 flex items-center gap-3 select-none"
        >
          <div className="h-px flex-1 bg-white/[0.07]" />
          <span className="siq-day-divider tabular-nums">
            {formatDateDivider(msg.createdAt)}
          </span>
          <div className="h-px flex-1 bg-white/[0.07]" />
        </div>
      )}

      <article
        id={`msg-${msg.id}`}
        onContextMenu={(e) => actions.contextMenu(e, msg, canDelete)}
        className={`siq-message group relative flex gap-3 rounded-xl px-2.5 ${animateIn ? "siq-message-enter" : ""} ${
          highlighted
            ? "bg-emerald-500/10 ring-1 ring-emerald-500/45"
            : ""
        } ${
          density === "compact"
            ? isGrouped
              ? "mt-0 py-0.5"
              : "mt-1.5 py-0.5"
            : isGrouped
              ? "mt-0 py-1"
              : "mt-2.5 py-1 pt-1.5"
        }`}
      >
        {/* Hover Action Bar (Quick Reactions + Picker + Reply + Edit + Pin + Copy + Delete) */}
        <div className="siq-glass siq-toolbar absolute -top-4 right-3 z-10 hidden max-w-[calc(100vw-24px)] items-center gap-0.5 overflow-x-auto rounded-xl p-1 [scrollbar-width:none] group-hover:flex">
          {QUICK_REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => actions.toggleReaction(msg.id, emoji)}
              title={`React ${emoji}`}
              aria-label={`React ${emoji}`}
              className="flex h-7 w-7 items-center justify-center rounded-md text-sm transition-colors hover:bg-white/[0.09]"
            >
              {emoji}
            </button>
          ))}
          <div className="mx-0.5 h-4 w-px bg-white/[0.08]" />
          <button
            type="button"
            onClick={(e) => actions.openReactionPicker(e, msg.id)}
            title="Add reaction"
            aria-label="Add reaction"
            data-popover-trigger={EMOJI_PICKER_TRIGGER}
            className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-emerald-300"
          >
            <SmilePlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => actions.reply(msg)}
            title="Reply"
            className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <Reply className="h-3.5 w-3.5" />
          </button>
          {msg.author.id === currentUserId && msg.content && (
            <button
              type="button"
              onClick={() => actions.startEdit(msg)}
              title="Edit message"
              className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
          {canPin && (
            <button
              type="button"
              onClick={() => actions.togglePin(msg)}
              title={msg.pinned ? "Unpin message" : "Pin message"}
              className={`rounded-md p-1.5 transition-colors hover:bg-white/[0.06] ${
                msg.pinned
                  ? "text-emerald-400 hover:text-emerald-300"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
          )}
          {msg.content && (
            <AnimatedIconButton
              type="button"
              icon={copied ? CheckIcon : CopyIcon}
              iconSize={14}
              onClick={() => actions.copyText(msg)}
              title={copied ? "Copied" : "Copy text"}
              className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
            />
          )}
          {canDelete && (
            <button
              type="button"
              onClick={(e) => actions.deleteMessage(msg.id, e.shiftKey)}
              title="Delete message (hold Shift to skip confirmation)"
              aria-label="Delete message"
              className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-rose-500/15 hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Left Avatar Column (NO hover timestamp here — prevents height jumps) */}
        <div className="w-8 shrink-0 pt-0.5">
          {!isGrouped && (
            <button
              type="button"
              onClick={(e) => actions.openAuthorProfile(e, author)}
              aria-label={`Open ${author.displayName}'s profile`}
              data-popover-trigger={USER_PROFILE_TRIGGER}
              className="inline-flex rounded-full transition-[filter,box-shadow] hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60"
            >
              <Avatar
                name={author.displayName}
                color={author.avatarColor}
                avatarUrl={author.avatarUrl}
                size="md"
              />
            </button>
          )}
        </div>

        {/* Message Body */}
        <div className="min-w-0 flex-1">
          {msg.replyTo && (
            <div className="mb-1 flex items-center gap-1.5 text-[11px] text-zinc-400">
              <Reply className="h-3 w-3 shrink-0 text-emerald-400" />
              <span dir="auto" className="font-medium text-zinc-300">
                {msg.replyTo.authorDisplayName}
              </span>
              <span dir="auto" className="truncate text-zinc-500">
                {msg.replyTo.content ||
                  (msg.replyTo.hasAttachments ? "Attachment" : "Message")}
              </span>
            </div>
          )}

          {!isGrouped && (
            <div className="flex items-baseline gap-2">
              <button
                type="button"
                onClick={(e) => actions.openAuthorProfile(e, author)}
                dir="auto"
                data-popover-trigger={USER_PROFILE_TRIGGER}
                className="text-sm font-semibold text-zinc-100 hover:underline"
              >
                {author.displayName}
              </button>
              <span className="text-[11px] font-medium tabular-nums text-zinc-500">
                {formatTime(msg.createdAt)}
              </span>
              {msg.pinned && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                  <Pin className="h-2.5 w-2.5" />
                  Pinned
                </span>
              )}
            </div>
          )}

          {isEditing ? (
            <div className="mt-1 space-y-1.5">
              <textarea
                rows={2}
                dir="auto"
                autoFocus
                value={editDraft}
                onChange={(e) => actions.setEditDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    actions.saveEdit(msg.id);
                  } else if (e.key === "Escape") {
                    actions.cancelEdit();
                  }
                }}
                className="w-full resize-none rounded-lg border border-emerald-500/50 bg-white/[0.05] px-3 py-2 text-sm text-zinc-100 focus:outline-none"
              />
              <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                <span>Press Enter to save · Esc to cancel</span>
                <AnimatedIconButton
                  type="button"
                  icon={CheckIcon}
                  iconSize={12}
                  disabled={savingEdit}
                  onClick={() => actions.saveEdit(msg.id)}
                  className="ml-auto inline-flex items-center gap-1 rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <span>Save</span>
                </AnimatedIconButton>
                <button
                  type="button"
                  onClick={() => {
                    actions.cancelEdit();
                  }}
                  className="rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            msg.content && (
              <div
                dir="auto"
                className={`whitespace-pre-wrap break-words leading-relaxed text-zinc-200 ${textSizeClass}`}
              >
                {renderedText}
                {msg.editedAt && (
                  <span
                    title={`Edited ${formatTime(msg.editedAt)}`}
                    className="ml-1.5 text-[10px] text-zinc-500 select-none"
                  >
                    (edited)
                  </span>
                )}
              </div>
            )
          )}

          {!isEditing && firstLink && <LinkPreviewCard url={firstLink} />}

          {msg.attachments.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2.5">
              {msg.attachments.map((att, i) => {
                const isImage = att.contentType.startsWith("image/");
                if (isImage) {
                  return (
                    <div
                      key={`${att.url}-${i}`}
                      onContextMenu={(e) => actions.imageContextMenu(e, att)}
                      className="group/img relative overflow-hidden rounded-xl border border-white/[0.08] bg-black/25 transition-colors hover:border-emerald-500/40"
                    >
                      <button
                        type="button"
                        onClick={() => actions.openLightbox(att)}
                        className="block focus:outline-none"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          {...imagePreviewProps(att.url, mediaUrl(att.url), 640)}
                          alt={att.name}
                          loading="lazy"
                          decoding="async"
                          className="max-h-72 max-w-xs object-contain sm:max-w-sm"
                        />
                      </button>

                      {/* Direct download pill on image hover */}
                      <AnimatedIconButton
                        type="button"
                        icon={DownloadIcon}
                        onClick={(e) => {
                          e.stopPropagation();
                          actions.download(att);
                        }}
                        title="Download image"
                        className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.15] bg-[var(--siq-sunken)] text-zinc-200 opacity-0 transition-all hover:bg-[var(--siq-raised)] hover:text-emerald-300 group-hover/img:opacity-100"
                      />
                    </div>
                  );
                }

                const isAudio =
                  att.contentType.toLowerCase().startsWith("audio/") ||
                  /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(att.name);
                if (isAudio) {
                  return (
                    <AudioWaveformPlayer
                      key={`${att.url}-${i}`}
                      src={mediaUrl(att.url)}
                      name={att.name}
                      onDownload={() => actions.download(att)}
                    />
                  );
                }

                const cat = getFileCategory(att);
                return (
                  <div
                    key={`${att.url}-${i}`}
                    className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-black/25 p-2.5 pr-3 transition-colors hover:border-white/[0.16]"
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${cat.accent}`}
                    >
                      {cat.icon}
                    </div>
                    <div className="min-w-0 max-w-[200px]">
                      <p className="truncate text-xs font-medium text-zinc-100">
                        {att.name}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[10px] font-medium tabular-nums text-zinc-500">
                        <span className="rounded bg-white/[0.06] px-1.5 py-0.25 text-zinc-400">
                          {cat.badge}
                        </span>
                        <span>{formatBytes(att.size)}</span>
                      </div>
                    </div>
                    <AnimatedIconButton
                      type="button"
                      icon={DownloadIcon}
                      onClick={() => actions.download(att)}
                      title={`Download ${att.name}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.05] text-zinc-300 transition-colors hover:border-emerald-500/40 hover:text-emerald-300"
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* Emoji Reactions Bar beneath message (clickable for others' & own messages) */}
          {msg.reactions && msg.reactions.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {msg.reactions.map((reaction) => {
                const reactorNames = reaction.userIds
                  .map((uid) => {
                    if (uid === currentUserId) return "You";
                    return (
                      membersById.get(uid)?.displayName ?? "Member"
                    );
                  })
                  .join(", ");
                return (
                  <button
                    key={reaction.emoji}
                    type="button"
                    onClick={() => actions.toggleReaction(msg.id, reaction.emoji)}
                    title={`${reaction.emoji} reacted by ${reactorNames}`}
                    className={`siq-reaction inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                      reaction.reactedByMe
                        ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/20"
                        : "border-white/[0.08] bg-white/[0.05] text-zinc-300 hover:border-white/[0.16] hover:text-white"
                    }`}
                  >
                    <span className="text-sm leading-none">{reaction.emoji}</span>
                    <span>{reaction.count}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={(e) => actions.openReactionPicker(e, msg.id)}
                title="Add reaction"
                aria-label="Add reaction"
                data-popover-trigger={EMOJI_PICKER_TRIGGER}
                className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.05] text-zinc-400 transition-colors hover:border-white/[0.16] hover:text-zinc-100"
              >
                <SmilePlus className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </article>
    </Fragment>

  );
});

export function TextChannelView({
  channel,
  currentUser,
  members,
  mentionMembers,
  blobReady,
  isDm = false,
  canSendMessages = true,
  canManageMessages = false,
  density = "comfortable",
  textScale = "md",
  jumpTarget = null,
  unpinnedEvent = null,
  onOpenUserProfile,
  onMessagesSeen,
}: TextChannelViewProps) {
  const { openMenu } = useContextMenu();
  const notify = useSystemNotify();
  const confirm = useConfirm();
  const channelMessageCache = getMessageCache(currentUser.id);

  function triggerDirectDownload(att: MessageAttachment) {
    void downloadAttachment(att).then(
      (savedPath) => {
        // The desktop app saves natively and reports where the file went
        if (typeof savedPath === "string" && savedPath) {
          notify({ kind: "success", title: "Saved to Downloads", message: att.name });
        }
      },
      (err: unknown) => {
        notify({
          kind: "error",
          title: "Download failed",
          message: err instanceof Error && err.message ? err.message : "Could not download the attachment.",
        });
      }
    );
  }
  const getMessagesBaseUrl = useCallback(
    (id: string) =>
      isDm ? `/api/dms/${id}/messages` : `/api/channels/${id}/messages`,
    [isDm]
  );
  const channelLabel = isDm ? `@${channel.name}` : `#${channel.name}`;
  const textSizeClass =
    textScale === "sm"
      ? "text-[13px]"
      : textScale === "lg"
        ? "text-[15.5px]"
        : "text-sm";

  const cachedInitial = channelMessageCache.get(channel.id);
  const [messages, setMessages] = useState<MessageItem[]>(
    cachedInitial?.hydrated ? cachedInitial.messages : []
  );
  const [hasMore, setHasMore] = useState<boolean>(cachedInitial?.hasMore ?? false);
  const [loading, setLoading] = useState<boolean>(!cachedInitial?.hydrated);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [unseenBelowCount, setUnseenBelowCount] = useState(0);
  const [composerText, setComposerText] = useState("");
  const mentionListId = useId();
  const [mentionCaret, setMentionCaret] = useState<number | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const mentionDraft = mentionCaret === null ? null : getMentionDraft(composerText, mentionCaret);
  const mentionQuery = mentionDraft?.query;
  const mentionOptions = useMemo(() => {
    if (mentionQuery === undefined) return [];
    return mentionMembers.filter((member) =>
      member.id !== currentUser.id && (
        member.username.toLowerCase().includes(mentionQuery) ||
        member.displayName.toLowerCase().includes(mentionQuery)
      )
    );
  }, [currentUser.id, mentionMembers, mentionQuery]);
  const activeMentionIndex = Math.min(mentionIndex, mentionOptions.length - 1);
  const activeMention = mentionOptions[activeMentionIndex];
  // Presence polling replaces `members` with fresh objects every few seconds. Key the derived
  // lookups on the fields messages actually display so memoized rows are not re-rendered by
  // status/last-seen changes.
  const memberProfilesKey = useMemo(
    () =>
      members
        .map((m) =>
          [m.id, m.username, m.displayName, m.avatarColor, m.avatarUrl ?? "", m.bannerUrl ?? "", m.role].join("\u0001")
        )
        .join("\u0002"),
    [members]
  );
  const membersRef = useRef(members);
  membersRef.current = members;
  const memberHandlesKey = useMemo(
    () => members.map((m) => m.username.toLowerCase()).sort().join(" "),
    [members]
  );
  const memberHandles = useMemo(
    () => new Set(memberHandlesKey ? memberHandlesKey.split(" ").map((u) => `@${u}`) : []),
    [memberHandlesKey]
  );
  const previousProfilesRef = useRef<Map<string, MemberProfile>>(new Map());
  const membersById = useMemo(() => {
    // Reuse each unchanged profile object so only the renamed/re-avatared author's rows update
    const previous = previousProfilesRef.current;
    const next = new Map<string, MemberProfile>();
    for (const m of membersRef.current) {
      const old = previous.get(m.id);
      next.set(
        m.id,
        old &&
          old.displayName === m.displayName &&
          old.avatarColor === m.avatarColor &&
          old.avatarUrl === m.avatarUrl &&
          old.bannerUrl === m.bannerUrl &&
          old.role === m.role
          ? old
          : {
              displayName: m.displayName,
              avatarColor: m.avatarColor,
              avatarUrl: m.avatarUrl,
              bannerUrl: m.bannerUrl,
              role: m.role,
            }
      );
    }
    previousProfilesRef.current = next;
    return next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberProfilesKey]);
  const [pendingAttachments, setPendingAttachments] = useState<MessageAttachment[]>([]);
  const [dismissedPreviewUrl, setDismissedPreviewUrl] = useState<string | null>(null);
  const composerFirstLink = useMemo(
    () => extractFirstLink(composerText),
    [composerText]
  );
  const [uploadingCount, setUploadingCount] = useState(0);
  const [sending, setSending] = useState(false);
  const [replyingTo, setReplyingTo] = useState<MessageItem | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [emojiPicker, setEmojiPicker] = useState<{
    mode: "reaction" | "composer";
    messageId?: string;
    anchorRect: {
      top: number;
      left: number;
      right: number;
      bottom: number;
      width: number;
      height: number;
    };
  } | null>(null);
  const [dragging, setDragging] = useState(false);
  // enter/leave fire for every child element; count them so the overlay never flickers
  const dragDepthRef = useRef(0);
  const [lightboxImage, setLightboxImage] = useState<MessageAttachment | null>(null);
  const [lightboxZoom, setLightboxZoom] = useState(1);

  useEffect(() => {
    setLightboxZoom(1);
  }, [lightboxImage]);

  useEffect(() => {
    if (!copiedMessageId) return;
    const timer = window.setTimeout(() => setCopiedMessageId(null), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedMessageId]);

  const setError = useCallback(
    (msg: string | null) => {
      if (msg) {
        notify({
          kind: "error",
          title: "Chat Error",
          message: msg,
          source: `#${channel.name}`,
        });
      }
    },
    [channel.name, notify]
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeChannelIdRef = useRef<string>(channel.id);
  activeChannelIdRef.current = channel.id;
  const composerTextRef = useRef(composerText);
  composerTextRef.current = composerText;
  const pendingAttachmentsRef = useRef(pendingAttachments);
  pendingAttachmentsRef.current = pendingAttachments;

  // Windowed message virtualization (active when messages.length > VIRTUAL_THRESHOLD)
  const rowHeightsRef = useRef<Map<string, number>>(new Map());
  const scrollRafRef = useRef<number | null>(null);
  const [virtualRange, setVirtualRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: 80,
  });

  const estimateRowHeight = useCallback(
    (list: MessageItem[], idx: number): number => {
      const msg = list[idx];
      const measured = rowHeightsRef.current.get(msg.id);
      if (measured !== undefined && measured > 0) return measured;
      const prev = list[idx - 1];
      const showDateDivider =
        !prev || getCalendarDayKey(msg.createdAt) !== getCalendarDayKey(prev.createdAt);
      const isGrouped =
        Boolean(prev) &&
        !showDateDivider &&
        prev.author.id === msg.author.id &&
        !msg.replyTo &&
        new Date(msg.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60 * 1000;
      const base = isGrouped ? VIRTUAL_EST_GROUPED_H : VIRTUAL_EST_FULL_H;
      return showDateDivider ? base + VIRTUAL_EST_DIVIDER_H : base;
    },
    []
  );

  const computeRangeForScroll = useCallback(
    (list: MessageItem[], scrollTop: number, viewportH: number): { start: number; end: number } => {
      if (list.length <= VIRTUAL_THRESHOLD) {
        return { start: 0, end: list.length };
      }
      const targetTop = Math.max(0, scrollTop - VIRTUAL_OVERSCAN_PX);
      const targetBottom = scrollTop + viewportH + VIRTUAL_OVERSCAN_PX;
      let acc = 0;
      let start = 0;
      let foundStart = false;
      let end = list.length;
      for (let i = 0; i < list.length; i++) {
        const h = estimateRowHeight(list, i);
        if (!foundStart && acc + h >= targetTop) {
          start = i;
          foundStart = true;
        }
        acc += h;
        if (foundStart && acc >= targetBottom) {
          end = i + 1;
          break;
        }
      }
      if (!foundStart) start = Math.max(0, list.length - 40);
      // Always keep at least a reasonable slice mounted around the viewport.
      if (end - start < 24) {
        start = Math.max(0, end - 24);
      }
      return { start, end: Math.min(list.length, end) };
    },
    [estimateRowHeight]
  );

  const updateVirtualWindow = useCallback(
    (list: MessageItem[]) => {
      if (list.length <= VIRTUAL_THRESHOLD) {
        setVirtualRange((prev) =>
          prev.start === 0 && prev.end === list.length ? prev : { start: 0, end: list.length }
        );
        return;
      }
      const el = scrollContainerRef.current;
      if (!el) {
        const start = Math.max(0, list.length - VIRTUAL_THRESHOLD);
        setVirtualRange({ start, end: list.length });
        return;
      }
      const next = computeRangeForScroll(list, el.scrollTop, el.clientHeight || 700);
      setVirtualRange((prev) =>
        prev.start === next.start && prev.end === next.end ? prev : next
      );
    },
    [computeRangeForScroll]
  );

  // Reset cached row measurements when switching conversations.
  useEffect(() => {
    rowHeightsRef.current.clear();
  }, [channel.id]);

  // Keep virtual window synced when the message array changes or density/scale shifts.
  useEffect(() => {
    if (messages.length <= VIRTUAL_THRESHOLD) return;
    updateVirtualWindow(messages);
  }, [messages, updateVirtualWindow]);

  useEffect(() => {
    rowHeightsRef.current.clear();
  }, [density, textSizeClass]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const bumpMutation = useCallback(
    (channelId: string) => {
      const key = draftKey(currentUser.id, channelId);
      mutationEpochs.set(key, (mutationEpochs.get(key) ?? 0) + 1);
    },
    [currentUser.id]
  );
  const mutateFetch = useCallback(
    async (channelId: string, url: string, init: RequestInit) => {
      bumpMutation(channelId);
      try {
        return await apiFetch(url, init);
      } finally {
        bumpMutation(channelId);
      }
    },
    [bumpMutation]
  );

  // Each channel/DM keeps its own draft: nothing typed for one conversation leaks into another
  useEffect(() => {
    const key = draftKey(currentUser.id, channel.id);
    const draft = composerDrafts.get(key);
    setComposerText(draft?.text ?? "");
    setPendingAttachments(draft?.attachments ?? []);
    setDismissedPreviewUrl(null);
    setEditingMessageId(null);
    setEditDraft("");
    setEmojiPicker(null);
    return () => {
      const text = composerTextRef.current;
      const attachments = pendingAttachmentsRef.current;
      if (text.trim() || attachments.length > 0) composerDrafts.set(key, { text, attachments });
      else composerDrafts.delete(key);
    };
  }, [channel.id, currentUser.id]);

  const onMessagesSeenRef = useRef(onMessagesSeen);
  onMessagesSeenRef.current = onMessagesSeen;

  const reportSeenIfVisible = useCallback((channelId: string, list: MessageItem[]) => {
    if (
      typeof document !== "undefined" &&
      document.visibilityState === "visible" &&
      channelId === activeChannelIdRef.current &&
      list.length > 0
    ) {
      onMessagesSeenRef.current?.(
        channelId,
        list.map((m) => m.id),
        list[list.length - 1].createdAt
      );
    }
  }, []);

  const isNearBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  }, []);

  const scrollToBottom = useCallback((smooth = false) => {
    if (messages.length > VIRTUAL_THRESHOLD) {
      setVirtualRange({
        start: Math.max(0, messages.length - VIRTUAL_THRESHOLD),
        end: messages.length,
      });
    }
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? "smooth" : "auto",
    });
    setUnseenBelowCount(0);
  }, [messages.length]);

  const syncComposerHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    if (!el.value) {
      el.style.overflowY = "hidden";
      return;
    }
    const contentHeight = el.scrollHeight;
    const nextHeight = Math.min(contentHeight, COMPOSER_MAX_HEIGHT);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = contentHeight > COMPOSER_MAX_HEIGHT ? "auto" : "hidden";
  }, []);

  useLayoutEffect(() => {
    syncComposerHeight();
  }, [composerText, syncComposerHeight]);

  useEffect(() => {
    const onResize = () => syncComposerHeight();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [syncComposerHeight]);

  // Load & reconcile channel messages when switching channels (race-free with AbortController)
  useEffect(() => {
    const targetChannelId = channel.id;
    const controller = new AbortController();
    let active = true;
    const cached = channelMessageCache.get(targetChannelId);

    setReplyingTo(null);
    setMentionCaret(null);
    setError(null);
    setUnseenBelowCount(0);
    setLoadingOlder(false);

    if (cached?.hydrated) {
      // Instant render from verified memory cache — zero skeleton flash
      setMessages(cached.messages);
      setHasMore(cached.hasMore);
      setLoading(false);
      reportSeenIfVisible(targetChannelId, cached.messages);
      requestAnimationFrame(() => scrollToBottom(false));
    } else {
      setMessages([]);
      setHasMore(false);
      setLoading(true);
    }

    async function syncChannel() {
      try {
        const res = await apiFetch(getMessagesBaseUrl(targetChannelId), {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await res.json();
        if (!active || targetChannelId !== activeChannelIdRef.current) return;

        if (!res.ok) {
          if (!cached?.hydrated) {
            setError(data.error ?? "Failed to load messages.");
          }
          return;
        }

        const freshTail: MessageItem[] = data.messages ?? [];
        const freshHasMore = Boolean(data.hasMore);
        const currentEntry = channelMessageCache.get(targetChannelId);

        let nextMessages: MessageItem[];
        let nextHasMore: boolean;

        if (currentEntry?.hydrated && currentEntry.messages.length > 0) {
          const reconciled = reconcileWithFreshTail(
            currentEntry.messages,
            freshTail,
            freshHasMore
          );
          nextMessages = reconciled.messages;
          nextHasMore =
            currentEntry.messages.length > freshTail.length
              ? currentEntry.hasMore
              : reconciled.hasMore;
        } else {
          nextMessages = sortMessagesChronologically(freshTail);
          nextHasMore = freshHasMore;
        }

        const hadPreviousTailId =
          currentEntry?.messages[currentEntry.messages.length - 1]?.id ?? null;
        const newTailId = nextMessages[nextMessages.length - 1]?.id ?? null;
        const shouldScroll = !cached?.hydrated || hadPreviousTailId !== newTailId;

        channelMessageCache.set(targetChannelId, {
          messages: nextMessages,
          hasMore: nextHasMore,
          hydrated: true,
        });
        setMessages(nextMessages);
        setHasMore(nextHasMore);
        reportSeenIfVisible(targetChannelId, nextMessages);

        if (shouldScroll) {
          requestAnimationFrame(() => scrollToBottom(false));
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        if (active && !cached?.hydrated) {
          setError("Network error while loading messages.");
        }
      } finally {
        if (active && targetChannelId === activeChannelIdRef.current) {
          setLoading(false);
        }
      }
    }

    void syncChannel();
    return () => {
      active = false;
      controller.abort();
    };
  }, [channel.id, channelMessageCache, getMessagesBaseUrl, reportSeenIfVisible, scrollToBottom, setError]);

  // Incremental background poll every 2.2s + periodic full-tail reconciliation for reactions/edits/pins
  useEffect(() => {
    const targetChannelId = channel.id;
    let active = true;
    let tickCount = 0;
    let inFlightController: AbortController | null = null;

    const interval = setInterval(async () => {
      if (!active || targetChannelId !== activeChannelIdRef.current) return;
      const entry = channelMessageCache.get(targetChannelId);
      // Never poll incrementally before initial full history has hydrated!
      if (!entry?.hydrated) return;

      tickCount += 1;
      const shouldReconcileTail = tickCount % 4 === 0;
      const lastMsg = entry.messages[entry.messages.length - 1];
      const baseUrl = getMessagesBaseUrl(targetChannelId);
      const url =
        !shouldReconcileTail && lastMsg
          ? `${baseUrl}?after=${encodeURIComponent(lastMsg.createdAt)}`
          : baseUrl;

      inFlightController?.abort();
      const controller = new AbortController();
      inFlightController = controller;
      const epochKey = draftKey(currentUser.id, targetChannelId);
      const epochAtStart = mutationEpochs.get(epochKey) ?? 0;

      try {
        const res = await apiFetch(url, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok || !active || targetChannelId !== activeChannelIdRef.current) return;

        const data = await res.json();
        const incoming: MessageItem[] = data.messages ?? [];
        if (!active || targetChannelId !== activeChannelIdRef.current) return;
        // A send/edit/delete/reaction/pin happened while this request was in flight:
        // its snapshot may predate that change, so let the next tick pick up the truth.
        if ((mutationEpochs.get(epochKey) ?? 0) !== epochAtStart) return;

        // Always merge against the target channel's own cache entry (NEVER React prev state!)
        const latestEntry = channelMessageCache.get(targetChannelId);
        if (!latestEntry?.hydrated) return;

        if (shouldReconcileTail || !lastMsg) {
          const prevLastId = latestEntry.messages[latestEntry.messages.length - 1]?.id ?? null;
          const reconciled = reconcileWithFreshTail(
            latestEntry.messages,
            incoming,
            Boolean(data.hasMore)
          );
          // Nothing changed on the server: no state update, no re-render, no "seen" report
          if (reconciled.messages === latestEntry.messages) return;
          const newLastId = reconciled.messages[reconciled.messages.length - 1]?.id ?? null;
          const hasNewAtBottom = Boolean(newLastId && newLastId !== prevLastId);
          const nearBottom = isNearBottom();

          channelMessageCache.set(targetChannelId, {
            messages: reconciled.messages,
            hasMore:
              latestEntry.messages.length > incoming.length
                ? latestEntry.hasMore
                : reconciled.hasMore,
            hydrated: true,
          });
          setMessages(reconciled.messages);
          reportSeenIfVisible(targetChannelId, reconciled.messages);

          if (hasNewAtBottom) {
            if (nearBottom) {
              requestAnimationFrame(() => scrollToBottom(true));
            } else {
              setUnseenBelowCount((c) => c + 1);
            }
          }
          return;
        }

        if (incoming.length === 0) return;

        const existingIds = new Set(latestEntry.messages.map((m) => m.id));
        const fresh = incoming.filter((m) => !existingIds.has(m.id));
        if (fresh.length === 0) return;

        const merged = sortMessagesChronologically([...latestEntry.messages, ...fresh]);
        channelMessageCache.set(targetChannelId, {
          messages: merged,
          hasMore: latestEntry.hasMore,
          hydrated: true,
        });

        const nearBottom = isNearBottom();
        setMessages(merged);
        reportSeenIfVisible(targetChannelId, merged);

        if (nearBottom) {
          requestAnimationFrame(() => scrollToBottom(true));
        } else {
          setUnseenBelowCount((c) => c + fresh.length);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
      }
    }, 2200);

    return () => {
      active = false;
      inFlightController?.abort();
      clearInterval(interval);
    };
  }, [channel.id, channelMessageCache, currentUser.id, getMessagesBaseUrl, isNearBottom, reportSeenIfVisible, scrollToBottom]);

  // Smooth jump-to-message from Pinned drawer or In-Channel Search
  useEffect(() => {
    if (!jumpTarget?.messageId) return;
    const targetId = jumpTarget.messageId;
    const highlightTarget = () => {
      const el = document.getElementById(`msg-${targetId}`);
      if (!el) return false;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlightedMessageId(targetId);
      setTimeout(() => {
        setHighlightedMessageId((curr) => (curr === targetId ? null : curr));
      }, 2200);
      return true;
    };
    if (highlightTarget()) return;

    const targetIdx = messages.findIndex((m) => m.id === targetId);
    if (targetIdx !== -1) {
      // Mount a window centered on the target message, then scroll to it on the next frame.
      setVirtualRange({
        start: Math.max(0, targetIdx - 20),
        end: Math.min(messages.length, targetIdx + 25),
      });
      const raf = requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          highlightTarget();
        });
      });
      return () => cancelAnimationFrame(raf);
    }

    notify({
      kind: "info",
      title: "Older Message",
      message: "Scroll up to load older messages to view that item.",
      source: `#${channel.name}`,
    });
  }, [channel.name, jumpTarget, messages, notify]);

  // Sync unpin events coming from the header Pinned Messages popover
  useEffect(() => {
    if (!unpinnedEvent?.messageId) return;
    const targetId = activeChannelIdRef.current;
    const entry = channelMessageCache.get(targetId);
    if (!entry) return;
    const updated = entry.messages.map((m) =>
      m.id === unpinnedEvent.messageId ? { ...m, pinned: false, pinnedAt: null } : m
    );
    channelMessageCache.set(targetId, { ...entry, messages: updated });
    setMessages(updated);
  }, [channelMessageCache, unpinnedEvent]);

  // Mark messages as seen when user returns to browser tab while on this channel
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState === "visible") {
        const entry = channelMessageCache.get(activeChannelIdRef.current);
        if (entry?.messages.length) {
          reportSeenIfVisible(activeChannelIdRef.current, entry.messages);
        }
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [channelMessageCache, reportSeenIfVisible]);

  // Load older messages pagination (preserves exact scroll position)
  const loadOlderMessages = useCallback(async () => {
    const targetChannelId = activeChannelIdRef.current;
    const entry = channelMessageCache.get(targetChannelId);
    if (!entry?.hydrated || !entry.hasMore || loadingOlder || entry.messages.length === 0) {
      return;
    }

    const oldest = entry.messages[0];
    setLoadingOlder(true);
    const el = scrollContainerRef.current;
    const prevScrollHeight = el?.scrollHeight ?? 0;

    try {
      const res = await apiFetch(
        `${getMessagesBaseUrl(targetChannelId)}?before=${encodeURIComponent(oldest.createdAt)}`,
        { cache: "no-store" }
      );
      if (!res.ok || targetChannelId !== activeChannelIdRef.current) return;
      const data = await res.json();
      const older: MessageItem[] = data.messages ?? [];
      const nextHasMore = Boolean(data.hasMore);

      const latestEntry = channelMessageCache.get(targetChannelId);
      if (!latestEntry) return;

      const merged = sortMessagesChronologically([...older, ...latestEntry.messages]);
      channelMessageCache.set(targetChannelId, {
        messages: merged,
        hasMore: nextHasMore,
        hydrated: true,
      });

      setMessages(merged);
      setHasMore(nextHasMore);
      if (merged.length > VIRTUAL_THRESHOLD) {
        setVirtualRange({
          start: 0,
          end: Math.min(merged.length, Math.max(older.length + 30, VIRTUAL_THRESHOLD)),
        });
      }

      requestAnimationFrame(() => {
        const container = scrollContainerRef.current;
        if (container && prevScrollHeight > 0) {
          const delta = container.scrollHeight - prevScrollHeight;
          container.scrollTop += delta;
        }
      });
    } catch {
      // ignore transient pagination failure
    } finally {
      if (targetChannelId === activeChannelIdRef.current) {
        setLoadingOlder(false);
      }
    }
  }, [channelMessageCache, getMessagesBaseUrl, loadingOlder]);

  // Handle scroll events (virtual window update + auto-load older near top + clear unseen badge)
  function handleFeedScroll() {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (messages.length > VIRTUAL_THRESHOLD && scrollRafRef.current === null) {
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = null;
        updateVirtualWindow(messages);
      });
    }
    if (el.scrollTop < 80 && hasMore && !loadingOlder) {
      void loadOlderMessages();
    }
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 80 && unseenBelowCount > 0) {
      setUnseenBelowCount(0);
    }
  }

  const isVirtualized = messages.length > VIRTUAL_THRESHOLD;
  const effectiveStart = isVirtualized
    ? Math.max(0, Math.min(virtualRange.start, Math.max(0, messages.length - 1)))
    : 0;
  const effectiveEnd = isVirtualized
    ? Math.min(messages.length, Math.max(effectiveStart + 1, virtualRange.end))
    : messages.length;

  let topSpacerHeight = 0;
  let bottomSpacerHeight = 0;
  if (isVirtualized) {
    for (let i = 0; i < effectiveStart; i++) {
      topSpacerHeight += estimateRowHeight(messages, i);
    }
    for (let i = effectiveEnd; i < messages.length; i++) {
      bottomSpacerHeight += estimateRowHeight(messages, i);
    }
  }

  // Measure rendered message nodes after layout so spacers converge to exact heights.
  useLayoutEffect(() => {
    if (!isVirtualized) return;
    const heights = rowHeightsRef.current;
    for (let i = effectiveStart; i < effectiveEnd; i++) {
      const msg = messages[i];
      if (!msg) continue;
      const article = document.getElementById(`msg-${msg.id}`);
      if (!article) continue;
      let h = article.getBoundingClientRect().height;
      const prevEl = article.previousElementSibling;
      if (prevEl && prevEl.getAttribute("role") === "separator") {
        h += prevEl.getBoundingClientRect().height + 32; // separator + my-4 vertical margins
      }
      if (h > 0) heights.set(msg.id, h + 2); // include space-y-0.5 gap
    }
  }, [isVirtualized, effectiveStart, effectiveEnd, messages]);

  // Close lightbox on Escape
  useEffect(() => {
    if (!lightboxImage) return;
    function onKey(e: KeyboardEvent | globalThis.KeyboardEvent) {
      if (e.key === "Escape") setLightboxImage(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxImage]);

  const uploadFiles = useCallback(async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;
    // Paste / drag-and-drop reach here without the (disabled) attach button
    if (!blobReady) {
      setError(`${UPLOADS_DISABLED_MESSAGE}.`);
      return;
    }
    const uploadChannelId = activeChannelIdRef.current;

    setError(null);
    setUploadingCount((c) => c + fileArray.length);

    for (const rawFile of fileArray) {
      try {
        // Automatically compress/convert static images (JPG/PNG) to lightweight WebP before upload
        const file = await convertImageFileToWebP(rawFile);
        const formData = new FormData();
        formData.append("file", file);

        if (file.size > 120 * 1024 * 1024) {
          setError(`${file.name} is too large. Maximum size is 120 MB.`);
          continue;
        }

        const res = await apiFetch("/api/upload", {
          method: "POST",
          body: formData,
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          attachment?: MessageAttachment;
        };
        if (!res.ok) {
          setError(
            data.error ??
              (res.status === 413
                ? `${file.name} is larger than this server accepts.`
                : `Failed to upload ${file.name}.`)
          );
        } else if (data.attachment) {
          const attachment = data.attachment;
          if (uploadChannelId === activeChannelIdRef.current) {
            setPendingAttachments((prev) => [...prev, attachment]);
          } else {
            // User switched conversations mid-upload: file it under the conversation it was meant for
            const key = draftKey(currentUser.id, uploadChannelId);
            const draft = composerDrafts.get(key) ?? { text: "", attachments: [] };
            composerDrafts.set(key, { ...draft, attachments: [...draft.attachments, attachment] });
          }
        }
      } catch {
        setError(`Network error uploading ${rawFile.name}.`);
      } finally {
        setUploadingCount((c) => Math.max(0, c - 1));
      }
    }
  }, [blobReady, currentUser.id, setError]);

  async function handleSend(event?: FormEvent) {
    event?.preventDefault();
    const content = composerText.trim();
    if ((!content && pendingAttachments.length === 0) || sending || uploadingCount > 0) {
      return;
    }

    const targetChannelId = channel.id;
    setSending(true);
    setError(null);

    const payload = {
      content,
      replyToId: replyingTo?.id ?? null,
      attachments: pendingAttachments,
    };

    try {
      const res = await mutateFetch(targetChannelId, getMessagesBaseUrl(targetChannelId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        if (targetChannelId === activeChannelIdRef.current) {
          setError(data.error ?? "Failed to send message.");
        }
      } else if (data.message) {
        playSound("message-sent");
        const sentMsg: MessageItem = data.message;
        const entry = channelMessageCache.get(targetChannelId);
        const existing = entry?.messages ?? [];
        const merged = sortMessagesChronologically([...existing, sentMsg]);
        channelMessageCache.set(targetChannelId, {
          messages: merged,
          hasMore: entry?.hasMore ?? false,
          hydrated: entry?.hydrated ?? false,
        });

        if (targetChannelId === activeChannelIdRef.current) {
          // Keep anything typed while the request was in flight
          const stillSame = composerTextRef.current.trim() === content;
          if (stillSame) {
            setComposerText("");
            setMentionCaret(null);
            if (textareaRef.current) {
              textareaRef.current.style.height = "auto";
              textareaRef.current.style.overflowY = "hidden";
            }
          }
          setPendingAttachments((prev) => prev.filter((a) => !payload.attachments.includes(a)));
          setReplyingTo(null);
          setMessages(merged);
          reportSeenIfVisible(targetChannelId, merged);
          requestAnimationFrame(() => scrollToBottom(true));
        }
      }
    } catch {
      if (targetChannelId === activeChannelIdRef.current) {
        setError("Network error while sending message.");
      }
    } finally {
      setSending(false);
    }
  }

  async function handleDeleteMessage(messageId: string, skipConfirm = false) {
    const targetChannelId = channel.id;
    if (!skipConfirm) {
      const ok = await confirm({
        title: "Delete message?",
        message: (
          <>
            This message will be removed for everyone and can&apos;t be restored.
            <span className="mt-1.5 block text-[11.5px] text-zinc-500">
              Hold Shift to skip: Shift+click a message&apos;s trash icon to delete it without this prompt.
            </span>
          </>
        ),
        confirmLabel: "Delete",
        danger: true,
      });
      if (!ok) return;
    }
    try {
      const res = await mutateFetch(targetChannelId, `${getMessagesBaseUrl(targetChannelId)}/${messageId}`, {
        method: "DELETE",
      });
      // 404: already gone (deleted elsewhere), so drop it locally like a successful delete
      if (!res.ok && res.status !== 404) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (targetChannelId === activeChannelIdRef.current) {
          setError(
            data.error ??
              (res.status === 403
                ? "You don't have permission to delete this message."
                : "The message was not deleted. Please try again.")
          );
        }
        return;
      }
      const entry = channelMessageCache.get(targetChannelId);
      if (entry) {
        const next = entry.messages.filter((m) => m.id !== messageId);
        channelMessageCache.set(targetChannelId, {
          ...entry,
          messages: next,
        });
        if (targetChannelId === activeChannelIdRef.current) {
          setMessages(next);
        }
      } else if (targetChannelId === activeChannelIdRef.current) {
        setMessages((prev) => prev.filter((m) => m.id !== messageId));
      }
    } catch {
      if (targetChannelId === activeChannelIdRef.current) {
        setError("Network error: the message was not deleted.");
      }
    }
  }

  function updateMentionCaret(textarea: HTMLTextAreaElement) {
    const { selectionStart, selectionEnd } = textarea;
    setMentionCaret(selectionStart === selectionEnd ? selectionEnd : null);
    setMentionIndex(0);
  }

  function insertMention(member: PublicUser) {
    if (!mentionDraft) return;
    const { start, end } = mentionDraft;
    const suffix = composerText.slice(end);
    const mention = `@${member.username}${suffix.startsWith(" ") ? "" : " "}`;
    setComposerText(composerText.slice(0, start) + mention + suffix);
    setMentionCaret(null);
    const nextCaret = start + mention.length + (suffix.startsWith(" ") ? 1 : 0);
    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      textarea?.focus();
      textarea?.setSelectionRange(nextCaret, nextCaret);
    });
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (mentionDraft && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setMentionCaret(null);
      return;
    }
    if (activeMention && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      const nextIndex = (activeMentionIndex + step + mentionOptions.length) % mentionOptions.length;
      setMentionIndex(nextIndex);
      document.getElementById(`${mentionListId}-${mentionOptions[nextIndex].id}`)?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (activeMention && !e.shiftKey && (e.key === "Enter" || e.key === "Tab")) {
      e.preventDefault();
      insertMention(activeMention);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].kind === "file") {
        const f = items[i].getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void uploadFiles(files);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragging(false);
    if (!canSendMessages) return;
    if (e.dataTransfer?.files?.length) {
      void uploadFiles(e.dataTransfer.files);
    }
  }

  async function handleToggleReaction(messageId: string, emoji: string) {
    const targetChannelId = activeChannelIdRef.current;
    const entry = channelMessageCache.get(targetChannelId);
    if (!entry) return;

    const applyLocalReactions = (
      list: MessageItem[],
      updater: (reactions: MessageReactionSummary[]) => MessageReactionSummary[]
    ) =>
      list.map((m) =>
        m.id === messageId ? { ...m, reactions: updater(m.reactions ?? []) } : m
      );

    // Instant optimistic update
    const optimistic = applyLocalReactions(entry.messages, (prev) => {
      const existing = prev.find((r) => r.emoji === emoji);
      if (existing) {
        if (existing.reactedByMe) {
          const nextCount = existing.count - 1;
          if (nextCount <= 0) return prev.filter((r) => r.emoji !== emoji);
          return prev.map((r) =>
            r.emoji === emoji
              ? {
                  ...r,
                  count: nextCount,
                  userIds: r.userIds.filter((id) => id !== currentUser.id),
                  reactedByMe: false,
                }
              : r
          );
        }
        return prev.map((r) =>
          r.emoji === emoji
            ? {
                ...r,
                count: r.count + 1,
                userIds: [...r.userIds, currentUser.id],
                reactedByMe: true,
              }
            : r
        );
      }
      return [
        ...prev,
        { emoji, count: 1, userIds: [currentUser.id], reactedByMe: true },
      ];
    });

    channelMessageCache.set(targetChannelId, { ...entry, messages: optimistic });
    setMessages(optimistic);

    const rollbackReaction = () => {
      const original = entry.messages.find((m) => m.id === messageId);
      const latest = channelMessageCache.get(targetChannelId);
      if (!original || !latest) return;
      const restored = latest.messages.map((m) =>
        m.id === messageId ? { ...m, reactions: original.reactions } : m
      );
      channelMessageCache.set(targetChannelId, { ...latest, messages: restored });
      if (targetChannelId === activeChannelIdRef.current) setMessages(restored);
    };

    try {
      const res = await mutateFetch(targetChannelId, `/api/messages/${messageId}/reactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emoji }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        rollbackReaction();
        setError(data.error ?? "Failed to update reaction.");
        return;
      }
      const latest = channelMessageCache.get(targetChannelId);
      if (latest && Array.isArray(data.reactions)) {
        const synced = latest.messages.map((m) =>
          m.id === messageId ? { ...m, reactions: data.reactions } : m
        );
        channelMessageCache.set(targetChannelId, { ...latest, messages: synced });
        if (targetChannelId === activeChannelIdRef.current) {
          setMessages(synced);
        }
      }
    } catch {
      rollbackReaction();
      setError("Network error while updating reaction.");
    }
  }

  function startEditingMessage(msg: MessageItem) {
    setEditingMessageId(msg.id);
    setEditDraft(msg.content);
  }

  async function handleSaveEdit(messageId: string) {
    const trimmed = editDraft.trim();
    if (!trimmed || savingEdit) return;
    const targetChannelId = activeChannelIdRef.current;
    setSavingEdit(true);

    try {
      const res = await mutateFetch(targetChannelId, `${getMessagesBaseUrl(targetChannelId)}/${messageId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to edit message.");
        return;
      }

      const entry = channelMessageCache.get(targetChannelId);
      if (entry) {
        const updated = entry.messages.map((m) =>
          m.id === messageId
            ? {
                ...m,
                content: data.message?.content ?? trimmed,
                editedAt: data.message?.editedAt ?? new Date().toISOString(),
              }
            : m
        );
        channelMessageCache.set(targetChannelId, { ...entry, messages: updated });
        if (targetChannelId === activeChannelIdRef.current) {
          setMessages(updated);
        }
      }
      setEditingMessageId(null);
      setEditDraft("");
    } catch {
      setError("Network error while editing message.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleTogglePin(msg: MessageItem) {
    const targetChannelId = activeChannelIdRef.current;
    const nextPinned = !msg.pinned;
    try {
      const res = await mutateFetch(targetChannelId, `${getMessagesBaseUrl(targetChannelId)}/${msg.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned: nextPinned }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not update pin status.");
        return;
      }

      const entry = channelMessageCache.get(targetChannelId);
      if (entry) {
        const updated = entry.messages.map((m) =>
          m.id === msg.id
            ? {
                ...m,
                pinned: Boolean(data.message?.pinned),
                pinnedAt: data.message?.pinnedAt ?? null,
              }
            : m
        );
        channelMessageCache.set(targetChannelId, { ...entry, messages: updated });
        if (targetChannelId === activeChannelIdRef.current) {
          setMessages(updated);
        }
      }
      notify({
        kind: "success",
        title: nextPinned ? "Message Pinned" : "Message Unpinned",
        message: nextPinned
          ? `Pinned to #${channel.name}.`
          : `Removed from #${channel.name} pins.`,
        source: `#${channel.name}`,
      });
    } catch {
      setError("Network error updating pin.");
    }
  }

  // Clicking the trigger of the picker that is already open closes it (toggle)
  function openReactionPicker(e: React.MouseEvent<HTMLElement>, messageId: string) {
    const rect = e.currentTarget.getBoundingClientRect();
    setEmojiPicker((prev) =>
      prev?.mode === "reaction" && prev.messageId === messageId
        ? null
        : {
            mode: "reaction",
            messageId,
            anchorRect: {
              top: rect.top,
              left: rect.left,
              right: rect.right,
              bottom: rect.bottom,
              width: rect.width,
              height: rect.height,
            },
          }
    );
  }

  function openComposerEmojiPicker(e: React.MouseEvent<HTMLElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    setEmojiPicker((prev) =>
      prev?.mode === "composer"
        ? null
        : {
            mode: "composer",
            anchorRect: {
              top: rect.top,
              left: rect.left,
              right: rect.right,
              bottom: rect.bottom,
              width: rect.width,
              height: rect.height,
            },
          }
    );
  }

  function handleMessageContextMenu(
    e: React.MouseEvent<HTMLElement>,
    msg: MessageItem,
    canDelete: boolean
  ) {
    const rect = e.currentTarget.getBoundingClientRect();
    const isAuthor = msg.author.id === currentUser.id;
    const entries: ContextMenuEntry[] = [
      {
        type: "item",
        id: "react",
        label: "Add Reaction",
        icon: <SmilePlus className="h-3.5 w-3.5 text-emerald-400" />,
        onSelect: () => {
          setEmojiPicker({
            mode: "reaction",
            messageId: msg.id,
            anchorRect: {
              top: e.clientY,
              left: e.clientX,
              right: e.clientX,
              bottom: e.clientY,
              width: rect.width,
              height: 24,
            },
          });
        },
      },
      {
        type: "item",
        id: "reply",
        label: "Reply",
        icon: <Reply className="h-3.5 w-3.5" />,
        onSelect: () => setReplyingTo(msg),
      },
    ];

    if (isAuthor && msg.content) {
      entries.push({
        type: "item",
        id: "edit",
        label: "Edit Message",
        icon: <Pencil className="h-3.5 w-3.5" />,
        onSelect: () => startEditingMessage(msg),
      });
    }

    if (canDelete) {
      entries.push({
        type: "item",
        id: "pin",
        label: msg.pinned ? "Unpin Message" : "Pin Message",
        icon: <Pin className="h-3.5 w-3.5" />,
        onSelect: () => void handleTogglePin(msg),
      });
    }

    if (msg.content) {
      entries.push({
        type: "item",
        id: "copy-text",
        label: "Copy Text",
        icon: <CopyIcon size={14} />,
        onSelect: () => {
          void navigator.clipboard.writeText(msg.content);
          playSound("copy");
        },
      });
    }

    entries.push({
      type: "item",
      id: "share-msg",
      label: "Copy Quote & Author",
      icon: <Share2 className="h-3.5 w-3.5" />,
      onSelect: () => {
        const formatted = `${msg.author.displayName}: ${msg.content || msg.attachments[0]?.url || ""}`;
        void navigator.clipboard.writeText(formatted);
        playSound("copy");
      },
    });

    if (canDelete) {
      entries.push(
        { type: "divider", id: "msg-del-div" },
        {
          type: "item",
          id: "delete",
          label: "Delete Message",
          icon: <Trash2 className="h-3.5 w-3.5" />,
          danger: true,
          onSelect: () => void handleDeleteMessage(msg.id),
        }
      );
    }

    openMenu(e, entries);
  }

  function handleImageContextMenu(
    e: React.MouseEvent<HTMLElement>,
    att: MessageAttachment
  ) {
    openMenu(e, [
      {
        type: "item",
        id: "img-open",
        label: "Open Fullscreen",
        icon: <Maximize2 className="h-3.5 w-3.5" />,
        onSelect: () => setLightboxImage(att),
      },
      {
        type: "item",
        id: "img-download",
        label: "Download Image",
        icon: <DownloadIcon size={14} />,
        onSelect: () => triggerDirectDownload(att),
      },
      {
        type: "item",
        id: "img-copy-link",
        label: "Copy Image Link",
        icon: <CopyIcon size={14} />,
        onSelect: () => {
          const fullUrl = att.url.startsWith("/") ? siteUrl(att.url) : att.url;
          void navigator.clipboard.writeText(fullUrl);
          playSound("copy");
        },
      },
    ]);
  }

  function openAuthorProfile(
    e: React.MouseEvent<HTMLElement>,
    author: MessageItem["author"]
  ) {
    const rect = e.currentTarget.getBoundingClientRect();
    onOpenUserProfile({
      id: author.id,
      displayName: author.displayName,
      username: author.username,
      avatarColor: author.avatarColor,
      avatarUrl: author.avatarUrl,
      role: author.role,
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

  // Rows receive one stable actions object; each call forwards to the latest handler,
  // so handler identity changes never invalidate the memoized rows.
  const latestRowActions = useRef<MessageRowActions | null>(null);
  latestRowActions.current = {
    contextMenu: handleMessageContextMenu,
    toggleReaction: (messageId, emoji) => void handleToggleReaction(messageId, emoji),
    openReactionPicker,
    reply: (msg) => setReplyingTo(msg),
    startEdit: startEditingMessage,
    togglePin: (msg) => void handleTogglePin(msg),
    copyText: (msg) => {
      void navigator.clipboard
        .writeText(msg.content)
        .then(() => {
          setCopiedMessageId(msg.id);
          playSound("copy");
        })
        .catch(() => setError("Clipboard access denied."));
    },
    deleteMessage: (messageId, skipConfirm) => void handleDeleteMessage(messageId, skipConfirm),
    openAuthorProfile,
    setEditDraft,
    saveEdit: (messageId) => void handleSaveEdit(messageId),
    cancelEdit: () => {
      setEditingMessageId(null);
      setEditDraft("");
    },
    imageContextMenu: handleImageContextMenu,
    openLightbox: (att) => setLightboxImage(att),
    download: triggerDirectDownload,
  };
  const rowActions = useMemo<MessageRowActions>(
    () => ({
      contextMenu: (...a) => latestRowActions.current!.contextMenu(...a),
      toggleReaction: (...a) => latestRowActions.current!.toggleReaction(...a),
      openReactionPicker: (...a) => latestRowActions.current!.openReactionPicker(...a),
      reply: (...a) => latestRowActions.current!.reply(...a),
      startEdit: (...a) => latestRowActions.current!.startEdit(...a),
      togglePin: (...a) => latestRowActions.current!.togglePin(...a),
      copyText: (...a) => latestRowActions.current!.copyText(...a),
      deleteMessage: (...a) => latestRowActions.current!.deleteMessage(...a),
      openAuthorProfile: (...a) => latestRowActions.current!.openAuthorProfile(...a),
      setEditDraft: (...a) => latestRowActions.current!.setEditDraft(...a),
      saveEdit: (...a) => latestRowActions.current!.saveEdit(...a),
      cancelEdit: () => latestRowActions.current!.cancelEdit(),
      imageContextMenu: (...a) => latestRowActions.current!.imageContextMenu(...a),
      openLightbox: (...a) => latestRowActions.current!.openLightbox(...a),
      download: (...a) => latestRowActions.current!.download(...a),
    }),
    []
  );

  // Messages that arrive live (newer than what was on screen when the channel opened) animate in;
  // history and older pages never do.
  const liveBaselineRef = useRef<{ channelId: string; latestMs: number } | null>(null);
  if (!loading && liveBaselineRef.current?.channelId !== channel.id) {
    const last = messages[messages.length - 1];
    liveBaselineRef.current = {
      channelId: channel.id,
      latestMs: last ? new Date(last.createdAt).getTime() : Date.now(),
    };
  }
  const liveBaseline =
    liveBaselineRef.current?.channelId === channel.id
      ? liveBaselineRef.current.latestMs
      : Number.POSITIVE_INFINITY;

  const attachTitle = !blobReady
    ? UPLOADS_DISABLED_MESSAGE
    : !canSendMessages
      ? `You do not have permission to send messages in ${channelLabel}`
      : uploadingCount > 0
        ? "Uploading attachment..."
        : "Attach image or file";

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-transparent"
      onDragEnter={(e) => {
        if (!e.dataTransfer?.types?.includes("Files")) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer?.types?.includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = blobReady && canSendMessages ? "copy" : "none";
      }}
      onDragLeave={(e) => {
        if (!e.dataTransfer?.types?.includes("Files")) return;
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDragging(false);
      }}
      onDrop={handleDrop}
    >
      <AnimatePresence>
        {dragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="siq-glass-thin pointer-events-none absolute inset-3 z-20 flex flex-col items-center justify-center gap-3 rounded-[var(--siq-r-lg)]"
          >
            <span className="grid size-12 place-items-center rounded-[var(--siq-r-md)] bg-white/[0.08] text-zinc-100">
              <Paperclip className="size-5" />
            </span>
            <p className="text-[13px] font-medium text-zinc-100">
              {!canSendMessages
                ? "You can't send messages here"
                : blobReady
                  ? "Drop to attach"
                  : UPLOADS_DISABLED_MESSAGE}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Messages Feed */}
      <div
        ref={scrollContainerRef}
        onScroll={handleFeedScroll}
        className="flex-1 space-y-0.5 overflow-y-auto px-4 py-5 md:px-6"
      >
        {loading ? (
          <div className="flex h-full flex-col justify-end gap-5 pb-4">
            {[0.55, 0.8, 0.4, 0.68].map((w, i) => (
              <div key={i} className="flex items-start gap-3" style={{ opacity: 1 - i * 0.12 }}>
                <div className="siq-skeleton h-9 w-9 shrink-0 rounded-full" />
                <div className="flex-1 space-y-2 pt-0.5">
                  <div className="siq-skeleton h-3 w-28 rounded-full" />
                  <div className="siq-skeleton h-3.5 rounded-full" style={{ width: `${w * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        ) : messages.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="flex h-full flex-col items-start justify-end pb-8 pl-1"
          >
            <div className="siq-hero-tile h-16 w-16">
              <Hash className="h-8 w-8" strokeWidth={2.4} />
            </div>
            <h2 dir="auto" className="siq-gradient-text mt-5 text-3xl font-extrabold tracking-tight">
              {isDm ? channel.name : `Welcome to #${channel.name}`}
            </h2>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-400">
              {isDm
                ? `This is the beginning of your direct message history with ${channel.name}.`
                : channel.description || "This is the beginning of the conversation."}
            </p>
          </motion.div>
        ) : (
          <>
            {/* Top History Header / Load Older Messages */}
            {hasMore ? (
              <div className="mb-3 flex justify-center">
                <button
                  type="button"
                  disabled={loadingOlder}
                  onClick={() => void loadOlderMessages()}
                  className="siq-press inline-flex items-center gap-2 rounded-full border border-white/[0.09] bg-gradient-to-b from-white/[0.06] to-white/[0.02] px-4 py-1.5 text-[11px] font-semibold text-zinc-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] hover:border-emerald-500/40 hover:text-emerald-300 disabled:opacity-60"
                >
                  {loadingOlder && <Loader2 className="h-3 w-3 animate-spin" />}
                  <span>{loadingOlder ? "Loading older messages..." : "Load older messages"}</span>
                </button>
              </div>
            ) : (
              <div className="relative mb-5 overflow-hidden rounded-2xl border border-white/[0.06] bg-gradient-to-br from-emerald-500/[0.08] via-white/[0.02] to-transparent px-5 py-5">
                <div className="siq-hero-tile h-12 w-12 !rounded-2xl">
                  <Hash className="h-6 w-6" strokeWidth={2.4} />
                </div>
                <h2 dir="auto" className="siq-gradient-text mt-3.5 text-xl font-extrabold tracking-tight">
                  {isDm ? channel.name : `Welcome to #${channel.name}`}
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  {isDm
                    ? `Start of your direct messages with ${channel.name}.`
                    : channel.description || "This is the start of the channel history."}
                </p>
              </div>
            )}

            <div
              className="space-y-0.5"
              style={
                isVirtualized
                  ? {
                      paddingTop: `${Math.round(topSpacerHeight)}px`,
                      paddingBottom: `${Math.round(bottomSpacerHeight)}px`,
                    }
                  : undefined
              }
            >
              {messages.slice(effectiveStart, effectiveEnd).map((msg, sliceIdx) => {
                const idx = effectiveStart + sliceIdx;
                const prev = messages[idx - 1];
                const showDateDivider =
                  !prev || getCalendarDayKey(msg.createdAt) !== getCalendarDayKey(prev.createdAt);
                const isGrouped =
                  Boolean(prev) &&
                  !showDateDivider &&
                  prev.author.id === msg.author.id &&
                  !msg.replyTo &&
                  new Date(msg.createdAt).getTime() - new Date(prev.createdAt).getTime() <
                    5 * 60 * 1000;
                const isEditing = editingMessageId === msg.id;
                return (
                  <MessageRow
                    key={msg.id}
                    msg={msg}
                    liveMember={membersById.get(msg.author.id)}
                    membersById={msg.reactions.length > 0 ? membersById : EMPTY_MEMBER_PROFILES}
                    memberHandles={memberHandles}
                    showDateDivider={showDateDivider}
                    isGrouped={isGrouped}
                    currentUserId={currentUser.id}
                    currentUserRole={currentUser.role}
                    isDm={isDm}
                    canManageMessages={canManageMessages}
                    highlighted={highlightedMessageId === msg.id}
                    copied={copiedMessageId === msg.id}
                    isEditing={isEditing}
                    editDraft={isEditing ? editDraft : ""}
                    savingEdit={isEditing ? savingEdit : false}
                    density={density}
                    textSizeClass={textSizeClass}
                    animateIn={new Date(msg.createdAt).getTime() > liveBaseline}
                    actions={rowActions}
                  />
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Floating Jump-to-Latest Pill when scrolled up and new messages arrive */}
      <AnimatePresence>
        {unseenBelowCount > 0 && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.16 }}
            onClick={() => scrollToBottom(true)}
            className="siq-glass siq-press absolute bottom-[92px] left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full !border-emerald-500/40 px-4 py-2 text-xs font-bold text-emerald-300 hover:!bg-emerald-500 hover:text-zinc-950"
          >
            <ArrowDown className="h-3.5 w-3.5" />
            <span>
              <span className="studioUnread" aria-hidden="true" /><span className="sr-only">Jump to new messages</span>
            </span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Studio Floating Composer Area */}
      <div className="shrink-0 bg-gradient-to-t from-black/30 via-black/10 to-transparent px-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-1.5 md:px-6 md:pb-4 md:pt-2">
        <AnimatePresence>
          {replyingTo && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.14 }}
              className="siq-glass relative mb-2 flex items-center justify-between overflow-hidden rounded-xl !border-emerald-500/25 py-2 pl-4 pr-2 text-xs before:absolute before:inset-y-1.5 before:left-1.5 before:w-[3px] before:rounded-full before:bg-emerald-400 before:shadow-[0_0_10px_rgb(var(--siq-accent-rgb)/0.9)]"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Reply className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span className="shrink-0 text-zinc-400">Replying to</span>
                <span dir="auto" className="shrink-0 font-semibold text-zinc-100">
                  {replyingTo.author.displayName}
                </span>
                <span dir="auto" className="truncate text-zinc-500">
                  {replyingTo.content || "Attachment"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setReplyingTo(null)}
                aria-label="Cancel reply"
                title="Cancel reply"
                className="shrink-0 rounded-md p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {composerFirstLink && composerFirstLink !== dismissedPreviewUrl && (
          <LinkPreviewCard
            url={composerFirstLink}
            compact
            onDismiss={() => setDismissedPreviewUrl(composerFirstLink)}
          />
        )}

        <AnimatePresence>
          {pendingAttachments.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="mb-2 flex flex-wrap gap-2"
            >
              {pendingAttachments.map((att, idx) => (
                <div
                  key={`${att.url}-${idx}`}
                  className="siq-glass flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs"
                >
                  {att.contentType.startsWith("image/") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      {...imagePreviewProps(att.url, mediaUrl(att.url), 128)}
                      alt={att.name}
                      className="h-6 w-6 rounded-md object-cover"
                    />
                  ) : (
                    <File className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                  <span className="max-w-[140px] truncate text-zinc-200">{att.name}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))
                    }
                    aria-label={`Remove attachment ${att.name}`}
                    title="Remove attachment"
                    className="rounded-md p-0.5 text-zinc-400 transition-colors hover:bg-rose-500/10 hover:text-rose-400"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        <form
          onSubmit={(e) => void handleSend(e)}
          className="siq-composer flex items-end gap-1 p-1.5 md:gap-1.5 md:px-2.5 md:py-2"
        >
          <AnimatePresence>
            {mentionDraft && (
              <MentionSuggestions
                id={mentionListId}
                members={mentionOptions}
                activeIndex={activeMentionIndex}
                onSelect={insertMention}
              />
            )}
          </AnimatePresence>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void uploadFiles(e.target.files);
                e.target.value = "";
              }
            }}
          />

          {/* Disabled (not a click-then-error) when this server has no file storage. The
              wrapper carries the tooltip because disabled buttons get no pointer events. */}
          <span className="inline-flex shrink-0" title={attachTitle}>
            <AnimatedIconButton
              type="button"
              icon={AttachFileIcon}
              iconSize={18}
              disabled={!blobReady || !canSendMessages || uploadingCount > 0}
              onClick={() => fileInputRef.current?.click()}
              title={attachTitle}
              aria-label={attachTitle}
              className="siq-press flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-400 enabled:hover:bg-white/[0.07] enabled:hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
            />
          </span>

          <textarea
            ref={textareaRef}
            rows={1}
            dir="auto"
            value={composerText}
            aria-autocomplete="list"
            aria-controls={mentionDraft ? mentionListId : undefined}
            aria-activedescendant={activeMention ? `${mentionListId}-${activeMention.id}` : undefined}
            onBlur={() => setMentionCaret(null)}
            onSelect={(e) => updateMentionCaret(e.currentTarget)}
            onChange={(e) => {
              setComposerText(e.target.value);
              updateMentionCaret(e.currentTarget);
            }}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={
              !canSendMessages
                ? `You do not have permission to send messages in ${channelLabel}`
                : uploadingCount > 0
                  ? "Uploading attachment..."
                  : `Message ${channelLabel}`
            }
            disabled={!canSendMessages}
            className="min-h-[36px] max-h-[132px] min-w-0 flex-1 resize-none overflow-y-hidden bg-transparent px-1 py-1.5 text-base leading-6 text-zinc-100 placeholder:text-zinc-500 focus:outline-none md:text-sm md:leading-6"
          />

          <button
            type="button"
            onClick={openComposerEmojiPicker}
            title="Insert emoji"
            aria-label="Insert emoji"
            aria-expanded={emojiPicker?.mode === "composer"}
            data-popover-trigger={EMOJI_PICKER_TRIGGER}
            className={`siq-press flex h-9 w-9 shrink-0 items-center justify-center rounded-xl hover:bg-white/[0.07] hover:text-emerald-300 ${
              emojiPicker?.mode === "composer" ? "bg-white/[0.07] text-emerald-300" : "text-zinc-400"
            }`}
          >
            <Smile className="h-[18px] w-[18px]" />
          </button>

          <button
            type="submit"
            title="Send (Enter)"
            disabled={
              sending ||
              uploadingCount > 0 ||
              (!composerText.trim() && pendingAttachments.length === 0)
            }
            aria-label="Send message"
            className="siq-cta flex size-9 shrink-0 items-center justify-center !rounded-[var(--siq-r-sm)] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <CornerDownLeft aria-hidden="true" className="size-4" />
          </button>
        </form>
      </div>

      {/* Emoji Picker Popover (Reactions & Composer) */}
      <AnimatePresence>
        {emojiPicker && (
          <EmojiPickerPopover
            key={emojiPicker.messageId ?? emojiPicker.mode}
            anchorRect={emojiPicker.anchorRect}
            onClose={() => setEmojiPicker(null)}
            onSelect={(emoji) => {
              if (emojiPicker.mode === "reaction" && emojiPicker.messageId) {
                void handleToggleReaction(emojiPicker.messageId, emoji);
              } else {
                setComposerText((prev) => `${prev}${emoji}`);
                textareaRef.current?.focus();
              }
            }}
          />
        )}
      </AnimatePresence>

      {/* Kibo-style Interactive Image Zoom Lightbox with Direct Download */}
      <AnimatePresence>
        {lightboxImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-[85] flex items-center justify-center bg-black/88 p-4"
            onClick={() => setLightboxImage(null)}
            onWheel={(e) => {
              e.preventDefault();
              setLightboxZoom((z) => {
                const next = e.deltaY < 0 ? z + 0.25 : z - 0.25;
                return Math.min(3, Math.max(1, Number(next.toFixed(2))));
              });
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.93 }}
              transition={{ type: "spring", stiffness: 380, damping: 30 }}
              className="relative flex max-h-[92dvh] max-w-[92vw] flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Top Action Bar */}
              <div className="mb-3 flex items-center justify-between gap-4 rounded-2xl border border-white/[0.1] bg-[var(--siq-raised)] px-3.5 py-2">
                <span className="truncate text-xs font-medium text-zinc-200">
                  {lightboxImage.name}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <div className="hidden items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.055] px-1.5 py-1 sm:flex">
                    <button
                      type="button"
                      onClick={() => setLightboxZoom((z) => Math.max(1, Number((z - 0.5).toFixed(2))))}
                      disabled={lightboxZoom <= 1}
                      title="Zoom out"
                      className="rounded-md p-1 text-zinc-300 hover:bg-white/[0.08] hover:text-white disabled:opacity-35"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setLightboxZoom(1)}
                      title="Reset zoom"
                      className="inline-flex min-w-[42px] items-center justify-center font-mono text-[11px] font-semibold text-zinc-200"
                    >
                      <SlidingNumber value={Math.round(lightboxZoom * 100)} />%
                    </button>
                    <button
                      type="button"
                      onClick={() => setLightboxZoom((z) => Math.min(3, Number((z + 0.5).toFixed(2))))}
                      disabled={lightboxZoom >= 3}
                      title="Zoom in"
                      className="rounded-md p-1 text-zinc-300 hover:bg-white/[0.08] hover:text-white disabled:opacity-35"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <AnimatedIconButton
                    type="button"
                    icon={DownloadIcon}
                    iconSize={14}
                    onClick={() => triggerDirectDownload(lightboxImage)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
                  >
                    <span>Download</span>
                  </AnimatedIconButton>
                  <a
                    href={mediaUrl(lightboxImage.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open in new tab"
                    className="rounded-xl border border-white/[0.1] bg-white/[0.055] p-1.5 text-zinc-300 hover:text-white"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setLightboxImage(null)}
                    aria-label="Close image preview"
                    className="rounded-xl border border-white/[0.1] bg-white/[0.055] p-1.5 text-zinc-300 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-center overflow-hidden rounded-2xl border border-white/[0.08] bg-black/40">
                <motion.img
                  src={mediaUrl(lightboxImage.url)}
                  alt={lightboxImage.name}
                  animate={{ scale: lightboxZoom }}
                  transition={{ type: "spring", stiffness: 320, damping: 28 }}
                  onClick={() => setLightboxZoom((z) => (z > 1 ? 1 : 2))}
                  title={lightboxZoom > 1 ? "Click to reset zoom" : "Click to zoom 200%"}
                  className={`max-h-[80dvh] max-w-[90vw] select-none object-contain shadow-2xl ${
                    lightboxZoom > 1 ? "cursor-zoom-out" : "cursor-zoom-in"
                  }`}
                />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
