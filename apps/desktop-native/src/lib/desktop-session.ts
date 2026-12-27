import { desktopServerOrigin, setDesktopToken } from "./client-api";

let currentSession: Promise<string | null> | undefined;

export function restoreDesktopSession(): Promise<string | null> {
  if (!currentSession && window.SiqAndroid && desktopServerOrigin) {
    const token = window.SiqAndroid.loadSession(desktopServerOrigin);
    setDesktopToken(token);
    currentSession = Promise.resolve(token);
  }
  currentSession ??= import("@tauri-apps/api/core")
    .then(({ invoke }) => invoke<string | null>("desktop_load_session", { origin: desktopServerOrigin }))
    .catch((error) => {
      // A temporary vault failure must be retryable without losing the session.
      currentSession = undefined;
      throw error;
    })
    .then((token) => {
      setDesktopToken(token);
      return token;
    });
  return currentSession;
}

export async function saveDesktopSession(token: string | null) {
  if (window.SiqAndroid && desktopServerOrigin) {
    if (!window.SiqAndroid.saveSession(desktopServerOrigin, token)) {
      throw new Error("Could not update the Android session.");
    }
  } else {
    const { invoke } = await import("@tauri-apps/api/core");
    try {
      await invoke("desktop_save_session", { origin: desktopServerOrigin, token });
    } catch {
      throw new Error("Windows Credential Manager could not update the siqord session.");
    }
  }
  setDesktopToken(token);
  currentSession = Promise.resolve(token);
}
