"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronUp, Headphones, Mic, Settings, SlidersHorizontal } from "lucide-react";
import { useVoice } from "@siq/shared/components/voice/VoiceProvider";
import { CapsuleSlider } from "@siq/shared/components/ui/CapsuleSlider";
import { SelectDropdown } from "@siq/shared/components/ui/SelectDropdown";
import { SIQ_DSP_PRESETS } from "@siq/shared/lib/siq-audio-worklet";

function options(devices: MediaDeviceInfo[], label: string) {
  return [
    { value: "", label: "System Default", badge: "Auto" },
    ...devices
      .filter((d) => d.deviceId)
      .map((d) => ({ value: d.deviceId, label: d.label || label + " " + d.deviceId.slice(0, 6) })),
  ];
}
export default function QuickAudio({
  settings,
  section = "both",
}: {
  settings: () => void;
  section?: "input" | "output" | "both";
}) {
  const voice = useVoice(),
    trigger = useRef<HTMLButtonElement>(null),
    menu = useRef<HTMLDivElement>(null);
  const [pos, position] = useState<React.CSSProperties | null>(null);
  const { voiceAudio: audio, devices } = voice;
  const preset = SIQ_DSP_PRESETS.find((p) =>
    (["suppressionStrength", "voiceTone", "highPassHz"] as const).every(
      (k) => p.patch[k] === audio.siqDsp[k],
    ),
  );
  const open = !!pos;
  const title =
    section === "input"
      ? "Microphone options"
      : section === "output"
        ? "Headphone options"
        : "Audio controls";
  function align() {
    if (!trigger.current) return;
    const r = trigger.current.getBoundingClientRect();
    position({
      left: Math.max(8, Math.min(innerWidth - 300, r.left - 100)),
      bottom: innerHeight - r.top + 10,
      maxHeight: r.top - 20,
    });
  }
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!(e.target instanceof Element)) return;
      if (
        trigger.current?.contains(e.target) ||
        menu.current?.contains(e.target) ||
        e.target.closest?.("[role=listbox]")
      )
        return;
      position(null);
    };
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && !document.querySelector("[role=listbox]")) {
        position(null);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    window.addEventListener("resize", align);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape, true);
      window.removeEventListener("resize", align);
    };
  }, [open]);
  function volume(key: "inputGainPct" | "outputVolumePct", label: string, max: number) {
    return (
      <div>
        <div className="studioGain">
          {label}
          <span>{audio[key]}%</span>
        </div>
        <CapsuleSlider
          aria-label={label}
          value={audio[key]}
          min={0}
          step={5}
          max={max}
          className="w-full"
          onChange={(v) => voice.updateVoiceAudio({ [key]: v })}
        />
      </div>
    );
  }
  return (
    <>
      <button
        type="button"
        className="studioArrow"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={title}
        ref={trigger}
        onClick={() => {
          if (open) position(null);
          else {
            align();
            void voice.refreshDevices();
          }
        }}
      >
        <ChevronUp />
      </button>
      {open &&
        createPortal(
          <div ref={menu} className="studioAudio" role="dialog" aria-label={title} style={pos}>
            {section !== "output" && (
              <>
                <div>
                  Input device
                  <SelectDropdown
                    ariaLabel="Input device"
                    value={voice.selectedAudioInput}
                    onChange={voice.setAudioInput}
                    icon={<Mic size={15} />}
                    options={options(devices.audioInputs, "Mic")}
                  />
                </div>
                <div>
                  Input profile
                  <SelectDropdown
                    ariaLabel="Input profile"
                    value={preset?.id || ""}
                    placeholder="Custom"
                    icon={<SlidersHorizontal size={15} />}
                    options={SIQ_DSP_PRESETS.map((p) => ({
                      value: p.id,
                      label: p.label,
                      description: p.desc,
                    }))}
                    onChange={(id) => {
                      const selected = SIQ_DSP_PRESETS.find((p) => p.id === id);
                      if (selected) voice.applySiqPreset(selected.id);
                    }}
                  />
                </div>
                {volume("inputGainPct", "Input gain", 250)}
              </>
            )}
            {section !== "input" && (
              <>
                <div>
                  Output device
                  <SelectDropdown
                    ariaLabel="Output device"
                    value={voice.selectedAudioOutput}
                    onChange={voice.setAudioOutput}
                    icon={<Headphones size={15} />}
                    options={options(devices.audioOutputs, "Speaker")}
                  />
                </div>
                {volume("outputVolumePct", "Output volume", 200)}
              </>
            )}
            {section === "both" && (
              <button
                type="button"
                className="siq-switch"
                role="switch"
                aria-checked={voice.isDeafened}
                onClick={() => void voice.toggleDeafen()}
              >
                <Headphones size={16} />
                Deafen
                <span className="siq-switch-track" />
              </button>
            )}
            <button
              type="button"
              className="siq-menu-item"
              onClick={() => {
                position(null);
                settings();
              }}
            >
              <Settings size={16} />
              Voice settings
            </button>
          </div>,
          document.fullscreenElement || document.body,
        )}
    </>
  );
}
