import { apiFetch, desktopServerOrigin } from "./client-api";

function send(body: object, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(12_000);
  return apiFetch("/api/auth/desktop", {
    method: "POST", headers: { "Content-Type": "application/json" },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    body: JSON.stringify(body),
  });
}

function waitForPoll(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, 2500);
    signal.addEventListener("abort", cancel, { once: true });
  });
}

export async function signInViaBrowser(remember: boolean, signal: AbortSignal, showCode: (code: string) => void) {
  const failed = new Error("Could not sign in through your browser. Try again.");
  const ended = new Error("The sign-in request ended. Start again to get a new code.");
  if (!desktopServerOrigin) throw failed;
  const response = await send({ action: "start", remember }, signal).catch(() => null);
  if (!response?.ok) throw failed;
  const { id, verifier, code } = await response.json();
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^\d{8}$/.test(code) || typeof verifier !== "string") throw failed;
  let complete = false;
  try {
    // The browser receives only a request ID. The verifier remains in this process.
    const { invoke } = await import("@tauri-apps/api/core");
    signal.throwIfAborted();
    showCode(code);
    const url = desktopServerOrigin + "/desktop/sign-in/" + id;
    await invoke("plugin:opener|open_url", { url, with: null });
    const expires = Date.now() + 300_000;
    while (Date.now() < expires) {
      await waitForPoll(signal);
      const poll = await send({ action: "poll", id, verifier }, signal);
      if (poll.status === 202) continue;
      if (poll.status === 410) throw ended;
      if (!poll.ok) throw failed;
      const { token } = await poll.json();
      if (typeof token !== "string" || !token) throw failed;
      signal.throwIfAborted();
      complete = true;
      void invoke("desktop_reveal_window").catch(() => {});
      return token as string;
    }
    throw ended;
  } catch (error) {
    throw error === ended ? ended : failed;
  } finally {
    if (!complete) void send({ action: "cancel", id, verifier }).catch(() => {});
  }
}
