"use client";

import {
  AlertCircle,
  ArrowRight,
  AtSign,
  AudioLines,
  Database,
  Download,
  Eye,
  EyeOff,
  HardDriveDownload,
  LockKeyhole,
  MonitorUp,
  ShieldCheck,
} from "lucide-react";
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { markAppReady } from "@siq/shared/components/ui/SplashScreen";
import { ContextMenuProvider } from "@siq/shared/components/ui/ContextMenu";
import { SiqMark } from "@siq/shared/components/ui/SiqMark";
import { GoogleButton, GoogleG } from "./GoogleButton";
import { registerPwaServiceWorker } from "@siq/shared/lib/pwa-voice";
import { MobileInstall, useAppPlatform } from "@siq/shared/components/ui/MobileInstall";
import { apiFetch } from "@/lib/client-api";

interface AuthViewProps {
  signInViaBrowser?: (remember: boolean, signal: AbortSignal, showCode: (code: string) => void) => Promise<string>;
  googleEnabled?: boolean;
  googleError?: string;
  linkEmail?: string;
  linkRemember?: boolean;
  initialMode?: "login" | "register";
  initialInviteCode?: string;
  dbConfigured: boolean;
  schemaReady: boolean;
  hasUsers: boolean;
  dbError?: string;
  windowDrag?: boolean;
  /** Passed only on the web app so visitors can download the Windows client without signing in */
  desktopDownloadHref?: string;
  onAuthenticated?: (token: string, rememberMe: boolean) => Promise<void>;
}

interface LatestDesktopInfo {
  version: string;
  fileName: string;
  sizeBytes: number | null;
  downloadPath: string;
  installer?: {
    fileName: string;
    sizeBytes: number | null;
    downloadPath: string;
  } | null;
}

const labelClass = "block text-sm font-medium text-zinc-200";
const fieldClass =
  "min-h-12 w-full rounded-xl border border-white/10 bg-black/25 px-3.5 text-base text-zinc-100 shadow-[inset_0_1px_2px_rgba(0,0,0,0.45)] transition-all placeholder:text-zinc-500 focus:border-emerald-400/70 focus:outline-none focus:ring-4 focus:ring-emerald-400/15";

const BRAND_FEATURES = [
  { icon: AudioLines, label: "AI noise-free voice" },
  { icon: MonitorUp, label: "1440p screen share" },
  { icon: ShieldCheck, label: "Private by design" },
] as const;

const rise = {
  hidden: { opacity: 0, y: 14, filter: "blur(6px)" },
  show: (i: number) => ({
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: { delay: 0.08 + i * 0.08, duration: 0.6, ease: [0.22, 1, 0.36, 1] as const },
  }),
};

// Two tapered audio traces frame the wordmark on small screens.
function VoiceWaves() {
  return (
    <svg className="siq-auth-waves" aria-hidden="true" viewBox="0 0 400 144" preserveAspectRatio="none">
      <defs>
        <linearGradient id="siq-wave-ink">
          <stop stopColor="var(--color-emerald-500)" stopOpacity=".5" />
          <stop offset=".17" stopColor="var(--color-emerald-400)" />
          <stop offset=".36" stopColor="var(--color-emerald-500)" stopOpacity="0" />
          <stop offset=".64" stopColor="var(--color-emerald-500)" stopOpacity="0" />
          <stop offset=".83" stopColor="var(--color-emerald-400)" />
          <stop offset="1" stopColor="var(--color-emerald-500)" stopOpacity=".5" />
        </linearGradient>
      </defs>
      <g fill="none" stroke="url(#siq-wave-ink)" strokeWidth=".9">
        {Array.from({ length: 18 }, (_, i) => (
          <path key={i} opacity={0.16 + i * 0.025}
            d={`M-10 ${104 - i * 4} C46 ${110 - i * 7} 45 ${-50 + i * 10} 94 68
                S132 72 200 72 S266 ${106 - i * 4} 304 72
                C350 ${-25 + i * 10} 353 ${134 - i * 6} 410 ${91 - i * 3}`} />
        ))}
      </g>
    </svg>
  );
}

export function AuthView({
  signInViaBrowser,
  googleEnabled,
  googleError,
  linkEmail,
  linkRemember,
  initialMode = "login",
  initialInviteCode = "",
  dbConfigured,
  schemaReady,
  hasUsers,
  dbError,
  windowDrag,
  desktopDownloadHref,
  onAuthenticated,
}: AuthViewProps) {
  const router = useRouter();
  const isBootstrap = dbConfigured && schemaReady && !hasUsers;
  const [mode, setMode] = useState<"login" | "register">(
    isBootstrap || initialInviteCode ? "register" : initialMode,
  );
  const [identifier, setIdentifier] = useState(linkEmail ?? "");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(linkRemember ?? false);
  const [inviteCode, setInviteCode] = useState(initialInviteCode.toUpperCase());
  const [submitting, setSubmitting] = useState(false);
  const [browser, setBrowser] = useState<AbortController | null>(null);
  const [browserCode, setBrowserCode] = useState("");
  useEffect(() => () => browser?.abort(), [browser]);
  const [error, setError] = useState<string | null>(googleError ?? null);
  const [desktopRelease, setDesktopRelease] = useState<LatestDesktopInfo | null>(null);
  const isLogin = mode === "login";
  const platform = useAppPlatform();

  // the sign-in screen is a finished first screen: let the start-up screen lift
  useEffect(() => {
    markAppReady();
    void registerPwaServiceWorker();
  }, []);

  useEffect(() => {
    if (!desktopDownloadHref || platform !== "desktop") return;
    let cancelled = false;
    apiFetch("/api/desktop/latest")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data.version === "string") {
          setDesktopRelease(data as LatestDesktopInfo);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [desktopDownloadHref, platform]);

  useEffect(() => {
    if (isBootstrap) {
      setMode("register");
      setShowPassword(false);
    }
  }, [isBootstrap]);

  async function openBrowser() {
    if (!signInViaBrowser || !onAuthenticated || submitting) return;
    const controller = new AbortController();
    const remember = !isLogin || rememberMe;
    setBrowser(controller);
    setBrowserCode("");
    setSubmitting(true);
    setError(null);
    try {
      const token = await signInViaBrowser(remember, controller.signal, setBrowserCode);
      if (controller.signal.aborted) return;
      await onAuthenticated(token, remember);
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(error instanceof Error ? error.message : "Browser sign-in failed. Try again.");
      }
    } finally {
      setBrowser(null);
      setSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);

    try {
      const response = await apiFetch(linkEmail ? "/api/auth/google/link" : isLogin ? "/api/auth/login" : "/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isLogin
          ? { identifier, password, rememberMe }
          : { username, email, displayName: displayName || username, password, inviteCode }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "Authentication failed.");
        return;
      }

      if (linkEmail) {
        window.location.assign(data.redirect);
      } else if (onAuthenticated) {
        if (typeof data.token !== "string") {
          setError("The server does not support desktop sign-in yet.");
          return;
        }
        await onAuthenticated(data.token, !isLogin || rememberMe);
      } else {
        router.push("/");
        router.refresh();
      }
    } catch (error) {
      setError(error instanceof Error && error.message.startsWith("Windows Credential Manager")
        ? error.message
        : "Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function switchMode() {
    setMode(isLogin ? "register" : "login");
    setPassword("");
    setShowPassword(false);
    setError(null);
  }

  const action = linkEmail ? "Link Google and sign in" : isBootstrap ? "Create workspace" : isLogin ? "Sign in" : "Create account";
  const offerGoogle = (googleEnabled || !!signInViaBrowser) && !linkEmail && !isBootstrap && dbConfigured && schemaReady;

  return (
    <ContextMenuProvider>
      <main className="siq-auth siq-ambient" data-mode={mode} data-google={offerGoogle || undefined}>
        <section className="siq-auth-brand" aria-label="About siqord" data-tauri-drag-region={windowDrag ? "deep" : undefined}>
          <VoiceWaves />
          <motion.div className="siq-auth-logo" initial="hidden" animate="show" custom={0} variants={rise}>
            <SiqMark className="siq-auth-wordmark" />
          </motion.div>
          <motion.p initial="hidden" animate="show" custom={1} variants={rise}
            className="siq-gradient-text mt-2 text-3xl font-extrabold tracking-tight sm:mt-4 sm:text-6xl">
            Squad up.
          </motion.p>
          <motion.p initial="hidden" animate="show" custom={2} variants={rise} className="mt-2 text-base text-zinc-300">
            Voice, chat, and screen share.
          </motion.p>
          <motion.ul initial="hidden" animate="show" custom={3} variants={rise} className="mt-6 hidden flex-wrap gap-2 sm:flex">
            {BRAND_FEATURES.map(({ icon: Icon, label }) => (
              <li key={label}
                className="inline-flex items-center gap-2 rounded-full border border-white/[0.09] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-sm">
                <Icon aria-hidden="true" className="size-3.5 text-emerald-300" />
                {label}
              </li>
            ))}
          </motion.ul>
          {desktopDownloadHref && platform === "desktop" && (
            <motion.div initial="hidden" animate="show" custom={4} variants={rise} className="mt-6 space-y-2.5">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <span className="font-medium text-zinc-300">siqord for Windows</span>
                {desktopRelease?.version && (
                  <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums text-zinc-300">
                    v{desktopRelease.version}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href={desktopRelease?.downloadPath ?? desktopDownloadHref}
                  download={desktopRelease?.fileName ?? true}
                  className="siq-btn siq-btn-lg whitespace-nowrap !bg-white/[0.08] !text-zinc-100 hover:!bg-white/[0.13]"
                >
                  <Download aria-hidden="true" className="size-4 shrink-0" />
                  <span>Portable (.exe)</span>
                  {desktopRelease?.sizeBytes ? (
                    <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                      {Math.round(desktopRelease.sizeBytes / 1_048_576)} MB
                    </span>
                  ) : null}
                </a>
                {desktopRelease?.installer && (
                  <a
                    href={desktopRelease.installer.downloadPath}
                    download={desktopRelease.installer.fileName}
                    className="siq-btn siq-btn-lg whitespace-nowrap !bg-white/[0.045] !text-zinc-200 hover:!bg-white/[0.09]"
                  >
                    <HardDriveDownload aria-hidden="true" className="size-4 shrink-0" />
                    <span>Installer (.exe)</span>
                    {desktopRelease.installer.sizeBytes ? (
                      <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                        {Math.round(desktopRelease.installer.sizeBytes / 1_048_576)} MB
                      </span>
                    ) : null}
                  </a>
                )}
              </div>
            </motion.div>
          )}
          <motion.p initial="hidden" animate="show" custom={5} variants={rise} className="mt-3 text-xs text-zinc-400 sm:mt-8">
            Designed by Clark <span aria-hidden="true">·</span> 2026
          </motion.p>
        </section>

        <section className="siq-auth-form" aria-labelledby="siq-auth-title">
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 28, delay: 0.12 }}
            className="siq-auth-panel siq-glass siq-edge-light relative mx-auto w-full max-w-sm rounded-[var(--siq-r-lg)] p-6 sm:p-8"
          >
            <motion.h1 key={action} id="siq-auth-title"
              initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="mb-6 text-3xl font-extrabold tracking-tight text-zinc-50">
              {linkEmail ? "Connect Google" : isLogin ? (
                <>
                  <span className="siq-auth-greeting">Welcome back</span>
                  <span className="siq-auth-desktop-title">{action}</span>
                </>
              ) : isBootstrap ? "Create the admin account" : action}
            </motion.h1>

            {(!dbConfigured || !schemaReady) && (
              <div role="status" className="mb-5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3 text-sm text-amber-200">
                <p className="flex items-center gap-2 font-medium">
                  <Database aria-hidden="true" className="size-4" />
                  SIQ isn&apos;t ready yet
                </p>
                <p className="mt-1">
                  The server isn&apos;t fully set up yet. Please try again later or contact the admin.
                </p>
                {dbError && (
                  <details className="mt-2 text-xs text-amber-200/80">
                    <summary className="cursor-pointer select-none hover:text-amber-100">Details for the admin</summary>
                    <p className="mt-1 break-words">{dbError}</p>
                  </details>
                )}
              </div>
            )}
            {isBootstrap && <p className="mb-5 text-sm text-zinc-400">The first account manages this workspace.</p>}
            {linkEmail && (
              <p className="mb-5 text-sm text-zinc-300">
                You already have a siqord account with this email. Enter your siqord password once to connect Google.
              </p>
            )}
            {browser ? (
              <div className="space-y-3 text-center" role="status">
                <p className="text-sm text-zinc-300">{browserCode ? "Enter this code in your browser within 5 minutes." : "Opening browser…"}</p>
                {browserCode && <strong className="block select-text font-mono text-3xl tracking-widest text-emerald-300">{browserCode}</strong>}
                <button type="button" className="min-h-11 text-sm font-medium" onClick={() => browser.abort()}>Cancel sign-in</button>
              </div>
            ) : offerGoogle && signInViaBrowser ? (
              <>
                <button className="siq-google" type="button" disabled={submitting} onClick={openBrowser}>
                  <GoogleG /> Continue with Google
                </button>
                <div className="siq-auth-or">or</div>
              </>
            ) : offerGoogle && (
              <GoogleButton invite={inviteCode} register={!isLogin} remember={!isLogin || rememberMe} disabled={submitting} />
            )}

            <form hidden={!!browser} onSubmit={handleSubmit} className="space-y-4" aria-busy={submitting}>
              {!isLogin && !isBootstrap && initialInviteCode && (
                <div className="space-y-1.5">
                  <label htmlFor="inviteCode" className={labelClass}>Invite code (optional)</label>
                  <input id="inviteCode" name="inviteCode" autoComplete="off"
                    value={inviteCode} onChange={(event) => setInviteCode(event.target.value.toUpperCase())} className={fieldClass} />
                </div>
              )}
              {isLogin ? (
                <div className="space-y-1.5">
                  <label htmlFor="identifier" className={labelClass}>{linkEmail ? "Google email" : "Username or email"}</label>
                  <div className="siq-auth-input">
                    <AtSign className="siq-auth-symbol" aria-hidden="true" size={19} />
                    <input id="identifier" name="identifier" required autoComplete="username"
                      readOnly={Boolean(linkEmail)}
                      autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next"
                      value={identifier} onChange={(event) => setIdentifier(event.target.value.toLowerCase())} className={fieldClass} />
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <label htmlFor="email" className={labelClass}>Email address</label>
                    <input id="email" name="email" type="email" required autoComplete="email"
                      value={email} onChange={(event) => setEmail(event.target.value.toLowerCase())} className={fieldClass} />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="username" className={labelClass}>Username</label>
                    <input id="username" name="username" required autoComplete="username"
                      autoCapitalize="none" spellCheck={false} aria-describedby="username-hint"
                      value={username} onChange={(event) => setUsername(event.target.value.toLowerCase())} className={fieldClass} />
                    <p id="username-hint" className="text-xs text-zinc-400">3–24 lowercase letters, numbers, underscores, or hyphens.</p>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="displayName" className={labelClass}>Display name</label>
                    <input id="displayName" name="displayName" required dir="auto" autoComplete="name"
                      value={displayName} onChange={(event) => setDisplayName(event.target.value)} className={fieldClass} />
                  </div>
                </>
              )}

              <div className="space-y-1.5">
                <label htmlFor="password" className={labelClass}>Password</label>
                <div className="siq-auth-input relative">
                  <LockKeyhole className="siq-auth-symbol" aria-hidden="true" size={19} />
                  <input id="password" name="password" type={showPassword ? "text" : "password"}
                    required minLength={6} enterKeyHint="go" autoComplete={isLogin ? "current-password" : "new-password"}
                    autoCapitalize="none" autoCorrect="off" spellCheck={false}
                    value={password} onChange={(event) => setPassword(event.target.value)}
                    className={`${fieldClass} pr-12 [&::-ms-reveal]:hidden`} />
                  <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-controls="password"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-xl text-zinc-400 hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-emerald-400">
                    {showPassword ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
                  </button>
                </div>
              </div>
              {isLogin && (
                <button type="button" role="switch" aria-checked={rememberMe} onClick={() => setRememberMe(!rememberMe)}
                  className="siq-switch flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-1 text-left text-sm text-zinc-300 hover:text-white focus-visible:outline-2 focus-visible:outline-emerald-400">
                  Remember me
                  <span aria-hidden="true" className="siq-switch-track" />
                </button>
              )}

              {error && (
                <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-400/25 bg-rose-400/10 px-3 py-2.5 text-sm text-rose-200">
                  <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  {error}
                </p>
              )}
              <button type="submit" disabled={submitting || !dbConfigured || !schemaReady}
                className="siq-cta group relative flex min-h-12 w-full items-center justify-center !rounded-xl px-11 text-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-300 disabled:opacity-50">
                {submitting ? isLogin ? "Signing in…" : "Creating account…" : action}
                <ArrowRight aria-hidden="true" className="absolute right-4 size-4" />
              </button>
            </form>
            {linkEmail ? (
              <a href="/login" className="mt-3 flex min-h-12 items-center justify-center text-sm text-emerald-300">
                Cancel and return to sign in
              </a>
            ) : !isBootstrap && !browser && (
              <p className="siq-auth-alternate mt-5 flex flex-wrap items-center justify-center gap-x-1.5 text-sm text-zinc-400">
                {isLogin ? "New to siqord?" : "Already have an account?"}
                <button type="button" onClick={switchMode} disabled={submitting}
                  className="min-h-11 rounded-md px-1 font-medium text-emerald-300 hover:underline focus-visible:outline-2 focus-visible:outline-emerald-400">
                  {isLogin ? "Create account" : "Sign in"}
                </button>
              </p>
            )}
          </motion.div>
          <MobileInstall />
        </section>
      </main>
    </ContextMenuProvider>
  );
}
