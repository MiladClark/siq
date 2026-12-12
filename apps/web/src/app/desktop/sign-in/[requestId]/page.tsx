import { and, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { ensureAppSchema } from "@/db/ensure-schema";
import { desktopSignIns } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { googleConfig, googlePageProps } from "@/lib/google-auth";
import { DesktopApproval } from "./DesktopApproval";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function DesktopSignIn({ params, searchParams }: {
  params: Promise<{ requestId: string }>;
  searchParams: Promise<{ google?: string; result?: string }>;
}) {
  const { requestId } = await params;
  const { google, result } = await searchParams;
  if (result === "approved" || result === "denied" || result === "invalid") {
    return <DesktopApproval result={result} />;
  }
  if (googleConfig() && z.string().uuid().safeParse(requestId).success) {
    await ensureAppSchema();
    const [request] = await getDb().select({ remember: desktopSignIns.remember, kind: desktopSignIns.codeHash }).from(desktopSignIns)
      .where(and(eq(desktopSignIns.id, requestId), isNull(desktopSignIns.userId), gt(desktopSignIns.expiresAt, new Date())));
    if (request) {
      const user = await getCurrentUser();
      const { googleError } = await googlePageProps(google);
      return <DesktopApproval requestId={requestId} username={user?.username} remember={request.remember}
        openApp={request.kind === "app:pending"} error={googleError} />;
    }
  }
  return <DesktopApproval result="invalid" />;
}
