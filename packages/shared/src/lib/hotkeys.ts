"use client";

export type HotkeyAction =
  | "toggleMute"
  | "toggleDeafen"
  | "toggleCamera"
  | "toggleScreenShare"
  | "disconnectVoice";

export type AppHotkeys = Record<HotkeyAction, string>;

export const DEFAULT_APP_HOTKEYS: AppHotkeys = {
  toggleMute: "Ctrl+Shift+M",
  toggleDeafen: "Ctrl+Shift+D",
  toggleCamera: "Alt+Shift+C",
  toggleScreenShare: "Alt+Shift+S",
  disconnectVoice: "Alt+Shift+L",
};

export interface HotkeyDefinition {
  id: HotkeyAction;
  label: string;
  description: string;
  defaultCombo: string;
}

export const HOTKEY_DEFINITIONS: readonly HotkeyDefinition[] = [
  {
    id: "toggleMute",
    label: "Toggle Mic Mute",
    description: "Mute or unmute your microphone in any voice channel",
    defaultCombo: DEFAULT_APP_HOTKEYS.toggleMute,
  },
  {
    id: "toggleDeafen",
    label: "Toggle Deafen",
    description: "Mute incoming voice audio and microphone together",
    defaultCombo: DEFAULT_APP_HOTKEYS.toggleDeafen,
  },
  {
    id: "toggleCamera",
    label: "Toggle Camera",
    description: "Turn your webcam on or off during a call",
    defaultCombo: DEFAULT_APP_HOTKEYS.toggleCamera,
  },
  {
    id: "toggleScreenShare",
    label: "Toggle Screen Share",
    description: "Open the screen share picker or stop an active stream",
    defaultCombo: DEFAULT_APP_HOTKEYS.toggleScreenShare,
  },
  {
    id: "disconnectVoice",
    label: "Disconnect Voice",
    description: "Leave your current voice channel or call immediately",
    defaultCombo: DEFAULT_APP_HOTKEYS.disconnectVoice,
  },
];

let recordingActive = false;

export function setHotkeyRecordingActive(active: boolean): void {
  recordingActive = active;
}

export function isHotkeyRecordingActive(): boolean {
  return recordingActive;
}

const MODIFIER_CODES = new Set([
  "ControlLeft",
  "ControlRight",
  "ShiftLeft",
  "ShiftRight",
  "AltLeft",
  "AltRight",
  "MetaLeft",
  "MetaRight",
]);

const CODE_TO_KEY_TOKEN: Record<string, string> = {
  Space: "Space",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Insert: "Insert",
  Delete: "Delete",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Tab: "Tab",
  Enter: "Enter",
  Backspace: "Backspace",
  Numpad0: "Num0",
  Numpad1: "Num1",
  Numpad2: "Num2",
  Numpad3: "Num3",
  Numpad4: "Num4",
  Numpad5: "Num5",
  Numpad6: "Num6",
  Numpad7: "Num7",
  Numpad8: "Num8",
  Numpad9: "Num9",
  NumpadAdd: "NumAdd",
  NumpadSubtract: "NumSub",
  NumpadMultiply: "NumMul",
  NumpadDivide: "NumDiv",
  NumpadDecimal: "NumDec",
};

function codeToToken(code: string): string | null {
  if (!code || MODIFIER_CODES.has(code)) return null;
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  return CODE_TO_KEY_TOKEN[code] ?? null;
}

/**
 * Converts a browser KeyboardEvent into a canonical hotkey combo string
 * (e.g. "Ctrl+Shift+M", "Alt+F9", "F8"). Returns null for modifier-only presses.
 */
export function keyboardEventToCombo(e: KeyboardEvent): string | null {
  const token = codeToToken(e.code);
  if (!token) return null;

  // Bare Escape cancels recording instead of binding Escape
  if (e.code === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
    return null;
  }

  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Super");
  parts.push(token);
  return parts.join("+");
}

export function normalizeHotkeyCombo(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean)
    .join("+");
}

export function formatComboKeys(combo: string): string[] {
  const clean = normalizeHotkeyCombo(combo);
  if (!clean) return [];
  return clean.split("+");
}

export function matchesHotkey(e: KeyboardEvent, combo: string): boolean {
  const clean = normalizeHotkeyCombo(combo);
  if (!clean) return false;
  const pressed = keyboardEventToCombo(e);
  return pressed !== null && pressed.toLowerCase() === clean.toLowerCase();
}
