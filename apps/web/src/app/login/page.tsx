import { cookies } from "next/headers";
import { stable } from "@/lib/installers.mjs";
import { redirect } from "next/navigation";
import { Landing } from "@siq/shared/components/landing/Landing";
import { getCurrentUser } from "@/lib/auth";
import { googlePageProps } from "@/lib/google-auth";
import { getAuthBootstrapState } from "@/lib/workspace-data";

export const dynamic = "force-dynamic";
export const metadata = {
  other: { "page-type": "software", "site-kind": "software" },
  title: "سیکورد | تماس گروهی، چت و اشتراک صفحه تا 4K",
  description: "با سیکورد برای دوستانت سرور بساز، نویز میکروفون را کم کن و در ویندوز، اندروید و وب با هم صحبت کن.",
};

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ google?: string | string[]; lang?: string }>;
}) {
  const [bootstrap, user] = await Promise.all([
    getAuthBootstrapState(),
    getCurrentUser(),
  ]);

  if (user) {
    redirect("/");
  }

  const { lang, google } = await searchParams;
  const language = (lang ?? (await cookies()).get("siq_lang")?.value) === "en" ? "en" : "fa";
  return (
    <Landing stable={stable.version} language={language}
      {...await googlePageProps(google)}
      dbConfigured={bootstrap.dbConfigured}
      schemaReady={bootstrap.schemaReady}
      hasUsers={bootstrap.hasUsers}
      dbError={bootstrap.dbError}
    />
  );
}
