import { AppFrame } from "./AppFrame";

export function ServerPreview({ tab, title }: { tab: number; title: string }) {
  const view = (["chat", "roles", "profile", "appearance"] as const)[tab];
  return <AppFrame key={view} view={view} width={view === "chat" ? 1150 : 1020} height={720}
    title={title} />;
}
