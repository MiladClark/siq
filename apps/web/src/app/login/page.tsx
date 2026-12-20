import { stable } from "@/lib/installers.mjs";
import { redirect } from "next/navigation";
import { Landing } from "@siq/shared/components/landing/Landing";
import { getCurrentUser } from "@/lib/auth";
import { googlePageProps } from "@/lib/google-auth";
import { getAuthBootstrapState } from "@/lib/workspace-data";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "سیکورد | تماس گروهی، چت و اشتراک صفحه تا 4K",
  description: "با سیکورد برای دوستانت سرور بساز، نویز میکروفون را کم کن و در ویندوز، اندروید و وب با هم صحبت کن.",
};

export default async function LoginPage({ searchParams }: {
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
    <Landing stable={stable.version}
      {...await googlePageProps((await searchParams).google)}
      dbConfigured={bootstrap.dbConfigured}
      schemaReady={bootstrap.schemaReady}
      hasUsers={bootstrap.hasUsers}
      dbError={bootstrap.dbError}
    />
  );
}
