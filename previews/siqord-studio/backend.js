import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { NextRequest, NextResponse } from "next/server";
import { routes } from "./build/routes";
import { context } from "./context";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import { sql } from "drizzle-orm";
import { ensureAppSchema, DEFAULT_EVERYONE_PERMISSIONS } from "@/db/ensure-schema";
import { createSignInResponse, serializePrivateUser } from "@/lib/auth";
import { seedRoom, occupancy } from "./rooms";
let local;
export async function setup() {
  const db = getDb();
  if (!(await db.execute(sql`SELECT to_regclass('public.users') AS t`)).rows[0].t) {
    const statements = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));
    await db.transaction(async (tx) => {
      for (const q of statements) await tx.execute(sql.raw(q));
    });
  }
  await ensureAppSchema();
  let users = await db.select().from(schema.users);
  if (!users.length)
    await db.transaction(async (tx) => {
      users = await tx
        .insert(schema.users)
        .values(
          ["Mina", "Aria", "Kian", "Mochi"].map((name, i) => ({
            username: name.toLowerCase(),
            displayName: name,
            passwordHash: "!",
            avatarColor: ["#fa935d", "#55d9c4", "#ab9aff", "#efc55e"][i],
            role: i ? "member" : "admin",
            avatarUrl: "/studio/face" + i + ".webp",
          })),
        )
        .returning();
      await tx
        .insert(schema.friendships)
        .values(
          users
            .slice(1)
            .map((u, i) => ({
              requesterId: u.id,
              addresseeId: users[0].id,
              status: i === 2 ? "pending" : "accepted",
            })),
        );
      for (const [i, name] of ["Night Shift", "After Hours", "Tokyo Drift", "Moon Valley"].entries()) {
        const [server] = await tx
          .insert(schema.servers)
          .values({
            name,
            iconUrl: "/studio/server" + i + ".png",
            ownerId: users[i].id,
            isDefault: !i,
            accentColor: "#ff9159",
          })
          .returning();
        const serverId = server.id;
        await tx.insert(schema.serverMembers).values(users.map((u) => ({ serverId, userId: u.id })));
        await tx
          .insert(schema.roles)
          .values({
            serverId,
            name: "@everyone",
            isDefault: true,
            permissions: DEFAULT_EVERYONE_PERMISSIONS,
          });
        const cats = await tx
          .insert(schema.channelCategories)
          .values(
            ["Text channels", "Voice channels"].map((name, position) => ({ name, position, serverId })),
          )
          .returning();
        const channels = await tx
          .insert(schema.channels)
          .values(
            ["general", "screenshots", "music", "Lounge", "Gaming", "AFK"].map((name, j) => ({
              name,
              type: j < 3 ? "text" : "voice",
              slug: "studio-" + i + "-" + name.toLowerCase(),
              categoryId: cats[+(j >= 3)].id,
              serverId,
              position: j,
              isPrivate: j === 5,
            })),
          )
          .returning();
        if (!i)
          for (const ch of [channels[0], channels[3]])
            await tx.insert(schema.messages).values(
              [
                [1, "One more game after this?"],
                [3, "I’m in! Give me 10 mins"],
                [2, "Found the hidden shrine"],
                [0, "Wait, where is that? 👀"],
                [2, "Across the bridge. Follow me."],
                [1, "The lighting here is unreal"],
              ].map(([n, content], j) => ({
                channelId: ch.id,
                content,
                authorId: users[n].id,
                createdAt: new Date(Date.now() - (7 - j) * 60000),
              })),
            );
      }
    });
  local = users.find((u) => u.username === "mina") || users[0];
  seedRoom(
    "studio-0-lounge",
    users.filter((u) => ["aria", "kian", "mochi"].includes(u.username)),
  );
}
const patterns = Object.entries(routes)
  .map(([pattern, handlers]) => [pattern.split("/"), handlers])
  .sort(([a], [b]) => a.join("").includes("[") - b.join("").includes("["));
export async function handle(input, options) {
  const req = new NextRequest(input, options),
    jar = [],
    path = req.nextUrl.pathname;
  return context.run({ req, jar }, async () => {
    let result;
    if (path === "/studio/session" && req.method === "POST")
      result = await createSignInResponse(req, serializePrivateUser(local));
    else if (path === "/studio/rooms") result = NextResponse.json(occupancy);
    else {
      const parts = path.split("/"),
        params = {};
      const match = patterns.find(
        ([p]) => p.length === parts.length && p.every((v, i) => v.startsWith("[") || parts[i] === v),
      );
      if (!match) return NextResponse.json({ error: "Not available in the local studio" }, { status: 404 });
      match[0].forEach((v, i) => {
        if (v.startsWith("[")) params[v.slice(1, -1)] = decodeURIComponent(parts[i]);
      });
      const handler = match[1][req.method];
      if (!handler) return new Response("Method not allowed", { status: 405 });
      result = await handler(req, { params: Promise.resolve(params) });
    }
    for (const [name, value, props] of jar) result.cookies.set(name, value, props);
    return result;
  });
}
