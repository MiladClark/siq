import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { apiFetch, desktopServerOrigin } from "./client-api";

function send(body: object, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(12_000);
  return apiFetch("/api/auth/desktop", {
    method: "POST", headers: { "Content-Type": "application/json" },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    body: JSON.stringify(body),
  });
}

export async function signInViaBrowser(remember: boolean, signal: AbortSignal) {
  const failed = new Error("Could not sign in through your browser. Try again.");
  const ended = new Error("The sign-in request ended. Please try again.");
  if (!desktopServerOrigin) throw failed;
  const android = window.SiqAndroid;
  if (!android) await invoke("desktop_prepare_sign_in").catch(() => { throw failed; });
  const response = await send({ action: "open", remember }, signal).catch(() => null);
  if (!response?.ok) throw failed;
  const { id, verifier } = await response.json();
  if (!/^[0-9a-f-]{36}$/.test(id) || typeof verifier !== "string") throw failed;
  let complete = false;
  let unlisten: (() => void) | undefined;
  const wait = AbortSignal.any([signal, AbortSignal.timeout(300_000)]);
  try {
    // Both the locally held verifier and the ticket from the OS link are
    // required. Ignore unsolicited returns and links for another sign-in.
    let resolveTicket!: (ticket: string) => void;
    const returned = new Promise<string>((resolve) => { resolveTicket = resolve; });
    const accept = (payload: string) => {
      const prefix = "siqord-login://sign-in/" + id + "/";
      if (typeof payload !== "string" || !payload.startsWith(prefix)) return;
      const ticket = payload.slice(prefix.length);
      if (/^[A-Za-z0-9_-]{43}$/.test(ticket)) resolveTicket(ticket);
    };
    if (android) {
      const onReturn = (event: Event) => accept((event as CustomEvent).detail);
      window.addEventListener("siq:sign-in", onReturn);
      unlisten = () => window.removeEventListener("siq:sign-in", onReturn);
    } else {
      unlisten = await listen<string>("siq://sign-in", ({ payload }) => accept(payload));
    }
    wait.throwIfAborted();
    const url = desktopServerOrigin + "/desktop/sign-in/" + id;
    if (android) {
      if (!android.openBrowser(url)) throw failed;
    } else {
      await invoke("plugin:opener|open_url", { url, with: null });
    }
    wait.throwIfAborted();
    const ticket = await Promise.race([
      returned,
      new Promise<never>((_, reject) => wait.addEventListener("abort", () => reject(ended), { once: true })),
    ]);
    const result = await send({ action: "poll", id, verifier, ticket }, wait);
    if (result.status === 410) throw ended;
    if (result.status !== 200) throw failed;
    const { token } = await result.json();
    if (typeof token !== "string" || !token) throw failed;
    wait.throwIfAborted();
    complete = true;
    if (!android) void invoke("desktop_reveal_window").catch(() => {});
    return token as string;
  } catch (error) {
    throw error === ended ? ended : failed;
  } finally {
    unlisten?.();
    if (!complete) void send({ action: "cancel", id, verifier }).catch(() => {});
  }
}
