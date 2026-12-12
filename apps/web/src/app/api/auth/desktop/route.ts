import { createHash, createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import { and, eq, gt, isNotNull, isNull, lte, notLike } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isDesktopRequest } from "@siq/shared/lib/desktop-origin";
import { getDb } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { desktopSignIns as pending, users } from "@/db/schema";
import { createSignInResponse, getCurrentUser, serializePrivateUser } from "@/lib/auth";
import { googleConfig } from "@/lib/google-auth";

const command = z.union([
  z.object({ action: z.enum(["start", "open"]), remember: z.boolean() }),
  z.object({
    action: z.enum(["poll", "cancel"]), id: z.string().uuid(),
    verifier: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    ticket: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
  }),
]);
const decision = z.object({
  id: z.string().uuid(), action: z.enum(["launch", "approve", "deny"]), code: z.string().optional(),
});
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const status = (code: number) => new Response(null, { status: code, headers });
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export async function POST(request: Request) {
  const config = googleConfig();
  if (!config) return status(503);
  const codeHash = (id: string, code: string) =>
    createHmac("sha256", config.key).update("siq-desktop:" + id + ":" + code).digest("hex");

  if (!isDesktopRequest(request.headers)) {
    if (request.headers.get("origin") !== config.origin) return status(403);
    const user = await getCurrentUser();
    if (!user) return status(401);
    const form = await request.formData().catch(() => null);
    const parsed = decision.safeParse(form && Object.fromEntries(form));
    if (!parsed.success) return status(400);
    const { id, action, code } = parsed.data;
    const db = getDb();
    const available = and(eq(pending.id, id), isNull(pending.userId), gt(pending.expiresAt, new Date()));
    if (action === "launch") {
      // The URL handler supplies this half of the exchange. The originating
      // app keeps the other half, so forwarding the browser link cannot sign it in.
      const ticket = randomBytes(32).toString("base64url");
      const approved = await db.update(pending).set({ userId: user.id, codeHash: "app:" + hash(ticket) })
        .where(and(available, eq(pending.codeHash, "app:pending"))).returning();
      if (!approved.length) return status(410);
      return NextResponse.json({ ticket }, { headers });
    }
    const finish = (result: string) => NextResponse.redirect(
      new URL("/desktop/sign-in/" + id + "?result=" + result, config.origin), { status: 303, headers },
    );
    if (action === "approve" && code && /^\d{8}$/.test(code)) {
      const approved = await db.update(pending).set({ userId: user.id })
        .where(and(available, eq(pending.codeHash, codeHash(id, code)))).returning();
      if (approved.length) return finish("approved");
    }
    // A wrong code ends the request. Never allow repeated guesses against a short code.
    await db.delete(pending).where(available);
    return finish(action === "deny" ? "denied" : "invalid");
  }

  const parsed = command.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return status(400);
  await ensureAppSchema();
  const db = getDb();
  const input = parsed.data;
  if ("remember" in input) {
    const id = randomUUID();
    const verifier = randomBytes(32).toString("base64url");
    // Only the legacy v0.8.8 client uses a manual code.
    const code = input.action === "start" ? randomInt(100000000).toString().padStart(8, "0") : undefined;
    await db.delete(pending).where(lte(pending.expiresAt, new Date()));
    await db.insert(pending).values({
      id, verifierHash: hash(verifier), codeHash: code ? codeHash(id, code) : "app:pending", remember: input.remember,
      expiresAt: new Date(Date.now() + 5 * 60_000),
    });
    return NextResponse.json({ id, verifier, code }, { headers });
  }

  const match = and(eq(pending.id, input.id), eq(pending.verifierHash, hash(input.verifier)));
  if (input.action === "cancel") {
    await db.delete(pending).where(match);
    return status(204);
  }
  const valid = and(match, gt(pending.expiresAt, new Date()));
  const [row] = await db.select({ userId: pending.userId }).from(pending).where(valid);
  if (!row) return status(410);
  if (!row.userId) return status(202);
  // Only the winning poll can issue a desktop session, even across server replicas.
  const proof = input.ticket ? eq(pending.codeHash, "app:" + hash(input.ticket)) : notLike(pending.codeHash, "app:%");
  const [grant] = await db.delete(pending).where(and(valid, isNotNull(pending.userId), proof)).returning();
  if (!grant?.userId) return status(410);
  const [user] = await db.select().from(users).where(eq(users.id, grant.userId));
  if (!user) return status(410);
  return createSignInResponse(request, serializePrivateUser(user), grant.remember);
}
