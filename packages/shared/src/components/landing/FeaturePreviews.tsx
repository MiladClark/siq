import { AppFrame } from "./AppFrame";

export function ServerPreview({ tab, title, fa }: { tab: number; title: string; fa: boolean }) {
  const view = (["chat", "roles", "profile", "appearance"] as const)[tab];
  return <AppFrame key={view} view={view} width={view === "chat" ? 1150 : 1020} height={720}
    title={title} fa={fa} />;
}
