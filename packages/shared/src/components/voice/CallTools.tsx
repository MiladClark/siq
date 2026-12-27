"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Ellipsis, MessageSquare, Settings, SmilePlus, UserPlus } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { DockItem } from "../ui/MotionPrimitives";
import { DeferredEmojiBank } from "../ui/DeferredEmojiBank";
import { useVoice } from "./VoiceProvider";

export const initialCallView = { grid: true, self: true, nonVideo: true };
type View = typeof initialCallView;

interface CallToolsProps {
  view: View;
  update: (next: View) => void;
  watching: boolean;
  showGrid: () => void;
  previews: boolean;
  togglePreviews?: () => void;
  invite?: () => void;
  chat?: () => void;
  settings: () => void;
  react: (emoji: string) => void;
}

export function CallTools(props: CallToolsProps) {
  const [panel, setPanel] = useState<"options" | "emoji" | null>(null);
  const [position, setPosition] = useState<React.CSSProperties>({});
  const anchor = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const { view, update } = props;
  useEffect(() => {
    if (!panel) return;
    const align = () => {
      const rect = anchor.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(innerWidth - 24, panel === "options" ? 280 : 344);
      setPosition({
        width, bottom: innerHeight - rect.top + 10, maxHeight: rect.top - 22,
        left: Math.max(12, Math.min(innerWidth - width - 12, rect.right - width)),
      });
    };
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !anchor.current?.contains(e.target) && !popup.current?.contains(e.target))
        setPanel(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setPanel(null);
    };
    align();
    window.addEventListener("resize", align);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", align);
    };
  }, [panel]);
  function run(action: () => void) {
    setPanel(null);
    action();
  }
  function option(label: string, checked: boolean, toggle: () => void) {
    return (
      <button type="button" className="siq-menu-item" role="switch" aria-checked={checked} onClick={toggle}>
        {label}<span className="callCheck">{checked && <Check size={13} />}</span>
      </button>
    );
  }
  return (
    <div ref={anchor} className="callTools">
      <DockItem label="Send a reaction" active={panel === "emoji"} onClick={() => setPanel(panel === "emoji" ? null : "emoji")}>
        <SmilePlus size={18} />
      </DockItem>
      <DockItem label="Call options" active={panel === "options"} onClick={() => setPanel(panel === "options" ? null : "options")}>
        <Ellipsis size={18} />
      </DockItem>
      {typeof document !== "undefined" && createPortal(
        <AnimatePresence>
          {panel && (
            <motion.div key={panel} ref={popup} className="callPopup siq-float" style={position}
              role="dialog" aria-label={panel === "options" ? "Call options" : "Send a reaction"}
              initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 5 }} transition={{ duration: 0.13 }}>
              {panel === "emoji" ? (
                <Suspense fallback={null}><DeferredEmojiBank set={(emoji) => run(() => props.react(emoji))} /></Suspense>
              ) : (
                <>
                  {props.invite && <button className="siq-menu-item" onClick={() => run(props.invite!)}><UserPlus size={16}/>Invite to voice</button>}
                  {props.chat && <button className="siq-menu-item" onClick={() => run(props.chat!)}><MessageSquare size={16}/>Channel chat</button>}
                  <div className="callOptions">
                    {option("Grid view", view.grid && !props.watching, () => {
                      if (props.watching) props.showGrid();
                      update({ ...view, grid: props.watching || !view.grid });
                    })}
                    {option("Show my own camera", view.self, () => update({ ...view, self: !view.self }))}
                    {option("Show non-video participants", view.nonVideo, () => update({ ...view, nonVideo: !view.nonVideo }))}
                    {props.togglePreviews && option("Show new message previews", props.previews, props.togglePreviews)}
                  </div>
                  <button className="siq-menu-item" onClick={() => run(props.settings)}><Settings size={16}/>Voice &amp; video settings</button>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>, document.fullscreenElement || document.body)}
    </div>
  );
}

type Burst = { key: number; emoji: string; name: string };
export function useCallReactions(channelId: string) {
  const { activeChannel, participants, sendCallReaction } = useVoice();
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [failed, setFailed] = useState(false);
  const sequence = useRef(0);
  const roster = useRef(participants);
  roster.current = participants;
  const active = activeChannel?.id === channelId;
  useEffect(() => {
    setBursts([]);
    setFailed(false);
    if (!active) return;
    let disposed = false;
    const receive = async (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.channelId !== channelId || typeof detail.emoji !== "string" || detail.emoji.length > 64) return;
      const peer = roster.current.find(p => p.identity === detail.sender && !p.isLocal);
      if (!peer) return;
      const bank = await import("../ui/EmojiBank").catch(() => null);
      if (disposed || !bank?.isBankEmoji(detail.emoji)) return;
      const item = { key: ++sequence.current, emoji: detail.emoji, name: peer.name };
      setBursts(prev => [...prev.slice(-5), item]);
    };
    window.addEventListener("siq:reaction", receive);
    return () => {
      disposed = true;
      window.removeEventListener("siq:reaction", receive);
    };
  }, [channelId, active]);
  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => setFailed(false), 3500);
    return () => clearTimeout(timer);
  }, [failed]);
  function react(emoji: string) {
    // Local selections come directly from the validated picker.
    if (!active) return;
    const item = { key: ++sequence.current, emoji, name: "You" };
    setBursts(prev => [...prev.slice(-5), item]);
    void sendCallReaction(emoji).catch(() => setFailed(true));
  }
  const overlay = (
    <div className="callBursts" role="status">
      {failed && <span>Couldn’t send reaction</span>}
      {bursts.map(({key, emoji, name}) => (
        <motion.span key={key} initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: [0, 1, 1, 0], y: [10, -5, -55, -78] }}
          transition={{ duration: 2.4, times: [0, 0.12, 0.8, 1] }}
          onAnimationComplete={() => setBursts(prev => prev.filter(b => b.key !== key))}>
          <b>{emoji}</b><small dir="auto">{name}</small>
        </motion.span>
      ))}
    </div>
  );
  return { react, overlay };
}
