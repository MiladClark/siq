import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { users } from "@/db/schema";
import { getCurrentUser, NO_PASSWORD, pickAvatarColor, signInWithGoogle } from "@/lib/auth";
import {
  clearGoogleFlow, getGoogleProfile, googleConfig, GoogleSignInError, readGoogleFlow, returnPath, safeErrorCode, saveGoogleFlow,
} from "@/lib/google-auth";

export async function GET(request: Request) {
  const config = googleConfig();
  if (!config) return new Response("Google sign-in is not configured.", { status: 503 });
  const redirect = (path: string) => NextResponse.redirect(new URL(path, config.origin), {
    status: 303, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
  const params = new URL(request.url).searchParams;
  const flow = await readGoogleFlow(config);
  if (flow?.step !== "start" || params.get("state") !== flow.state) {
    return redirect("/login?google=expired");
  }
  await clearGoogleFlow();
  const back = returnPath(flow);
  if (params.get("error") === "access_denied") return redirect(back);
  const code = params.get("code");
  if (!code || params.has("error")) return redirect(back + "?google=failed");

  let stage = "session";
  try {
    if (await getCurrentUser()) return redirect("/");
    stage = "provider";
    const profile = await getGoogleProfile(config, code, flow);
    stage = "lookup";
    await ensureAppSchema();
    const db = getDb();
    const bySubject = () => db.select().from(users).where(eq(users.googleSub, profile.sub)).limit(1);
    let [account] = await bySubject();
    if (!account) {
      const [existing] = await db.select({ id: users.id, googleSub: users.googleSub })
        .from(users).where(eq(users.email, profile.email)).limit(1);
      if (existing) {
        // Local email ownership was never verified. Require the original SIQ password.
        if (existing.googleSub) return redirect(back + "?google=conflict");
        stage = "link";
        await saveGoogleFlow(config, {
          step: "link", userId: existing.id, email: profile.email, googleSub: profile.sub,
          remember: flow.remember, register: flow.register, invite: flow.invite,
          desktopRequest: flow.desktopRequest,
        });
        return redirect("/login?google=link");
      }
      const [owner] = await db.select({ id: users.id }).from(users).limit(1);
      if (!owner) return redirect("/login?google=setup");

      // Never derive a public handle from the private email address.
      const name = profile.name?.includes("@") ? "" : profile.name?.trim().slice(0, 40);
      const base = name?.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 15) || "member";
      const username = base + "_" + randomBytes(4).toString("hex");
      stage = "create";
      const [created] = await db.insert(users).values({
        username, displayName: name || username, googleSub: profile.sub, email: profile.email,
        passwordHash: NO_PASSWORD, role: "member", avatarColor: pickAvatarColor(username),
      }).onConflictDoNothing().returning();
      account = created ?? (await bySubject())[0];
      if (!account) return redirect(back + "?google=failed");
    }
    stage = "sign-in";
    await db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, account.id));
    await signInWithGoogle(account, flow.remember);
    return redirect(returnPath(flow, true));
  } catch (error) {
    if (error instanceof GoogleSignInError) {
      console.error("[auth/google]", error.stage, error.message);
      return redirect(back + "?google=" + error.stage);
    }
    console.error("[auth/google]", stage, safeErrorCode(error));
    return redirect(back + "?google=account");
  }
}
