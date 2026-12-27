import { joinWithInvite } from "@/lib/server-membership";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AuthView } from "@siq/shared/components/auth/AuthView";
import { getDb } from "@/db";
import { inviteCodes, servers } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { googlePageProps } from "@/lib/google-auth";
import { getAuthBootstrapState } from "@/lib/workspace-data";

export const dynamic = "force-dynamic";

export default async function JoinWithCodePage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ google?: string | string[] }>;
}) {
  const [{ code }, bootstrap, user] = await Promise.all([
    params,
    getAuthBootstrapState(),
    getCurrentUser(),
  ]);

  const normalized = decodeURIComponent(code).trim().toUpperCase();

  if (user) {
    try {
      const db = getDb();
      const [invite] = await db
        .select()
        .from(inviteCodes)
        .where(eq(inviteCodes.code, normalized))
        .limit(1);

      if (
        invite &&
        !invite.revoked &&
        (!invite.expiresAt || invite.expiresAt.getTime() > Date.now()) &&
        invite.usesCount < invite.maxUses
      ) {
        let targetServerId = invite.serverId;
        if (!targetServerId) {
          const [def] = await db.select({ id: servers.id }).from(servers).limit(1);
          targetServerId = def?.id ?? null;
        }
        if (targetServerId) {
          await joinWithInvite(targetServerId, user.id, invite.id);
        }
      }
    } catch {
      // ignore and redirect cleanly
    }
    redirect("/");
  }

  return (
    <AuthView
      language={(await cookies()).get("siq_lang")?.value === "en" ? "en" : "fa"}
      {...await googlePageProps((await searchParams).google)}
      initialMode="register"
      initialInviteCode={normalized}
      desktopDownloadHref="/api/desktop/download"
      dbConfigured={bootstrap.dbConfigured}
      schemaReady={bootstrap.schemaReady}
      hasUsers={bootstrap.hasUsers}
      dbError={bootstrap.dbError}
    />
  );
}
