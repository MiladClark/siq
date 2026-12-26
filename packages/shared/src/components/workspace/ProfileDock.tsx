"use client";

import { HeadphoneOff, Headphones, Mic, MicOff, Settings } from "lucide-react";
import { Avatar } from "../ui/Avatar";
import { NameplateLayer, ProfileEffectLayer, StyledDisplayName } from "../ui/ProfileCosmetics";
import { useVoice } from "../voice/VoiceProvider";
import { useCosmeticsEnabled } from "@siq/shared/lib/plugins";
import { useUiAnimationsEnabled } from "@siq/shared/lib/profile-style";
import type { PrivateUser, UserProfileStyle } from "@siq/shared/lib/types";

type ProfileDockProps = { user: PrivateUser } & (
  | { preview: true; draft: UserProfileStyle }
  | { preview?: false; onStatus: () => void; onSettings: () => void }
);

export function ProfileDock(props: ProfileDockProps) {
  const { user } = props;
  const voice = useVoice();
  const cosmeticsEnabled = useCosmeticsEnabled();
  const animationsOn = useUiAnimationsEnabled();
  const style = cosmeticsEnabled && animationsOn ? (props.preview ? props.draft : user.profileStyle) : null;
  const decorated = Boolean(style?.nameplate || style?.profileEffect);
  const status = user.presenceStatus;
  const subtitle = user.customActivity || (
    status === "idle" ? "Idle" :
    status === "dnd" ? "Do Not Disturb" :
    status === "invisible" ? "Invisible" : `@${user.username}`
  );

  return (
    <div
      className={`siq-profile-card relative flex items-center ${decorated ? "siq-on-dark-cosmetic" : ""}`}
      inert={props.preview}
    >
      {decorated && (
        <div className="siq-profile-backdrop pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[inherit]">
          <NameplateLayer nameplate={style?.nameplate} animate={Boolean(props.preview)} />
          <ProfileEffectLayer effect={style?.profileEffect} animate={Boolean(props.preview)} />
        </div>
      )}
      <button
        type="button"
        data-popover-trigger={props.preview ? undefined : "status-picker"}
        onClick={props.preview ? undefined : props.onStatus}
        title="Set status & custom activity"
        className="siq-press relative z-[1] flex min-w-0 flex-1 items-center gap-2.5 rounded-[var(--siq-r-sm)] px-1.5 py-1 text-left hover:bg-white/[0.06]"
      >
        <span className="inline-flex shrink-0 items-center justify-center leading-none">
          <Avatar
            name={user.displayName}
            color={user.avatarColor}
            avatarUrl={user.avatarUrl}
            size="md"
            status={status === "invisible" ? "offline" : status}
            ringClassName="ring-[#141519]"
            decoration={style?.avatarDecoration}
            animateDecoration={Boolean(props.preview)}
          />
        </span>
        <span className="min-w-0">
          <span dir="auto" className="block truncate text-[13px] font-semibold text-zinc-100">
            <StyledDisplayName name={user.displayName} styleConfig={style?.displayNameStyle} />
          </span>
          <span dir="auto" className="block truncate text-[11px] font-medium text-zinc-400">
            {subtitle}
          </span>
        </span>
      </button>
      <div className="siq-profile-controls relative z-[1] flex shrink-0 items-center">
        <button
          type="button"
          onClick={props.preview ? undefined : () => void voice.toggleMute()}
          title={voice.isMuted ? "Unmute" : "Mute"}
          aria-label={voice.isMuted ? "Unmute microphone" : "Mute microphone"}
          aria-pressed={voice.isMuted}
          className="siq-icon-btn siq-icon-btn-sm"
        >
          {voice.isMuted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
        </button>
        <button
          type="button"
          onClick={props.preview ? undefined : () => void voice.toggleDeafen()}
          title={voice.isDeafened ? "Undeafen" : "Deafen"}
          aria-label={voice.isDeafened ? "Undeafen" : "Deafen"}
          aria-pressed={voice.isDeafened}
          className="siq-icon-btn siq-icon-btn-sm"
        >
          {voice.isDeafened ? <HeadphoneOff className="size-4" /> : <Headphones className="size-4" />}
        </button>
        <button
          type="button"
          onClick={props.preview ? undefined : props.onSettings}
          title="Settings"
          aria-label="Settings"
          className="siq-icon-btn siq-icon-btn-sm"
        >
          <Settings aria-hidden="true" className="size-4" />
        </button>
      </div>
    </div>
  );
}
