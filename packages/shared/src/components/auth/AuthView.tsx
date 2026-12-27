"use client";

import {
  AlertCircle,
  ArrowRight,
  AtSign,
  Database,
  Eye,
  EyeOff,
  HardDriveDownload,
  LockKeyhole,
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

export interface AuthViewProps {
  embedded?: boolean;
  language?: "fa" | "en";
  signInViaBrowser?: (remember: boolean, signal: AbortSignal) => Promise<string>;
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

const labelClass = "block text-sm font-medium text-zinc-200";
const fieldClass = "w-full px-3.5 transition-colors focus:outline-none";

export function AuthView({
  embedded = false,
  language = "en",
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
  const fa = language === "fa";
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
  const [rememberBrowser, setRememberBrowser] = useState(linkRemember ?? false);
  const rememberMe = Boolean(onAuthenticated) || rememberBrowser;
  const [inviteCode, setInviteCode] = useState(initialInviteCode.toUpperCase());
  const [submitting, setSubmitting] = useState(false);
  const [browser, setBrowser] = useState<AbortController | null>(null);
  useEffect(() => () => browser?.abort(), [browser]);
  const [error, setError] = useState<string | null>(googleError ?? null);
  const isLogin = mode === "login";
  const platform = useAppPlatform();

  // the sign-in screen is a finished first screen: let the start-up screen lift
  useEffect(() => {
    markAppReady();
    void registerPwaServiceWorker();
  }, []);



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
    setSubmitting(true);
    setError(null);
    try {
      const token = await signInViaBrowser(remember, controller.signal);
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
        setError(data.error ?? (fa ? "ورود ناموفق بود." : "Authentication failed."));
        return;
      }

      if (linkEmail) {
        window.location.assign(data.redirect);
      } else if (onAuthenticated) {
        if (typeof data.token !== "string") {
          setError("The server does not support app sign-in yet.");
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
        : fa ? "خطای شبکه. دوباره امتحان کن." : "Network error. Please try again.");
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

  const Container = embedded ? "div" : "main";
  const action = linkEmail ? (fa ? "اتصال حساب گوگل و ورود" : "Link Google and sign in")
    : isBootstrap ? (fa ? "ساخت فضای کار" : "Create workspace")
    : isLogin ? (fa ? "ورود" : "Sign in") : (fa ? "ساخت حساب" : "Create account");
  const offerGoogle = (googleEnabled || !!signInViaBrowser) && !linkEmail && !isBootstrap && dbConfigured && schemaReady;

  return (
    <ContextMenuProvider>
      <Container className={embedded ? "siq-auth-embedded" : "siq-auth"} dir={fa ? "rtl" : "ltr"} lang={language} data-mode={mode} data-google={offerGoogle || undefined}>
        {!embedded && <aside className="siq-auth-brand" data-tauri-drag-region={windowDrag ? "deep" : undefined}>
          <SiqMark className="siq-auth-wordmark" />
          <svg aria-hidden="true" viewBox="0 0 600 440" preserveAspectRatio="none">
            {Array.from({ length: 48 }, (_, i) => <path key={i}
              d={`M-20 ${180+i*3} C 85 ${490-i*6}, 135 ${-60+i*6}, 280 ${170+i*3} S 445 ${420-i*12}, 620 ${140+i*5}`}
              fill="none" stroke="currentColor" strokeWidth={i % 9 === 0 ? 1.8 : 1} opacity={.2 + i / 90} />)}
          </svg>
          <div>
            <p>{fa ? "رفقات همین‌جان." : "Your people are here."}</p>
            <span>{fa ? "بپر توی تماس و از همون‌جا که بودین ادامه بده." : "Join the call and pick up where you left off."}</span>
            {desktopDownloadHref && platform === "desktop" && <a href={desktopDownloadHref} download>
              <HardDriveDownload size={17} /> {fa ? "دانلود برای ویندوز" : "Download for Windows"}
            </a>}
          </div>
        </aside>}

        <section className="siq-auth-form" aria-labelledby="siq-auth-title">
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 28, delay: 0.12 }}
            className="siq-auth-panel">
            <SiqMark className="siq-auth-small-logo" />
            <motion.h1 key={action} id="siq-auth-title"
              initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="siq-auth-title">
              {linkEmail ? (fa ? "اتصال حساب گوگل" : "Connect Google") : isLogin
                ? (fa ? "خوش برگشتی" : "Welcome back")
                : isBootstrap ? (fa ? "ساخت حساب مدیر" : "Create the admin account") : action}
            </motion.h1>

            {(!dbConfigured || !schemaReady) && (
              <div role="status" className="mb-5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3 text-sm text-[var(--siq-text-1)]">
                <p className="flex items-center gap-2 font-medium">
                  <Database aria-hidden="true" className="size-4" />
                  {fa ? "سیکورد هنوز آماده نیست" : "Siqord isn’t ready yet"}
                </p>
                <p className="mt-1">
                  {fa ? "راه‌اندازی سرور کامل نشده. بعداً دوباره امتحان کن." : "The server isn’t fully set up yet. Please try again later or contact the admin."}
                </p>
                {dbError && (
                  <details className="mt-2 text-xs text-[var(--siq-text-2)]">
                    <summary className="cursor-pointer select-none hover:underline">{fa ? "جزئیات برای مدیر" : "Details for the admin"}</summary>
                    <p className="mt-1 break-words">{dbError}</p>
                  </details>
                )}
              </div>
            )}
            {isBootstrap && <p className="mb-5 text-sm text-zinc-400">{fa ? "اولین حساب، مدیر این فضا می‌شود." : "The first account manages this workspace."}</p>}
            {linkEmail && (
              <p className="mb-5 text-sm text-zinc-300">
                {fa ? "قبلاً با این ایمیل ثبت‌نام کردی. برای اتصال گوگل، رمز سیکورد رو وارد کن." : "You already have a siqord account with this email. Enter your siqord password once to connect Google."}
              </p>
            )}
            {browser ? (
              <div className="space-y-3 text-center" role="status">
                <p className="text-sm leading-6 text-zinc-300">Sign in through your browser, then select <strong className="text-zinc-100">Open desktop app</strong> to return here.</p>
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
              <GoogleButton fa={fa} invite={inviteCode} register={!isLogin} remember={!isLogin || rememberMe} disabled={submitting} />
            )}

            <form hidden={!!browser} onSubmit={handleSubmit} className="space-y-4" aria-busy={submitting}>
              {!isLogin && !isBootstrap && initialInviteCode && (
                <div className="space-y-1.5">
                  <label htmlFor="inviteCode" className={labelClass}>{fa ? "کد دعوت (اختیاری)" : "Invite code (optional)"}</label>
                  <input id="inviteCode" name="inviteCode" autoComplete="off"
                    value={inviteCode} onChange={(event) => setInviteCode(event.target.value.toUpperCase())} className={fieldClass} />
                </div>
              )}
              {isLogin ? (
                <div className="space-y-1.5">
                  <label htmlFor="identifier" className={labelClass}>{linkEmail ? (fa ? "ایمیل گوگل" : "Google email") : (fa ? "نام کاربری یا ایمیل" : "Username or email")}</label>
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
                    <label htmlFor="email" className={labelClass}>{fa ? "ایمیل" : "Email address"}</label>
                    <input id="email" name="email" type="email" required autoComplete="email"
                      value={email} onChange={(event) => setEmail(event.target.value.toLowerCase())} className={fieldClass} />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="username" className={labelClass}>{fa ? "نام کاربری" : "Username"}</label>
                    <input id="username" name="username" required autoComplete="username"
                      autoCapitalize="none" spellCheck={false} aria-describedby="username-hint"
                      value={username} onChange={(event) => setUsername(event.target.value.toLowerCase())} className={fieldClass} />
                    <p id="username-hint" className="text-xs text-zinc-400">{fa ? "۳ تا ۲۴ حرف کوچک انگلیسی، عدد، زیرخط یا خط تیره" : "3–24 lowercase letters, numbers, underscores, or hyphens."}</p>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="displayName" className={labelClass}>{fa ? "نام نمایشی" : "Display name"}</label>
                    <input id="displayName" name="displayName" required dir="auto" autoComplete="name"
                      value={displayName} onChange={(event) => setDisplayName(event.target.value)} className={fieldClass} />
                  </div>
                </>
              )}

              <div className="space-y-1.5">
                <label htmlFor="password" className={labelClass}>{fa ? "رمز عبور" : "Password"}</label>
                <div className="siq-auth-input relative">
                  <LockKeyhole className="siq-auth-symbol" aria-hidden="true" size={19} />
                  <input id="password" name="password" type={showPassword ? "text" : "password"}
                    required minLength={6} enterKeyHint="go" autoComplete={isLogin ? "current-password" : "new-password"}
                    autoCapitalize="none" autoCorrect="off" spellCheck={false}
                    value={password} onChange={(event) => setPassword(event.target.value)}
                    className={`${fieldClass} pr-12 [&::-ms-reveal]:hidden`} />
                  <button type="button" aria-label={showPassword ? (fa ? "پنهان کردن رمز" : "Hide password") : (fa ? "نمایش رمز" : "Show password")} aria-controls="password"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-xl text-zinc-400 hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-emerald-400">
                    {showPassword ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
                  </button>
                </div>
              </div>
              {isLogin && !onAuthenticated && (
                <button type="button" role="switch" aria-checked={rememberMe} onClick={() => setRememberBrowser(!rememberMe)}
                  className="siq-switch flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-1 text-left text-sm text-zinc-300 hover:text-white focus-visible:outline-2 focus-visible:outline-emerald-400">
                  {fa ? "مرا به خاطر بسپار" : "Remember me"}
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
                {submitting ? isLogin ? (fa ? "در حال ورود…" : "Signing in…") : (fa ? "در حال ساخت حساب…" : "Creating account…") : action}
                <ArrowRight aria-hidden="true" className="absolute right-4 size-4" />
              </button>
            </form>
            {linkEmail ? (
              <a href="/login" className="mt-3 flex min-h-12 items-center justify-center text-sm text-emerald-300">
                {fa ? "بازگشت به ورود" : "Cancel and return to sign in"}
              </a>
            ) : !isBootstrap && !browser && (
              <p className="siq-auth-alternate mt-5 flex flex-wrap items-center justify-center gap-x-1.5 text-sm text-zinc-400">
                {isLogin ? (fa ? "تازه به سیکورد اومدی؟" : "New to Siqord?") : (fa ? "قبلاً حساب ساختی؟" : "Already have an account?")}
                <button type="button" onClick={switchMode} disabled={submitting}
                  className="min-h-11 rounded-md px-1 font-medium text-emerald-300 hover:underline focus-visible:outline-2 focus-visible:outline-emerald-400">
                  {isLogin ? (fa ? "ساخت حساب" : "Create account") : (fa ? "ورود" : "Sign in")}
                </button>
              </p>
            )}
          </motion.div>
          {!embedded && <MobileInstall />}
        </section>
      </Container>
    </ContextMenuProvider>
  );
}
