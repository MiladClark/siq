import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronUp, Headphones, Mic, Settings, SlidersHorizontal } from "lucide-react";
import { useVoice } from "@siq/shared/components/voice/VoiceProvider";
import { CapsuleSlider } from "@siq/shared/components/ui/CapsuleSlider";
import { SelectDropdown } from "@siq/shared/components/ui/SelectDropdown";
import { SIQ_DSP_PRESETS } from "@siq/shared/lib/siq-audio-worklet";

function options(devices, label) {
  return [
    { value: "", label: "System Default", badge: "Auto" },
    ...devices
      .filter((d) => d.deviceId)
      .map((d) => ({ value: d.deviceId, label: d.label || label + " " + d.deviceId.slice(0, 6) })),
  ];
}
export default function QuickAudio({ settings }) {
  const voice = useVoice(),
    trigger = useRef(null),
    menu = useRef(null);
  const [pos, position] = useState(null);
  const { voiceAudio: audio, devices } = voice;
  const preset = SIQ_DSP_PRESETS.find((p) =>
    ["suppressionStrength", "voiceTone", "highPassHz"].every((k) => p.patch[k] === audio.siqDsp[k]),
  );
  const open = !!pos;
  function align() {
    const r = trigger.current.getBoundingClientRect();
    position({
      left: Math.max(8, Math.min(innerWidth - 300, r.left - 100)),
      bottom: innerHeight - r.top + 10,
      maxHeight: r.top - 20,
    });
  }
  useEffect(() => {
    if (!open) return;
    const outside = (e) => {
      if (
        trigger.current?.contains(e.target) ||
        menu.current?.contains(e.target) ||
        e.target.closest?.("[role=listbox]")
      )
        return;
      position(null);
    };
    function escape(e) {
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
  function volume(key, label, max) {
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
        aria-label="Audio controls"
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
          <div ref={menu} className="studioAudio" role="dialog" aria-label="Audio controls" style={pos}>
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
                options={SIQ_DSP_PRESETS.map((p) => ({ value: p.id, label: p.label, description: p.desc }))}
                onChange={voice.applySiqPreset}
              />
            </div>
            {volume("inputGainPct", "Input gain", 250)}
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
