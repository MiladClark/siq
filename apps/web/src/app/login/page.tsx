import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthView } from "@siq/shared/components/auth/AuthView";
import { getCurrentUser } from "@/lib/auth";
import { googlePageProps } from "@/lib/google-auth";
import { getAuthBootstrapState } from "@/lib/workspace-data";

export const dynamic = "force-dynamic";
export const metadata = { title: "ورود به سیکورد | Siqord", robots: { index: false } };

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
    <>
      <a href={"/?lang=" + language} className="absolute left-3 top-3 z-10 grid min-h-11 place-items-center rounded-full border border-[var(--siq-hairline)] bg-[var(--siq-content)] px-3 text-xs text-[var(--siq-text-1)] hover:border-current">
        {language === "fa" ? "بازگشت به سایت" : "Back to site"}
      </a>
      <AuthView language={language} desktopDownloadHref="/api/desktop/download"
        {...await googlePageProps(google)}
        {...bootstrap}
      />
    </>
  );
}
