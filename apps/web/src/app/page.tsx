import { cookies } from "next/headers";
import { stable } from "@/lib/installers.mjs";
import { Landing } from "@siq/shared/components/landing/Landing";
import { Workspace } from "./Workspace";
import { getCurrentUser } from "@/lib/auth";
import { getWorkspaceInitialData } from "@/lib/workspace-data";

export const dynamic = "force-dynamic";

export const metadata = {
  other: { "page-type": "software", "site-kind": "software" },
  title: "سیکورد | تماس گروهی، چت و اشتراک صفحه تا 4K",
  description: "با سیکورد برای دوستانت سرور بساز، نویز میکروفون را کم کن و در ویندوز، اندروید و وب با هم صحبت کن.",
};

export default async function HomePage({ searchParams }: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    const { lang } = await searchParams;
    const language = (lang ?? (await cookies()).get("siq_lang")?.value) === "en" ? "en" : "fa";
    return <Landing stable={stable.version} language={language} />;
  }

  const {
    servers,
    friends,
    dmConversations,
    members,
    voiceOccupancy,
    voiceRoomCreatedAt,
    capabilities,
  } = await getWorkspaceInitialData(user.id);

  return (
    <Workspace
      desktopDownloadHref="/api/desktop/download"
      initialUser={user}
      initialServers={servers}
      initialFriends={friends}
      initialDmConversations={dmConversations}
      initialMembers={members}
      initialVoiceOccupancy={voiceOccupancy}
      initialVoiceRoomCreatedAt={voiceRoomCreatedAt}
      initialCapabilities={capabilities}
    />
  );
}
