// Guest tabs do not register voice controls, notifications or sound effects on the host.
const noop = () => {};
export const pwaVoiceSession = {
  attachHandlers: () => noop, refreshNotification: noop, requestControls: noop,
  setNotifications: noop, syncState: noop,
};
export const preloadSounds = noop;
export const playSound = noop;
export const previewSound = noop;
export const stopPreview = noop;
export const playCallDeclinedSound = noop;
export const startIncomingRingtone = noop;
export const stopIncomingRingtone = noop;
export const startOutgoingRingtone = noop;
export const stopOutgoingRingtone = noop;
let prefs = {};
export const getSoundPrefs = () => prefs;
export const setSoundPrefs = (next: object) => (prefs = { ...prefs, ...next });
export const isKrispNoiseFilterSupported = () => false;
export const KrispNoiseFilter = noop;
