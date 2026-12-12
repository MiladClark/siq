"use client";

import { useEffect } from "react";
import { GoogleButton } from "@siq/shared/components/auth/GoogleButton";
import { markAppReady, SiqordWordmark } from "@siq/shared/components/ui/SplashScreen";

const results = {
  approved: ["Sign-in approved", "Return to the siqord app on your PC. You can close this tab."],
  denied: ["Sign-in cancelled", "This request is closed. You can close this tab."],
  invalid: ["Request unavailable", "The code was incorrect or the request has ended. Start again from the Windows app."],
};

export function DesktopApproval({ requestId, username, remember, error, result }: {
  requestId?: string;
  username?: string;
  remember?: boolean;
  error?: string;
  result?: keyof typeof results;
}) {
  useEffect(() => markAppReady(), []);
  return (
    <main className="grid flex-1 place-items-center overflow-y-auto px-5 py-8">
      <section className="siq-glass w-full max-w-sm space-y-5 rounded-3xl p-6 text-center sm:p-8">
        <SiqordWordmark className="text-3xl text-emerald-400" />
        <h1 className="text-2xl font-semibold tracking-tight">{result ? results[result][0] : "Sign in on Windows"}</h1>
        {result ? (
          <p className="text-sm leading-6 text-zinc-300">{results[result][1]}</p>
        ) : username ? (
          <form action="/api/auth/desktop" method="post" className="space-y-4">
            <input type="hidden" name="id" value={requestId} />
            <p className="break-words text-sm text-zinc-300">
              {remember ? "Stay signed in" : "Sign in"} as <strong className="text-zinc-100">@{username}</strong> on this PC.
            </p>
            <label className="block text-left text-sm font-medium">
              Code shown in the Windows app
              <input required name="code" inputMode="numeric" pattern="[0-9]{8}" maxLength={8} autoComplete="off"
                placeholder="00000000" className="mt-2 w-full rounded-xl border border-white/10 bg-black/25 p-3 text-center font-mono text-2xl tracking-[.22em] outline-emerald-400" />
            </label>
            <p className="text-left text-sm leading-5 text-zinc-400">Only approve your own sign-in. Never enter a code someone sent you.</p>
            <button name="action" value="approve" className="siq-cta min-h-12 w-full">Approve sign-in</button>
            <button name="action" value="deny" formNoValidate className="min-h-11 w-full text-sm text-zinc-300">Cancel</button>
          </form>
        ) : (
          <>
            <p className="text-sm leading-6 text-zinc-300">Sign in to siqord in this browser. Then enter the code from your Windows app to approve it.</p>
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <GoogleButton desktopRequest={requestId} invite="" register={false} remember={false} disabled={false} />
          </>
        )}
      </section>
    </main>
  );
}
