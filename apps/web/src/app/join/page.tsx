import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthView } from "@siq/shared/components/auth/AuthView";
import { getCurrentUser } from "@/lib/auth";
import { googlePageProps } from "@/lib/google-auth";
import { getAuthBootstrapState } from "@/lib/workspace-data";

export const dynamic = "force-dynamic";

export default async function JoinPage({ searchParams }: {
  searchParams: Promise<{ google?: string | string[] }>;
}) {
  const [bootstrap, user] = await Promise.all([
    getAuthBootstrapState(),
    getCurrentUser(),
  ]);

  if (user) {
    redirect("/");
  }

  return (
    <AuthView
      language={(await cookies()).get("siq_lang")?.value === "en" ? "en" : "fa"}
      {...await googlePageProps((await searchParams).google)}
      initialMode="register"
      desktopDownloadHref="/api/desktop/download"
      dbConfigured={bootstrap.dbConfigured}
      schemaReady={bootstrap.schemaReady}
      hasUsers={bootstrap.hasUsers}
      dbError={bootstrap.dbError}
    />
  );
}
